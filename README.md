# BIST30 ML Terminal — Vercel Deployment

## Deploy in 2 minutes

### Option A: GitHub + Vercel (recommended)
1. Create a new repo on GitHub
2. Upload ALL files from this folder (keep the folder structure!)
3. Go to [vercel.com](https://vercel.com) → "New Project" → Import your repo
4. Click "Deploy" — done!

### Option B: Vercel CLI
```bash
npm i -g vercel
cd bist30-vercel
vercel
```

## How it works
- `api/bist30.js` — Serverless function that fetches 1-year daily data from Yahoo Finance for all 30 BIST stocks
- `api/prices.js` — Quick price refresh (last 5 days only)
- `public/index.html` — Complete Bloomberg-style terminal with neural network ML
- `vercel.json` — Routes configuration

## Share with anyone
After deploying, Vercel gives you a URL like `your-project.vercel.app`. Anyone with that link can see the terminal with real live data. No login, no setup.
