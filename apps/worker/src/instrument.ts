/**
 * Sentry must initialise before the modules it instruments are required — see
 * the comment in apps/sync/src/instrument.ts for why import order decides this.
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
