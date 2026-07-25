import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { prisma } from "@rcic/db";
import { Public } from "../auth/public.decorator";
import { RedisService } from "../redis/redis.service";
import { StorageService } from "../uploads/storage.service";

/**
 * Three endpoints, because "is it healthy" is three different questions and
 * answering all of them with HTTP 200 (as this used to) means an orchestrator
 * can never see a problem:
 *
 *  - /health/live   — is the process alive? Deliberately depends on nothing
 *                     external: restarting because Postgres blinked would be
 *                     actively harmful.
 *  - /health/ready  — should traffic be routed here? Postgres is required.
 *                     Redis and S3 degrade gracefully by design (the throttler
 *                     fails open, uploads surface an error), so they do not pull
 *                     the instance out of rotation.
 *  - /health        — the human/dashboard view: every component, always 200.
 */
@Controller("health")
export class HealthController {
  constructor(
    private readonly redis: RedisService,
    private readonly storage: StorageService,
  ) {}

  @Public()
  @Get("live")
  live() {
    return { status: "ok", uptime: Math.round(process.uptime()) };
  }

  @Public()
  @Get("ready")
  async ready() {
    if (!(await this.dbUp())) {
      throw new ServiceUnavailableException({
        status: "unavailable",
        db: false,
      });
    }
    return { status: "ok", db: true };
  }

  @Public()
  @Get()
  async health() {
    const [db, redis, storage] = await Promise.all([
      this.dbUp(),
      this.redis.ping(),
      this.storage.healthy(),
    ]);
    // Postgres down = degraded persistence; the canvas itself keeps running on
    // the sync process, so report component-level truth instead of a binary.
    return {
      status: db && redis && storage ? "ok" : "degraded",
      db,
      redis,
      storage,
      uptime: Math.round(process.uptime()),
    };
  }

  private dbUp(): Promise<boolean> {
    return prisma.$queryRaw`SELECT 1`.then(
      () => true,
      () => false,
    );
  }
}
