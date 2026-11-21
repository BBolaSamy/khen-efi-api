# syntax=docker/dockerfile:1

# ---- build: install everything, generate the Prisma client, compile ----
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY db/schema.prisma db/schema.prisma
RUN npm ci
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src src
RUN npm run build && npm prune --omit=dev

# ---- runtime: compiled code, production dependencies, non-root ----
FROM node:22-alpine AS runtime
ENV NODE_ENV=production PORT=3000 TZ=Africa/Cairo
WORKDIR /app
RUN apk add --no-cache openssl tzdata
COPY --from=build --chown=node:node /app/node_modules node_modules
COPY --from=build --chown=node:node /app/dist dist
COPY --chown=node:node package.json ./
COPY --chown=node:node db db
COPY --chown=node:node scripts/migrate.mjs scripts/migrate.mjs
ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION
USER node
EXPOSE 3000
# Migrations run as a one-off container: `docker run <image> node scripts/migrate.mjs`
CMD ["node", "dist/main.js"]
