import { ValidationPipe } from "@nestjs/common";
import { HttpAdapterHost, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { prisma } from "@rcic/db";
import { randomUUID } from "crypto";
import Redis from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AppModule } from "../src/app.module";
import { AllExceptionsFilter } from "../src/lib/all-exceptions.filter";

/**
 * End-to-end against the real Postgres/Redis/MinIO from docker-compose. These
 * cover the paths that unit tests structurally cannot: the global guards, the
 * validation pipe, idempotency against a live Redis, and presign validation.
 */
describe("API e2e", () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let redis: Redis;
  const createdUserIds: string[] = [];
  const createdRoomIds: string[] = [];

  // Every test authenticates, and /auth/guest is deliberately capped at 10/min.
  // Clearing the counters keeps the real production limits under test (rather
  // than loosening them for the test run) while making the suite deterministic.
  beforeEach(async () => {
    const keys = await redis.keys("throttle:*");
    if (keys.length) await redis.del(...keys);
  });

  beforeAll(async () => {
    redis = new Redis(process.env.REDIS_URL as string);
    app = await NestFactory.create<NestExpressApplication>(AppModule, {
      logger: false,
    });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    app.useGlobalFilters(
      new AllExceptionsFilter(app.get(HttpAdapterHost).httpAdapter),
    );
    await app.init();
    http = request(app.getHttpServer());
  }, 30_000);

  afterAll(async () => {
    if (createdRoomIds.length) {
      await prisma.room.deleteMany({ where: { id: { in: createdRoomIds } } });
    }
    if (createdUserIds.length) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await app?.close();
    await prisma.$disconnect();
    redis?.disconnect();
  });

  async function newGuest(username = `t-${randomUUID().slice(0, 8)}`) {
    const res = await http.post("/auth/guest").send({ username }).expect(201);
    createdUserIds.push(res.body.user.id);
    return res.body as {
      accessToken: string;
      refreshToken: string;
      user: { id: string; username: string };
    };
  }

  describe("auth", () => {
    it("issues tokens for a valid guest name", async () => {
      const session = await newGuest("Ada Lovelace");
      expect(session.user.username).toBe("Ada Lovelace");
      expect(session.accessToken).toBeTruthy();
      expect(session.refreshToken).toBeTruthy();
    });

    it("rejects an invalid username via the validation pipe", async () => {
      await http.post("/auth/guest").send({ username: "a" }).expect(400);
      await http
        .post("/auth/guest")
        .send({ username: "bad<script>" })
        .expect(400);
    });

    it("rejects unknown properties", async () => {
      await http
        .post("/auth/guest")
        .send({ username: "Valid Name", isAdmin: true })
        .expect(400);
    });

    it("rejects a room create with unknown properties", async () => {
      const session = await newGuest();
      await http
        .post("/rooms")
        .set("Authorization", `Bearer ${session.accessToken}`)
        .send({ name: "Fine", createdById: "someone-else" })
        .expect(400);
    });

    it("exchanges a refresh token for a new pair", async () => {
      const session = await newGuest();
      const res = await http
        .post("/auth/refresh")
        .send({ refreshToken: session.refreshToken })
        .expect(200);
      expect(res.body.accessToken).toBeTruthy();
      expect(res.body.user.id).toBe(session.user.id);
    });

    it("refuses an access token in place of a refresh token", async () => {
      const session = await newGuest();
      await http
        .post("/auth/refresh")
        .send({ refreshToken: session.accessToken })
        .expect(401);
    });

    it("refuses a refresh token as a bearer credential", async () => {
      const session = await newGuest();
      await http
        .get("/rooms/anything")
        .set("Authorization", `Bearer ${session.refreshToken}`)
        .expect(401);
    });
  });

  describe("rooms", () => {
    it("requires authentication", async () => {
      await http.post("/rooms").send({ name: "nope" }).expect(401);
    });

    it("creates a room with an unguessable slug", async () => {
      const session = await newGuest();
      const res = await http
        .post("/rooms")
        .set("Authorization", `Bearer ${session.accessToken}`)
        .send({ name: "Design review" })
        .expect(201);
      createdRoomIds.push(res.body.id);
      expect(res.body.slug).toHaveLength(20);
      expect(res.body.name).toBe("Design review");
    });

    it("returns the same room for a repeated Idempotency-Key", async () => {
      const session = await newGuest();
      const key = randomUUID();
      const send = () =>
        http
          .post("/rooms")
          .set("Authorization", `Bearer ${session.accessToken}`)
          .set("Idempotency-Key", key)
          .send({ name: "Retried room" });

      const first = await send().expect(201);
      createdRoomIds.push(first.body.id);
      const second = await send().expect(201);
      expect(second.body.id).toBe(first.body.id);
    });

    it("does not duplicate a room when two requests race the same key", async () => {
      const session = await newGuest();
      const key = randomUUID();
      const send = () =>
        http
          .post("/rooms")
          .set("Authorization", `Bearer ${session.accessToken}`)
          .set("Idempotency-Key", key)
          .send({ name: "Raced room" });

      const [a, b] = await Promise.all([send(), send()]);
      for (const res of [a, b]) {
        if (res.status === 201) createdRoomIds.push(res.body.id);
      }
      // Either both resolved to the same room, or the loser was told to retry —
      // what must never happen is two different rooms.
      const ids = [a, b].filter((r) => r.status === 201).map((r) => r.body.id);
      expect(new Set(ids).size).toBe(1);
      expect([a.status, b.status].every((s) => s === 201 || s === 409)).toBe(
        true,
      );
    });

    it("404s an unknown slug", async () => {
      const session = await newGuest();
      await http
        .get("/rooms/does-not-exist-at-all")
        .set("Authorization", `Bearer ${session.accessToken}`)
        .expect(404);
    });

    it("rejects a malformed history cursor", async () => {
      const session = await newGuest();
      const room = await http
        .post("/rooms")
        .set("Authorization", `Bearer ${session.accessToken}`)
        .send({ name: "History room" })
        .expect(201);
      createdRoomIds.push(room.body.id);

      await http
        .get(`/rooms/${room.body.slug}/history?cursor=not-a-number`)
        .set("Authorization", `Bearer ${session.accessToken}`)
        .expect(400);
      await http
        .get(`/rooms/${room.body.slug}/history?cursor=0`)
        .set("Authorization", `Bearer ${session.accessToken}`)
        .expect(200);
    });
  });

  describe("uploads", () => {
    // Regression guard: if the DTO class is imported with `import type`, tsc
    // erases it, the metatype degrades to Object and ValidationPipe silently
    // skips the body entirely. Every other upload test still passes in that
    // state — only an unknown-property probe reveals it.
    it("still validates the request body (DTO metadata intact)", async () => {
      const session = await newGuest();
      const room = await http
        .post("/rooms")
        .set("Authorization", `Bearer ${session.accessToken}`)
        .send({ name: "Whitelist room" })
        .expect(201);
      createdRoomIds.push(room.body.id);

      await http
        .post("/uploads/presign")
        .set("Authorization", `Bearer ${session.accessToken}`)
        .send({
          roomSlug: room.body.slug,
          kind: "image",
          mime: "image/png",
          size: 1024,
          unexpected: "should be rejected",
        })
        .expect(400);

      await http
        .post("/uploads/presign")
        .set("Authorization", `Bearer ${session.accessToken}`)
        .send({ roomSlug: room.body.slug, kind: "image", mime: "image/png" })
        .expect(400); // missing `size`
    });

    it("rejects a disallowed MIME type before presigning", async () => {
      const session = await newGuest();
      const room = await http
        .post("/rooms")
        .set("Authorization", `Bearer ${session.accessToken}`)
        .send({ name: "Upload room" })
        .expect(201);
      createdRoomIds.push(room.body.id);

      await http
        .post("/uploads/presign")
        .set("Authorization", `Bearer ${session.accessToken}`)
        .send({
          roomSlug: room.body.slug,
          kind: "image",
          mime: "application/x-msdownload",
          size: 1024,
        })
        .expect(400);
    });

    it("rejects an oversized upload before presigning", async () => {
      const session = await newGuest();
      const room = await http
        .post("/rooms")
        .set("Authorization", `Bearer ${session.accessToken}`)
        .send({ name: "Big upload room" })
        .expect(201);
      createdRoomIds.push(room.body.id);

      await http
        .post("/uploads/presign")
        .set("Authorization", `Bearer ${session.accessToken}`)
        .send({
          roomSlug: room.body.slug,
          kind: "image",
          mime: "image/png",
          size: 50 * 1024 * 1024,
        })
        .expect(400);
    });

    it("records a pending asset and issues a presigned URL", async () => {
      const session = await newGuest();
      const room = await http
        .post("/rooms")
        .set("Authorization", `Bearer ${session.accessToken}`)
        .send({ name: "Presign room" })
        .expect(201);
      createdRoomIds.push(room.body.id);

      const res = await http
        .post("/uploads/presign")
        .set("Authorization", `Bearer ${session.accessToken}`)
        .send({
          roomSlug: room.body.slug,
          kind: "image",
          mime: "image/png",
          size: 2048,
        })
        .expect(201);

      expect(res.body.uploadUrl).toContain(res.body.key);
      const asset = await prisma.asset.findUnique({
        where: { key: res.body.key },
      });
      // Recorded before the URL exists, so an abandoned upload is traceable.
      expect(asset?.status).toBe("pending");
    });

    it("refuses to confirm an upload that never landed", async () => {
      const session = await newGuest();
      const room = await http
        .post("/rooms")
        .set("Authorization", `Bearer ${session.accessToken}`)
        .send({ name: "Confirm room" })
        .expect(201);
      createdRoomIds.push(room.body.id);

      const presign = await http
        .post("/uploads/presign")
        .set("Authorization", `Bearer ${session.accessToken}`)
        .send({
          roomSlug: room.body.slug,
          kind: "image",
          mime: "image/png",
          size: 2048,
        })
        .expect(201);

      await http
        .post("/uploads/complete")
        .set("Authorization", `Bearer ${session.accessToken}`)
        .send({ key: presign.body.key })
        .expect(400);
    });

    it("does not let one user confirm another user's upload", async () => {
      const owner = await newGuest();
      const stranger = await newGuest();
      const room = await http
        .post("/rooms")
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send({ name: "Ownership room" })
        .expect(201);
      createdRoomIds.push(room.body.id);

      const presign = await http
        .post("/uploads/presign")
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send({
          roomSlug: room.body.slug,
          kind: "audio",
          mime: "audio/webm",
          size: 4096,
        })
        .expect(201);

      await http
        .post("/uploads/complete")
        .set("Authorization", `Bearer ${stranger.accessToken}`)
        .send({ key: presign.body.key })
        .expect(404);
    });
  });

  describe("health", () => {
    it("reports liveness without touching dependencies", async () => {
      const res = await http.get("/health/live").expect(200);
      expect(res.body.status).toBe("ok");
    });

    it("reports readiness while Postgres is up", async () => {
      const res = await http.get("/health/ready").expect(200);
      expect(res.body.db).toBe(true);
    });

    it("reports every component in the dashboard view", async () => {
      const res = await http.get("/health").expect(200);
      expect(res.body).toMatchObject({ db: true, redis: true, storage: true });
    });
  });
});
