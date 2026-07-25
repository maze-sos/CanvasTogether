// Must be first: Sentry has to initialise before Nest/express/pg/ioredis load.
import "./instrument";
import "reflect-metadata";

import { ValidationPipe } from "@nestjs/common";
import { HttpAdapterHost, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import * as Sentry from "@sentry/node";
import helmet from "helmet";
import { Logger } from "nestjs-pino";
import { AppModule } from "./app.module";
import { corsOrigins, env } from "./env";
import { AllExceptionsFilter } from "./lib/all-exceptions.filter";

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));
  // Behind Railway/Vercel proxies the throttler must key on the real client IP.
  app.set("trust proxy", 1);
  app.use(helmet());
  app.enableCors({
    origin: corsOrigins,
    methods: ["GET", "POST", "PATCH", "DELETE"],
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
  app.enableShutdownHooks();
  await app.listen(env.API_PORT);
}

process.on("unhandledRejection", (reason) => {
  console.error("unhandled rejection", reason);
  Sentry.captureException(reason);
});

bootstrap().catch((err) => {
  console.error("API failed to start", err);
  Sentry.captureException(err);
  void Sentry.flush(2_000).then(() => process.exit(1));
});
