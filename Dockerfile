# syntax=docker/dockerfile:1.7
# EventSeat API: multi-stage build -> small, non-root runtime image.

ARG NODE_VERSION=22

# 1. Dependencies (cached until the lockfile changes). Scripts are skipped so
#    Husky's `prepare` hook does not run inside the image.
FROM node:${NODE_VERSION}-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts --no-audit --no-fund

# 2. Compile TypeScript, then drop dev dependencies.
FROM deps AS build
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev --ignore-scripts

# 3. Runtime: only compiled JS and production dependencies, run as `node`.
FROM node:${NODE_VERSION}-alpine AS runtime
ENV NODE_ENV=production \
    PORT=4000
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
USER node
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/api/v1/health/ready').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
# One-off tasks run from the same image, e.g.:
#   node dist/scripts/syncIndexes.js | node dist/scripts/seedAdmin.js | node dist/scripts/seedDemo.js
CMD ["node", "dist/server.js"]
