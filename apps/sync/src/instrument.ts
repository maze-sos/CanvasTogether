/**
 * Sentry must be initialised before any module it instruments is loaded.
 * TypeScript compiles `import` to hoisted `require` calls, so an `init()` sitting
 * below the imports in index.ts runs *after* hocuspocus/prisma/ws are already
 * required — auto-instrumentation then hooks nothing. Importing this file first
 * is what makes the ordering correct, so it must not import app modules itself
 * (hence raw process.env rather than ./env).
 */
import * as dotenv from "dotenv";
import { resolve } from "path";
import * as Sentry from "@sentry/node";

dotenv.config({ path: resolve(process.cwd(), "../../.env") });
dotenv.config();

const dsn = process.env.SENTRY_DSN;
if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV ?? "development",
    tracesSampleRate: 0,
  });
}

export const sentryEnabled = Boolean(dsn);
