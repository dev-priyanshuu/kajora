# Room Stager (web UI)

Next.js + TypeScript UI for the furniture video pipeline in the parent folder.

- **Users** (`/`): enter name + phone, pick furniture, upload a room video, get the generated video back.
- **Admin** (`/admin`): Dashboard, Furniture, Requests (input/output/prompt/cost), Costing, Settings (OpenRouter key, change password).
- Seed admin: `admin@test.com` / `Admin@123` (a banner asks you to change it).

## Run
```bash
cd web
npm install
npm run dev            # or: npm run build && npm start
```
Requires Node 22+ (uses built-in `node:sqlite`) and `ffmpeg`/`ffprobe` on PATH.

1. Start a tunnel to the app: `ngrok http 3000` (or `cloudflared tunnel --url http://localhost:3000`).
2. Sign in at `/admin`, open **Settings**, paste your OpenRouter key and the tunnel's `https://` URL as **Public base URL**.
3. Add furniture under **Furniture**, then try the user page.

OpenRouter downloads the room video from the Public base URL, so the tunnel must stay up while jobs run.

## Data
Everything lives in `web/data/` (`app.db` SQLite + `inputs/`, `outputs/`, `furniture/`). The API key is AES-GCM encrypted in the DB. Interrupted jobs resume on restart by their OpenRouter job id (no double charge).

## Vercel
SQLite and local files do not persist on Vercel, and jobs run for minutes. To deploy there, replace `src/lib/db.ts` + `src/lib/files.ts` (Postgres + Blob) and move `src/lib/worker.ts` to a queue/cron. Otherwise use a long-running host (VPS, Railway, Fly).
