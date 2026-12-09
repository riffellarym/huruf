---
title: HURUF
emoji: 📖
colorFrom: green
colorTo: yellow
sdk: docker
app_port: 7860
pinned: false
short_description: Quran recitation practice for non-Arabic speakers
---

# HURUF

Quran recitation practice for non-Arabic speakers: listen to Al-Husary, record your own recitation, get AI feedback on letters and tajweed, and learn each letter's makhraj. Built for the BuildGood Ramadan Buildathon 2026 (Quran track).

## Run locally

Needs Node 24, pnpm 10 and Python 3.13.

```
pnpm install
pip install --index-url https://download.pytorch.org/whl/cpu torch
pip install -r analysis/requirements.txt
cp .env.example .env    # then fill in the values
```

Start the API (it also starts the Python analysis service), then the web app in a second terminal:

```
pnpm --filter @workspace/api-server run dev
pnpm --filter @workspace/quran-reciter run dev
```

## Deploy

The `Dockerfile` builds one container for a Hugging Face Docker Space (free CPU Basic). Pushing to `main` on GitHub syncs the code to the Space through `.github/workflows/sync-to-hf.yml`.

Space secrets: `QF_PROD_ID_SECRET`, `QF_PROD_CLIENT_SECRET`, `QF_PRELIVE_ID_SECRET`, `QF_PRELIVE_CLIENT_SECRET`, and optionally `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` for reminders.

## Credits

See [CREDITS.md](CREDITS.md). Quran text and audio: Quran Foundation.
