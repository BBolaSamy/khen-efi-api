# ---- build: install everything, generate the Prisma client, compile ----
# Node 22 on Alpine, pinned by digest: the same base on every build, and a build needs no
# registry lookup when it is already cached. Update by pulling node:22-alpine and copying its digest.
ARG NODE_IMAGE=node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY db/schema.prisma db/schema.prisma
RUN npm ci
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src src
RUN npm run build && npm prune --omit=dev

# ---- runtime: compiled code, production dependencies, non-root ----
FROM ${NODE_IMAGE} AS runtime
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
