import type { OnApplicationShutdown } from "@nestjs/common";
import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { LoggerModule } from "nestjs-pino";
import { prisma } from "@rcic/db";
import { env } from "./env";
import { AuthModule } from "./auth/auth.module";
import { JwtAuthGuard } from "./auth/jwt-auth.guard";
import { AuthzModule } from "./authz/authz.module";
import { HealthModule } from "./health/health.module";
import { ProjectsModule } from "./projects/projects.module";
import { RedisModule } from "./redis/redis.module";
import { RedisThrottlerStorage } from "./redis/throttler-storage";
import { RoomsModule } from "./rooms/rooms.module";
import { UploadsModule } from "./uploads/uploads.module";

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: env.NODE_ENV === "production" ? "info" : "debug",
        transport:
          env.NODE_ENV === "production"
            ? undefined
            : { target: "pino-pretty", options: { singleLine: true } },
        redact: ["req.headers.authorization"],
      },
    }),
    // Redis-backed store: limits hold across instances and restarts; fails
    // open (with a warning) if Redis is unavailable.
    ThrottlerModule.forRootAsync({
      imports: [RedisModule],
      inject: [RedisThrottlerStorage],
      useFactory: (storage: RedisThrottlerStorage) => ({
        throttlers: [{ name: "default", ttl: 60_000, limit: 120 }],
        storage,
      }),
    }),
    RedisModule,
    AuthModule,
    AuthzModule,
    ProjectsModule,
    RoomsModule,
    UploadsModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
})
export class AppModule implements OnApplicationShutdown {
  async onApplicationShutdown() {
    await prisma.$disconnect();
  }
}
