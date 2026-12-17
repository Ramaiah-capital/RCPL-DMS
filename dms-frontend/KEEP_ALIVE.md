# Keep Supabase project active

Supabase pauses free-tier projects after **7 days of inactivity**. This project has a
Vercel Cron job that pings Supabase once a day so it is never paused.

## What is configured

- `api/keep-alive.js` — a serverless function that GETs
  `https://<project>.supabase.co/auth/v1/settings` (a public endpoint) with the anon key.
- `vercel.json` — `crons` runs `/api/keep-alive` daily at **03:00 UTC**
  (`0 3 * * *`), and rewrites all SPA routes to `index.html` (fixes 404 on refresh).

## Vercel setup (required)

1. In **Vercel → Project Settings → Environment Variables (Production)**, add:
   - `VITE_SUPABASE_URL` — same value as in `dms-frontend/.env`
   - `VITE_SUPABASE_ANON_KEY` — same value as in `dms-frontend/.env`
2. Make sure the project's **Root Directory** is `dms-frontend`,
   **Build Command** is `npm run build`, and **Output Directory** is `dist`.
3. **Redeploy** so `vercel.json` and the `api/` function are applied.

## Verify

Open `https://<your-deployment>/api/keep-alive`. It should return something like:

```json
{ "ok": true, "pingedAt": "...", "supabaseStatus": 200 }
```

Vercel Hobby plans include one cron job per day, which is enough for this purpose.
If the schedule needs to be changed, edit `crons[0].schedule` in `vercel.json`.
