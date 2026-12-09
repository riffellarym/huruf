# HURUF web app + API — container for Render (free web service).
# Pronunciation analysis runs on the Hugging Face Space set in ANALYSIS_SPACE,
# so this image needs Node only.

# ---------- 1. Build the web app and API ----------
FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
COPY . .
RUN pnpm install --frozen-lockfile
ENV NODE_ENV=production BASE_PATH=/
RUN pnpm --filter @workspace/quran-reciter run build \
 && pnpm --filter @workspace/api-server run build

# ---------- 2. Runtime ----------
FROM node:24-bookworm-slim AS runtime
WORKDIR /app
COPY data ./data
COPY --from=build /app/artifacts/api-server/dist ./artifacts/api-server/dist
COPY --from=build /app/artifacts/quran-reciter/dist/public ./artifacts/quran-reciter/dist/public
RUN mkdir -p .local && chown -R node /app
USER node

# Render sets PORT itself; 10000 is its default
ENV NODE_ENV=production PORT=10000
EXPOSE 10000
CMD ["node", "--enable-source-maps", "artifacts/api-server/dist/index.mjs"]
