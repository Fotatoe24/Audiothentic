# Audiothentic

Record or upload a voice clip, get a real vs. AI-generated verdict from your
trained CNN model (with emotion features), with confidence scores.

## Deploy to Vercel

```bash
npm install -g vercel
cd audiothentic-app
npm install
vercel
```
Follow the prompts — you'll get a live URL in under a minute.

Or via GitHub: push this folder to a repo, then import it at
https://vercel.com/new — Vercel auto-detects Vite, no config needed.

## Run locally

```bash
npm install
npm run dev
```
Opens at http://localhost:5173

## Before it works

This frontend needs the backend (`audiothentic-backend/`) deployed first —
see that folder's README. Once deployed, paste its URL into the "Backend
connection" field at the top of the app (it's saved automatically after
that).
