import { pino } from "pino";
import { env } from "./env";

export const log = pino({
  name: "worker",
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
