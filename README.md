# HURUF

Quran recitation practice for non-Arabic speakers: listen to Al-Husary, record your own recitation, get AI feedback on letters and tajweed, and learn each letter's makhraj. Built for the BuildGood Ramadan Buildathon 2026 (Quran track).

## How it's hosted (free)

| Part | Where | Folder |
| --- | --- | --- |
| Web app + API | Render free web service, built from `Dockerfile` | `artifacts/`, `data/` |
| Pronunciation analysis | Hugging Face Gradio Space (free tier) | `analysis/` + `hf-space/` |

The API calls the Space when `ANALYSIS_SPACE` is set. Without it (local development), the API starts `analysis/server.py` itself.

Pushing to `main` updates both: Render redeploys automatically, and `.github/workflows/sync-to-hf.yml` publishes the analysis code to the Space.

### Render environment variables

`QF_PROD_ID_SECRET`, `QF_PROD_CLIENT_SECRET`, `QF_PRELIVE_ID_SECRET`, `QF_PRELIVE_CLIENT_SECRET`, `ANALYSIS_SPACE` (e.g. `FellaRym/huruf-analysis`), `ANALYSIS_API_KEY`, and optionally `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` for reminders.

### Hugging Face Space secret

`ANALYSIS_API_KEY` (same value as on Render).

## Run locally

Needs Node 24, pnpm 10 and Python 3.12+.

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

## Credits

See [CREDITS.md](CREDITS.md). Quran text and audio: Quran Foundation.
