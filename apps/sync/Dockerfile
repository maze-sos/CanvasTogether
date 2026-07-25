FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /app
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages ./packages
COPY apps/sync ./apps/sync
RUN pnpm install --frozen-lockfile --filter @rcic/sync... --filter .
RUN pnpm --filter @rcic/shared build && pnpm --filter @rcic/db build && pnpm --filter @rcic/sync build

FROM node:22-alpine
# openssl: required by Prisma's engines (see apps/api/Dockerfile).
RUN corepack enable && apk add --no-cache openssl
WORKDIR /app
ENV NODE_ENV=production
# Fresh production-only install (pnpm prune --prod is a no-op in workspaces).
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY packages/db/package.json ./packages/db/package.json
COPY packages/db/prisma ./packages/db/prisma
COPY apps/sync/package.json ./apps/sync/package.json
RUN pnpm install --frozen-lockfile --prod --filter @rcic/sync... --filter .
COPY --from=build /app/packages/shared/dist ./packages/shared/dist
COPY --from=build /app/packages/db/dist ./packages/db/dist
COPY --from=build /app/apps/sync/dist ./apps/sync/dist
RUN pnpm --filter @rcic/db exec prisma generate
RUN addgroup -S app && adduser -S app -G app && chown -R app:app /app
USER app
CMD ["node", "apps/sync/dist/index.js"]
