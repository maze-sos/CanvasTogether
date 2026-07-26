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
 * Accounts, projects and sharing. These are the authorization tests: a role
 * matrix that only passes if the server actually enforces permissions, rather
 * than relying on the UI to hide the buttons.
 */
describe("Accounts, projects and sharing", () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let redis: Redis;
  const userIds: string[] = [];
  const projectIds: string[] = [];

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
    if (projectIds.length) {
      await prisma.project.deleteMany({ where: { id: { in: projectIds } } });
    }
    if (userIds.length) {
      await prisma.room.deleteMany({
        where: { createdById: { in: userIds } },
      });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await app?.close();
    await prisma.$disconnect();
    redis?.disconnect();
  });

  interface Account {
    accessToken: string;
    refreshToken: string;
    email: string;
    userId: string;
  }

  async function newAccount(): Promise<Account> {
    const email = `t-${randomUUID()}@example.test`;
    const res = await http
      .post("/auth/register")
      .send({ email, username: "Tester", password: "correct horse battery" })
      .expect(201);
    userIds.push(res.body.user.id);
    return {
      accessToken: res.body.accessToken,
      refreshToken: res.body.refreshToken,
      email,
      userId: res.body.user.id,
    };
  }

  const as = (account: Account) => ({
    Authorization: `Bearer ${account.accessToken}`,
  });

  async function newProject(owner: Account, name = "Project") {
    const res = await http
      .post("/projects")
      .set(as(owner))
      .send({ name })
      .expect(201);
    projectIds.push(res.body.id);
    return res.body as { id: string; name: string };
  }

  async function newFile(owner: Account, projectId: string, name = "File") {
    const res = await http
      .post(`/projects/${projectId}/files`)
      .set(as(owner))
      .send({ name })
      .expect(201);
    return res.body as { id: string; slug: string };
  }

  describe("registration and login", () => {
    it("registers, then logs in with the same credentials", async () => {
      const account = await newAccount();
      const res = await http
        .post("/auth/login")
        .send({ email: account.email, password: "correct horse battery" })
        .expect(200);
      expect(res.body.user.id).toBe(account.userId);
      expect(res.body.user.isGuest).toBe(false);
    });

    it("refuses a duplicate email", async () => {
      const account = await newAccount();
      await http
        .post("/auth/register")
        .send({
          email: account.email,
          username: "Other",
          password: "another password",
        })
        .expect(409);
    });

    it("refuses a wrong password without revealing the account exists", async () => {
      const account = await newAccount();
      const wrongPassword = await http
        .post("/auth/login")
        .send({ email: account.email, password: "not the password" })
        .expect(401);
      const noSuchUser = await http
        .post("/auth/login")
        .send({
          email: `nobody-${randomUUID()}@example.test`,
          password: "whatever",
        })
        .expect(401);
      expect(wrongPassword.body.message).toBe(noSuchUser.body.message);
    });

    it("rejects a weak password", async () => {
      await http
        .post("/auth/register")
        .send({
          email: `t-${randomUUID()}@example.test`,
          username: "Tester",
          password: "short",
        })
        .expect(400);
    });

    it("upgrades a guest in place, keeping their canvases", async () => {
      const guest = await http
        .post("/auth/guest")
        .send({ username: "Guesty" })
        .expect(201);
      userIds.push(guest.body.user.id);

      const room = await http
        .post("/rooms")
        .set({ Authorization: `Bearer ${guest.body.accessToken}` })
        .send({ name: "Made as a guest" })
        .expect(201);

      const registered = await http
        .post("/auth/register")
        .set({ Authorization: `Bearer ${guest.body.accessToken}` })
        .send({
          email: `t-${randomUUID()}@example.test`,
          username: "Now Registered",
          password: "correct horse battery",
        })
        .expect(201);

      // Same user id — otherwise the guest's rooms would be orphaned.
      expect(registered.body.user.id).toBe(guest.body.user.id);
      expect(registered.body.user.isGuest).toBe(false);

      const stillMine = await prisma.room.findUnique({
        where: { id: room.body.id },
        select: { createdById: true },
      });
      expect(stillMine?.createdById).toBe(guest.body.user.id);
    });
  });

  describe("refresh token rotation", () => {
    it("rotates the token on every refresh", async () => {
      const account = await newAccount();
      const first = await http
        .post("/auth/refresh")
        .send({ refreshToken: account.refreshToken })
        .expect(200);
      expect(first.body.refreshToken).not.toBe(account.refreshToken);
    });

    it("detects reuse and revokes the whole family", async () => {
      // The property that makes rotation worth having: a stolen token cannot be
      // used silently, because spending it twice is detectable.
      const account = await newAccount();
      const rotated = await http
        .post("/auth/refresh")
        .send({ refreshToken: account.refreshToken })
        .expect(200);

      // Replaying the original (as an attacker with a stale copy would)
      await http
        .post("/auth/refresh")
        .send({ refreshToken: account.refreshToken })
        .expect(401);

      // ...also kills the legitimate successor.
      await http
        .post("/auth/refresh")
        .send({ refreshToken: rotated.body.refreshToken })
        .expect(401);
    });

    it("stops accepting a token after logout", async () => {
      const account = await newAccount();
      await http
        .post("/auth/logout")
        .send({ refreshToken: account.refreshToken })
        .expect(204);
      await http
        .post("/auth/refresh")
        .send({ refreshToken: account.refreshToken })
        .expect(401);
    });

    it("signs out other sessions when the password changes", async () => {
      const account = await newAccount();
      const otherDevice = await http
        .post("/auth/login")
        .send({ email: account.email, password: "correct horse battery" })
        .expect(200);

      await http
        .post("/auth/me/password")
        .set(as(account))
        .send({
          currentPassword: "correct horse battery",
          newPassword: "a different password",
        })
        .expect(204);

      await http
        .post("/auth/refresh")
        .send({ refreshToken: otherDevice.body.refreshToken })
        .expect(401);
    });
  });

  describe("project roles", () => {
    it("gives the creator owner access and lists it", async () => {
      const owner = await newAccount();
      const project = await newProject(owner, "Owned");
      const list = await http.get("/projects").set(as(owner)).expect(200);
      const found = list.body.find((p: { id: string }) => p.id === project.id);
      expect(found.role).toBe("owner");
    });

    it("hides a project from non-members entirely", async () => {
      const owner = await newAccount();
      const stranger = await newAccount();
      const project = await newProject(owner);
      // 404 not 403: existence is itself information.
      await http.get(`/projects/${project.id}`).set(as(stranger)).expect(404);
    });

    it("lets a viewer read but not write", async () => {
      const owner = await newAccount();
      const viewer = await newAccount();
      const project = await newProject(owner);
      await http
        .post(`/projects/${project.id}/members`)
        .set(as(owner))
        .send({ email: viewer.email, role: "viewer" })
        .expect(201);

      await http.get(`/projects/${project.id}`).set(as(viewer)).expect(200);
      await http
        .post(`/projects/${project.id}/files`)
        .set(as(viewer))
        .send({ name: "Should not exist" })
        .expect(403);
      await http
        .patch(`/projects/${project.id}`)
        .set(as(viewer))
        .send({ name: "Renamed by viewer" })
        .expect(403);
    });

    it("lets an editor create files but not manage members", async () => {
      const owner = await newAccount();
      const editor = await newAccount();
      const project = await newProject(owner);
      await http
        .post(`/projects/${project.id}/members`)
        .set(as(owner))
        .send({ email: editor.email, role: "editor" })
        .expect(201);

      await http
        .post(`/projects/${project.id}/files`)
        .set(as(editor))
        .send({ name: "Editor's file" })
        .expect(201);
      await http
        .post(`/projects/${project.id}/members`)
        .set(as(editor))
        .send({ email: owner.email, role: "viewer" })
        .expect(403);
    });

    it("refuses to change or remove the owner", async () => {
      const owner = await newAccount();
      const project = await newProject(owner);
      await http
        .patch(`/projects/${project.id}/members/${owner.userId}`)
        .set(as(owner))
        .send({ role: "viewer" })
        .expect(400);
      await http
        .delete(`/projects/${project.id}/members/${owner.userId}`)
        .set(as(owner))
        .expect(400);
    });

    it("will not grant owner through the member API", async () => {
      const owner = await newAccount();
      const other = await newAccount();
      const project = await newProject(owner);
      await http
        .post(`/projects/${project.id}/members`)
        .set(as(owner))
        .send({ email: other.email, role: "owner" })
        .expect(400);
    });
  });

  describe("file access", () => {
    it("denies a non-member who knows the slug", async () => {
      // The slug used to be the whole capability. Inside a project it isn't.
      const owner = await newAccount();
      const stranger = await newAccount();
      const project = await newProject(owner);
      const file = await newFile(owner, project.id);

      await http.get(`/rooms/${file.slug}`).set(as(owner)).expect(200);
      await http.get(`/rooms/${file.slug}`).set(as(stranger)).expect(404);
    });

    it("keeps pre-project canvases reachable by slug", async () => {
      // Old links must not break: rooms with no project stay open to any
      // signed-in user who has the slug, exactly as before.
      const author = await newAccount();
      const other = await newAccount();
      const room = await http
        .post("/rooms")
        .set(as(author))
        .send({ name: "Legacy canvas" })
        .expect(201);

      const seen = await http
        .get(`/rooms/${room.body.slug}`)
        .set(as(other))
        .expect(200);
      expect(seen.body.access).toBe("editor");
    });

    it("blocks a viewer from presigning an upload", async () => {
      const owner = await newAccount();
      const viewer = await newAccount();
      const project = await newProject(owner);
      const file = await newFile(owner, project.id);
      await http
        .post(`/projects/${project.id}/members`)
        .set(as(owner))
        .send({ email: viewer.email, role: "viewer" })
        .expect(201);

      await http
        .post("/uploads/presign")
        .set(as(viewer))
        .send({
          roomSlug: file.slug,
          kind: "image",
          mime: "image/png",
          size: 1024,
        })
        .expect(403);
    });
  });

  describe("share links", () => {
    it("grants view access to a stranger holding the token", async () => {
      const owner = await newAccount();
      const stranger = await newAccount();
      const project = await newProject(owner);
      const file = await newFile(owner, project.id);

      const link = await http
        .post(`/files/${file.id}/share-links`)
        .set(as(owner))
        .send({ permission: "view" })
        .expect(201);

      const opened = await http
        .get(`/rooms/${file.slug}?share=${link.body.token}`)
        .set(as(stranger))
        .expect(200);
      expect(opened.body.access).toBe("viewer");

      // View means view: no uploads.
      await http
        .post("/uploads/presign")
        .set(as(stranger))
        .send({
          roomSlug: file.slug,
          kind: "image",
          mime: "image/png",
          size: 1024,
          shareToken: link.body.token,
        })
        .expect(403);
    });

    it("grants edit access when the link says edit", async () => {
      const owner = await newAccount();
      const stranger = await newAccount();
      const project = await newProject(owner);
      const file = await newFile(owner, project.id);

      const link = await http
        .post(`/files/${file.id}/share-links`)
        .set(as(owner))
        .send({ permission: "edit" })
        .expect(201);

      const opened = await http
        .get(`/rooms/${file.slug}?share=${link.body.token}`)
        .set(as(stranger))
        .expect(200);
      expect(opened.body.access).toBe("editor");

      await http
        .post("/uploads/presign")
        .set(as(stranger))
        .send({
          roomSlug: file.slug,
          kind: "image",
          mime: "image/png",
          size: 1024,
          shareToken: link.body.token,
        })
        .expect(201);
    });

    it("locks the holder out as soon as the link is revoked", async () => {
      const owner = await newAccount();
      const stranger = await newAccount();
      const project = await newProject(owner);
      const file = await newFile(owner, project.id);

      const link = await http
        .post(`/files/${file.id}/share-links`)
        .set(as(owner))
        .send({ permission: "edit" })
        .expect(201);
      await http
        .get(`/rooms/${file.slug}?share=${link.body.token}`)
        .set(as(stranger))
        .expect(200);

      await http
        .delete(`/files/share-links/${link.body.id}`)
        .set(as(owner))
        .expect(204);

      await http
        .get(`/rooms/${file.slug}?share=${link.body.token}`)
        .set(as(stranger))
        .expect(404);
    });

    it("does not let a link work on a different file", async () => {
      const owner = await newAccount();
      const stranger = await newAccount();
      const project = await newProject(owner);
      const fileA = await newFile(owner, project.id, "A");
      const fileB = await newFile(owner, project.id, "B");

      const link = await http
        .post(`/files/${fileA.id}/share-links`)
        .set(as(owner))
        .send({ permission: "edit" })
        .expect(201);

      await http
        .get(`/rooms/${fileB.slug}?share=${link.body.token}`)
        .set(as(stranger))
        .expect(404);
    });

    it("refuses to mint a link for someone else's file", async () => {
      const owner = await newAccount();
      const stranger = await newAccount();
      const project = await newProject(owner);
      const file = await newFile(owner, project.id);

      await http
        .post(`/files/${file.id}/share-links`)
        .set(as(stranger))
        .send({ permission: "edit" })
        .expect(404);
    });
  });

  describe("profile", () => {
    it("returns and updates the signed-in user", async () => {
      const account = await newAccount();
      const me = await http.get("/auth/me").set(as(account)).expect(200);
      expect(me.body.email).toBe(account.email);

      const updated = await http
        .patch("/auth/me")
        .set(as(account))
        .send({ username: "Renamed", color: "#ff0000" })
        .expect(200);
      expect(updated.body.username).toBe("Renamed");
      expect(updated.body.color).toBe("#ff0000");
    });

    it("rejects a bad colour", async () => {
      const account = await newAccount();
      await http
        .patch("/auth/me")
        .set(as(account))
        .send({ color: "not-a-colour" })
        .expect(400);
    });
  });
});
