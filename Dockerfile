# HURUF — single container for a Hugging Face Docker Space (free CPU Basic).
# Runs the Express API + built web app on port 7860; the API starts the
# Python analysis service internally on 127.0.0.1:5055.

# ---------- 1. Build the web app and API ----------
FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
COPY . .
RUN pnpm install --frozen-lockfile
ENV NODE_ENV=production BASE_PATH=/
RUN pnpm --filter @workspace/quran-reciter run build \
 && pnpm --filter @workspace/api-server run build

# ---------- 2. Runtime: Python 3.13 + Node 24 ----------
FROM python:3.13-slim-bookworm AS runtime
COPY --from=build /usr/local/bin/node /usr/local/bin/node

# Hugging Face runs Spaces as user 1000
RUN useradd -m -u 1000 user
WORKDIR /app

COPY analysis/requirements.txt analysis/requirements.txt
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch \
 && pip install --no-cache-dir -r analysis/requirements.txt

COPY --chown=user analysis ./analysis
COPY --chown=user data ./data
COPY --from=build --chown=user /app/artifacts/api-server/dist ./artifacts/api-server/dist
COPY --from=build --chown=user /app/artifacts/quran-reciter/dist/public ./artifacts/quran-reciter/dist/public

# Download the HisnLabs Tajweed v2 weights at build time so the Space starts fast.
# Set --build-arg FETCH_MODEL=0 to skip (the service then downloads on first start).
ARG FETCH_MODEL=1
RUN if [ "$FETCH_MODEL" = "1" ]; then \
      cd analysis && python -c "import server; server.ensure_model_present()" && chown user model.safetensors; \
    fi

RUN mkdir -p /app/.local && chown -R user /app/.local
USER user

ENV NODE_ENV=production PORT=7860 HOME=/home/user ANALYSIS_THREADS=2
EXPOSE 7860
CMD ["node", "--enable-source-maps", "artifacts/api-server/dist/index.mjs"]
