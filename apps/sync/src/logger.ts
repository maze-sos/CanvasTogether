import { pino } from "pino";
import { env } from "./env";

/**
 * Structured logs, same shape as the API's nestjs-pino output so both services
 * aggregate together. Pretty-printed outside production only.
 */
export const log = pino({
  name: "sync",
  level: env.NODE_ENV === "production" ? "info" : "debug",
  ...(env.NODE_ENV === "production"
    ? {}
    : {
        transport: {
          target: "pino-pretty",
          options: { colorize: true, translateTime: "HH:MM:ss" },
        },
      }),
});
