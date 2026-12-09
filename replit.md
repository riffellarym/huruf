# HURUF

HURUF is a mobile-first Quran recitation practice web app for non-Arabic speakers, powered by the Quran Foundation Content API v4.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 8080)
- `pnpm --filter @workspace/quran-reciter run dev` — run the HURUF web frontend
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- Required secrets (server-only): `QF_PRELIVE_ID_SECRET` (client ID) and `QF_PRELIVE_CLIENT_SECRET` (client secret)

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- Frontend: React + Vite + Tailwind CSS + React Query (`artifacts/quran-reciter`)
- API: Express 5 (`artifacts/api-server`)
- Validation & Client: OpenAPI 3.1 + Orval (`@workspace/api-spec`, `@workspace/api-zod`, `@workspace/api-client-react`)

## Where things live

- `lib/api-spec/openapi.yaml` — OpenAPI contract for `/chapters`, `/reciters`, `/verses/by-key`
- `artifacts/api-server/src/lib/quran-foundation.ts` — Server-only OAuth2 `client_credentials` token cache & Quran Foundation Content API v4 client
- `artifacts/api-server/src/lib/quran-chapters-index.ts` — 114-surah index metadata used to populate picker order when pre-live serves Surahs 1–2
- `artifacts/api-server/src/routes/quran.ts` — Express routes validating and serving chapters, reciters, and verses
- `artifacts/quran-reciter/src/pages/practice.tsx` — Mobile-first HURUF practice workspace (ayah picker, RTL Uthmani reader, word-by-word audio, synchronized reference playback)

## Architecture decisions

- All Quran Foundation Content API requests run server-side using OAuth2 `client_credentials` with granular read scopes (`content.quran.read content.translations.read content.audio.read content.metadata.read`) and `x-auth-token` / `x-client-id` headers. Secrets never reach the browser.
- Mahmoud Khalil Al-Husary's recitation ID is resolved dynamically from `/resources/recitations` rather than hardcoded.
- Word-by-word audio URLs are resolved against `https://audio.qurancdn.com/`, and reference playback uses `/chapter_recitations/{reciter_id}/{chapter_number}?segments=true` for millisecond-accurate word highlighting.

## Product

- Ayah picker for any surah/ayah with Al-Fatihah and Juz' 30 listed first.
- RTL Uthmani reader (32px–38px) with tappable word-by-word audio, toggleable English translation and transliteration, and synchronized reference playback at 0.75x or 1x speed.
- No sign-in or user accounts. Attribution footer: "Quran text and audio: Quran Foundation".
