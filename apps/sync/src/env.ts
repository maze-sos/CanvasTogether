import * as dotenv from "dotenv";
import { resolve } from "path";
import { z } from "zod";

dotenv.config({ path: resolve(process.cwd(), "../../.env") });
dotenv.config();

const schema = z.object({
  DATABASE_URL: z.string().url(),
  JWT_ACCESS_SECRET: z.string().min(10),
  SYNC_PORT: z.coerce.number().int().default(3002),
  // A non-URL DSN silently disables Sentry, so validate the shape rather than
  // discovering at incident time that nothing was ever reported.
  SENTRY_DSN: z.union([z.string().url(), z.literal("")]).optional(),
  // Constrained because `=== "production"` gates log level/transport: a typo
  // used to mean pretty-printed debug logs in production.
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment configuration:");
  for (const issue of parsed.error.issues) {
    console.error(`  ${issue.path.join(".")}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = parsed.data;
