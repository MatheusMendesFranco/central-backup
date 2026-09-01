# syntax=docker/dockerfile:1.7
FROM node:22.23.2-bookworm-slim AS dependencies
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json .npmrc ./
RUN npm ci

FROM dependencies AS build
COPY . .
RUN npm run typecheck && npm run build

FROM dependencies AS production-dependencies
RUN npm prune --omit=dev && npm cache clean --force

FROM node:22.23.2-bookworm-slim AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    CENTRAL_AUTH_MODE=password \
    CENTRAL_SQLITE_PATH=/app/data/central.sqlite \
    CENTRAL_STORAGE_PATH=/app/data/storage \
    CENTRAL_MIGRATIONS_PATH=/app/drizzle
WORKDIR /app
COPY --from=production-dependencies --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/drizzle ./drizzle
COPY --from=build --chown=node:node /app/server ./server
COPY --from=build --chown=node:node /app/scripts/migrate-vps.mjs /app/scripts/bootstrap-admin.mjs /app/scripts/backup-vps.mjs /app/scripts/restore-vps.mjs ./scripts/
COPY --from=build --chown=node:node /app/package.json ./package.json
RUN mkdir -p /app/data/storage /app/backups \
    && chown -R node:node /app/data /app/backups \
    && chmod 700 /app/data /app/backups
USER node
EXPOSE 3000
VOLUME ["/app/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/readiness').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["node", "server/vps.mjs"]
