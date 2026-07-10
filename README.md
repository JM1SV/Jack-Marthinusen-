# Lead Finder

The safe, automatable half of the outreach funnel: **research + scoring**, not sending.

Give it a niche and a location; it uses Claude with web search to find real,
currently-operating businesses, scores each on **Fit / Content / Warmth**, and hands
you tracker-ready rows (with a **Download CSV** button). It leaves a website or Instagram
blank rather than invent one, so nothing fabricated ends up in your tracker.

## Why there's a backend

The old `lead-studio.jsx` called `api.anthropic.com` straight from the browser. That only
works inside a Claude artifact — deploy it and every request is a 401, and putting a key in
the frontend lets anyone open devtools and spend your credits. This version puts the key in a
Netlify **serverless function** (`netlify/functions/find-leads.mts`); the browser only ever
talks to `/api/find-leads`. The key never leaves the server.

## Run it locally

```bash
npm install
cp .env.example .env        # then paste your real ANTHROPIC_API_KEY into .env
npx netlify dev             # serves the page + function at http://localhost:8888
```

`netlify dev` has no request timeout, so this is the most reliable way to run larger batches.

## Deploy to Netlify

1. Push this repo to GitHub (already the case if you're reading this there).
2. In Netlify: **Add new site → Import from Git**, pick the repo. The build settings come
   from `netlify.toml` — no build command needed, publish dir is `.`.
3. **Site settings → Environment variables** → add `ANTHROPIC_API_KEY`.
4. Deploy.

### One caveat: function timeout

Web search across several leads can take a while. Netlify's synchronous functions time out at
**10s by default** (up to 26s on paid plans). If a large batch times out on the deployed site,
either keep the count small (default is 6) or run it locally with `netlify dev`, which has no
timeout. Bumping to a background function is the next step if you outgrow that.

## What it deliberately does NOT do

- **No DM sending.** Automating Instagram DMs violates Instagram's terms and risks the account
  your whole approach depends on. That stays manual.
- **No guessed contact details.** A blank cell beats a fabricated URL or handle.
- **No judging the actual video gap.** It scores from what's visible; you still open the top
  accounts and confirm their video is genuinely weak before reaching out.

## Model / API notes

Uses `claude-opus-4-8` with the `web_search_20260209` server tool and structured outputs
(`output_config.format`) so the function gets back clean, parseable JSON.
