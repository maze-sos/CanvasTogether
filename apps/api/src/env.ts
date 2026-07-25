import * as dotenv from "dotenv";
import { resolve } from "path";
import { z } from "zod";

// Local dev: root .env (dotenv never overrides already-set platform vars).
dotenv.config({ path: resolve(process.cwd(), "../../.env") });
dotenv.config();

const schema = z
  .object({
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
    // Comma-separated allowlist; each entry must be a real origin, or CORS
    // silently never matches and the browser errors look like a server fault.
    CORS_ORIGIN: z.string().min(1),
    // A non-URL DSN silently disables Sentry, so validate the shape rather than
    // discovering at incident time that nothing was ever reported.
    SENTRY_DSN: z.union([z.string().url(), z.literal("")]).optional(),
    // Constrained because `=== "production"` gates log level and transport: a
    // typo used to mean pretty-printed debug logs in production.
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
  })
  .refine((e) => e.JWT_ACCESS_SECRET !== e.JWT_REFRESH_SECRET, {
    path: ["JWT_REFRESH_SECRET"],
    // Same secret for both would make every 30-day refresh token a valid access
    // token (and a valid WebSocket credential).
    message: "must differ from JWT_ACCESS_SECRET",
  })
  .superRefine((e, ctx) => {
    for (const origin of e.CORS_ORIGIN.split(",")) {
      const trimmed = origin.trim();
      if (trimmed === "*") continue;
      if (!/^https?:\/\/[^\s/]+$/.test(trimmed)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["CORS_ORIGIN"],
          message: `"${trimmed}" is not a valid origin (scheme://host[:port], no trailing path)`,
        });
      }
    }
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
