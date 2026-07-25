/**
 * Sentry must initialise before any module it instruments is loaded. TypeScript
 * compiles `import` to hoisted `require` calls, so an `init()` placed below the
 * imports in main.ts runs *after* express, pg and ioredis are already required —
 * v8 auto-instrumentation then hooks nothing, and the SDK looks wired while
 * reporting nothing. Importing this file first is what fixes the ordering, so it
 * deliberately avoids importing ./env (which would drag app modules in with it).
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
