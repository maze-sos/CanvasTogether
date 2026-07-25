import * as dotenv from "dotenv";
import { resolve } from "path";
import { z } from "zod";

// Local dev: root .env (dotenv never overrides already-set platform vars).
dotenv.config({ path: resolve(process.cwd(), "../../.env") });
dotenv.config();

const schema = z.object({
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  JWT_ACCESS_SECRET: z.string().min(10),
  JWT_REFRESH_SECRET: z.string().min(10),
  S3_ENDPOINT: z.string().url(),
  S3_PUBLIC_URL: z.string().url(),
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),
  S3_BUCKET: z.string().min(1),
  S3_REGION: z.string().min(1).default("auto"),
  API_PORT: z.coerce.number().int().default(3001),
  CORS_ORIGIN: z.string().min(1),
  SENTRY_DSN: z.string().optional().or(z.literal("")),
  NODE_ENV: z.string().default("development"),
});

// Fail fast at boot on missing/invalid config — not at first request.
const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment configuration:");
  for (const issue of parsed.error.issues) {
    console.error(`  ${issue.path.join(".")}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = parsed.data;
export const corsOrigins = env.CORS_ORIGIN.split(",").map((s) => s.trim());
