# Multi-stage build for the NestJS API. Railway and the compose "full" profile
# build from this same file, so local and prod images are identical.
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /app
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages ./packages
COPY apps/api ./apps/api
RUN pnpm install --frozen-lockfile --filter @rcic/api... --filter .
RUN pnpm --filter @rcic/shared build && pnpm --filter @rcic/db build && pnpm --filter @rcic/api build

FROM node:22-alpine
# openssl: Prisma's engines link against it; without it engine detection
# falls back to the wrong libssl variant and migrate/query calls fail.
RUN corepack enable && apk add --no-cache openssl
WORKDIR /app
ENV NODE_ENV=production
# Fresh production-only install (pnpm prune --prod is a no-op in workspaces).
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY packages/db/package.json ./packages/db/package.json
COPY packages/db/prisma ./packages/db/prisma
COPY apps/api/package.json ./apps/api/package.json
RUN pnpm install --frozen-lockfile --prod --filter @rcic/api... --filter .
COPY --from=build /app/packages/shared/dist ./packages/shared/dist
COPY --from=build /app/packages/db/dist ./packages/db/dist
COPY --from=build /app/apps/api/dist ./apps/api/dist
# Generate the Prisma client HERE so its engines match this stage's openssl.
RUN pnpm --filter @rcic/db exec prisma generate
# Drop root before running the app.
RUN addgroup -S app && adduser -S app -G app && chown -R app:app /app
USER app
# Run pending migrations before rollout, then start. Calls the prisma binary
# directly — no pnpm/corepack (and no network) needed at container boot.
CMD ["sh", "-c", "cd packages/db && ./node_modules/.bin/prisma migrate deploy && cd /app && node apps/api/dist/main.js"]
