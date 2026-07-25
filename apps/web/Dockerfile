FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /app
ARG VITE_API_URL
ARG VITE_SYNC_URL
ENV VITE_API_URL=$VITE_API_URL VITE_SYNC_URL=$VITE_SYNC_URL
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages ./packages
COPY apps/web ./apps/web
RUN pnpm install --frozen-lockfile --filter @rcic/web... --filter .
RUN pnpm --filter @rcic/shared build && pnpm --filter @rcic/web build

FROM nginx:alpine
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
