import { Controller, Get } from "@nestjs/common";
import { prisma } from "@rcic/db";
import { Public } from "../auth/public.decorator";
import type { RedisService } from "../redis/redis.service";
import type { StorageService } from "../uploads/storage.service";

@Controller("health")
export class HealthController {
  constructor(
    private readonly redis: RedisService,
    private readonly storage: StorageService,
  ) {}

  @Public()
  @Get()
  async health() {
    const [db, redis, storage] = await Promise.all([
      prisma.$queryRaw`SELECT 1`.then(
        () => true,
        () => false,
      ),
      this.redis.ping(),
      this.storage.healthy(),
    ]);
    // db down = degraded persistence; the canvas itself keeps running on the
    // sync process, so we report component-level truth instead of a binary.
    const ok = db && redis && storage;
    return {
      status: ok ? "ok" : "degraded",
      db,
      redis,
      storage,
      uptime: Math.round(process.uptime()),
    };
  }
}
