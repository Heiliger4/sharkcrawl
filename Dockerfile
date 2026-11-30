# Sharkcrawl. Stage 1 builds the web app with Farm; stage 2 runs the server (no dependencies).

FROM node:24-bookworm-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4100 DB_FILE=/data/sharkcrawl.db STATIC_DIR=/app/web/dist/
COPY package.json ./
COPY src ./src
COPY sdk ./sdk
COPY --from=web /web/dist ./web/dist
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 4100
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:4100/api/health >/dev/null || exit 1
CMD ["node", "src/server.js"]
