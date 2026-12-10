# LongTail Scout — Live Demo Deployment Plan (Free Tiers Only)

**Goal:** A public live-demo URL for Superteam Earn judges, at $0 cost, that stays up through the judging window.

**App profile (why this is easy):** LongTail Scout is a zero-dependency Node.js server (Node ≥ 22, `npm start`, no build step, no database). It serves static files from `public/` plus JSON API routes that proxy/aggregate CoinGecko calls server-side. The only runtime needs are: an HTTP port, outbound HTTPS to `api.coingecko.com`, and optional env vars. That profile fits almost every free tier — the differences that matter are **cold starts**, **sleep behavior**, and **how much adaptation** each platform needs.

> ⚠️ Free-tier terms change often. Verify the current limits on each provider's pricing page at deploy time; this plan reflects terms as generally published in 2025–2026 and flags where to double-check.

---

## Options Compared

### 1. Render (Free Web Service) — ⭐ RECOMMENDED

- **Fit:** Native Node support. Zero code changes: Render runs `npm start` directly.
- **Free tier:** 750 instance-hours/month per workspace; 512 MB RAM; deploys from GitHub.
- **Catch:** Free instances **spin down after ~15 minutes idle**; first request after sleep takes ~30–60s to wake (cold start). Outbound bandwidth is capped monthly.
- **Adaptation needed:** None, provided the server binds `process.env.PORT` (see step 2 — verify this in code before deploying).
- **Judge experience:** Fine *if* mitigated (keep-alive ping + warm-up before sharing the link). See "Cold-Start Mitigations" below.
- **Verify at deploy time:** current free-tier hours and spin-down policy on render.com/pricing.

### 2. Fly.io

- **Fit:** Runs the app in a small VM/container. Excellent performance, no sleep on paid small machines.
- **Free tier:** Historically offered small free allowances, but Fly.io moved to **pay-as-you-go with a trial/credit model** — a truly free, card-free, always-on deployment is **not guaranteed**. A tiny `shared-cpu-1x` 256 MB machine costs roughly a few dollars/month if free allowance doesn't cover it.
- **Adaptation needed:** A `Dockerfile` (trivial for zero-dep Node: `FROM node:22-alpine`) or Fly's Node builder; `fly.toml` config; `flyctl` CLI workflow.
- **Judge experience:** Best latency and no forced sleep if the machine stays up.
- **Verdict:** Great if a free allowance is active on your account; **do not rely on it as the $0 plan** without checking your billing page first. Keep as the upgrade path if Render's cold starts prove painful during judging.

### 3. Railway (Trial / Hobby)

- **Fit:** Native Node, GitHub deploys, very smooth DX.
- **Free tier:** Trial gives a small one-time credit (~$5) and limited time; after that it's a paid Hobby plan (~$5/month). **Not a durable free tier** for a multi-week judging window.
- **Adaptation needed:** None (`npm start` detected automatically; set `PORT` handling as with Render).
- **Judge experience:** No sleep while funded; dies when trial credit runs out — a real risk mid-judging.
- **Verdict:** Good emergency backup for a few days; not the primary plan.

### 4. Vercel (Serverless Adaptation)

- **Fit:** Free Hobby tier is generous and **does not sleep** in the Render sense (serverless functions cold-start in ~100–500 ms, far better than a 60s VM wake).
- **Adaptation needed:** **Real work.** Vercel does not run a long-lived `npm start` server. You must refactor: static assets from `public/` served directly, and each API route re-expressed as a serverless function under `api/` (e.g. `api/ask.js`, `api/pools.js`) exporting a `(req, res)` handler. The agent/router/scoring modules in `src/` can be imported by those functions unchanged — the refactor is a thin adapter layer, not a rewrite. Watch function timeouts (Hobby: ~10–60s depending on config) — CoinGecko aggregation calls must complete inside that window; parallelize fetches.
- **Judge experience:** Fast, always available, custom domain easy.
- **Verdict:** Best judge experience, highest adaptation cost (~1–2 hours). Choose this **if** Render cold starts worry you and time permits; otherwise Render + mitigations is enough. Keep the server entrypoint in the repo either way so `npm start` still works locally (listing requirement).

### 5. Cloudflare Workers (Edge Adaptation)

- **Fit:** Free tier is very generous (100k requests/day) and globally fast with no cold-start problem.
- **Adaptation needed:** **Most work.** Workers run on V8 isolates, not Node: no `node:http` server, limited Node API compatibility (`nodejs_compat` flag helps but file-system access for snapshot data is unavailable — snapshots would move to KV storage or be bundled as JSON imports). Requires rewriting the server layer to the `fetch` handler model and serving static assets via Workers Sites / static assets binding.
- **Judge experience:** Excellent once adapted.
- **Verdict:** Overkill for this hackathon timeline. Listed for completeness; not recommended unless the team already knows Workers.

### 6. GitHub Pages (Static-Only Degraded Mode)

- **Fit:** Free, zero config, serves `public/` as a static site.
- **Adaptation needed:** No server = **no server-side CoinGecko proxy**. The page would have to call CoinGecko directly from the browser (public endpoints work with CORS for many routes, but rate limits hit per-visitor IP, the API key — if any — is exposed, and on-chain aggregation gets slower and flakier). Realistically this degrades to **snapshot-only mode**: ship the bundled snapshot JSON and label everything stale.
- **Judge experience:** Instant load, but judges see stale data and can't test live queries — weakens the core "live, cited data" pitch.
- **Verdict:** **Emergency fallback only** (e.g. primary host dies during judging). Also useful as a permanent mirror of the snapshot demo. Not the primary submission link.

### Summary Table

| Option | $0 durable? | Sleep / cold start | Code changes | Judge experience |
|---|---|---|---|---|
| **Render free** ⭐ | Yes (750 h/mo) | Sleeps ~15 min idle; 30–60s wake | None (bind `PORT`) | Good with mitigations |
| Fly.io | Uncertain (credit-based) | None if machine runs | Dockerfile + fly.toml | Excellent |
| Railway trial | No (credit expires) | None while funded | None | Good until credit ends |
| Vercel Hobby | Yes | ~0.1–0.5s function cold start | Refactor routes to `api/` functions | Excellent |
| Cloudflare Workers | Yes | Negligible | Rewrite server layer; KV for snapshots | Excellent |
| GitHub Pages | Yes | None (static) | Degrades to snapshot-only | Weak (stale data) |

**Recommendation: Render free tier as primary**, with the cold-start mitigations below. If time remains after submission, add the Vercel adapter as a mirror and swap the listing URL if it proves faster. Keep GitHub Pages snapshot mode documented as the break-glass fallback.

---

## Recommended Path: Render Free — Step by Step

### Prerequisites

- [ ] Public GitHub repo pushed, with `package.json` containing `"start": "node src/server.js"` (adjust path to the actual entrypoint) and `"engines": { "node": ">=22" }`.
- [ ] Server binds the platform port: `const PORT = process.env.PORT || 3000;` and listens on `0.0.0.0`. **Verify in code before deploying** — this is the #1 cause of failed first deploys.
- [ ] Health-check route exists: `GET /health` returns `200 {"ok":true}` (add it if missing — 3 lines).
- [ ] App runs clean locally: `npm start` → open `http://localhost:3000` → run one Ask query end-to-end.

### Deploy steps

1. Go to **render.com** → sign up / log in with GitHub (free, no card required for the free tier at time of writing — confirm on the signup page).
2. **New → Web Service** → connect the GitHub repo `longtail-scout` (or your repo name) → select branch `main`.
3. Configure:
   - **Name:** `longtail-scout` (becomes `https://longtail-scout.onrender.com`)
   - **Runtime:** Node
   - **Build Command:** *(leave empty or `echo "no build needed"` — zero dependencies, nothing to install. If Render insists on a command, use `npm install --omit=dev` which is a no-op here.)*
   - **Start Command:** `npm start`
   - **Instance Type:** Free
   - **Health Check Path:** `/health`
   - **Auto-Deploy:** On (redeploys on push to `main` — convenient during the hackathon; consider turning off after submission freeze).
4. **Environment variables** (Render dashboard → service → Environment):
   | Variable | Value | Required? |
   |---|---|---|
   | `COINGECKO_API_KEY` | Your CoinGecko Demo/Pro API key | Optional — app works keyless at lower rate limits; set it if you have one |
   | `COINGECKO_API_BASE` | `https://api.coingecko.com/api/v3` (or Pro base `https://pro-api.coingecko.com/api/v3` if using a Pro key) | Optional — only if code reads it |
   | `NODE_ENV` | `production` | Recommended |
   | `PORT` | *(do not set — Render injects it)* | — |
5. Click **Create Web Service**. First deploy takes ~2–5 minutes. Watch the deploy log for `listening on port …`.
6. Open `https://longtail-scout.onrender.com` and run the verification checklist below.
7. Put the final URL into SUBMISSION.md `[DEMO_URL]`, the README, and the video description.

### Optional: `render.yaml` (infrastructure as code)

Commit this to the repo root so the deploy is reproducible from the repo alone:

```yaml
services:
  - type: web
    name: longtail-scout
    runtime: node
    plan: free
    buildCommand: echo "zero-dependency app — nothing to build"
    startCommand: npm start
    healthCheckPath: /health
    envVars:
      - key: NODE_ENV
        value: production
      - key: COINGECKO_API_KEY
        sync: false  # set value in Render dashboard, never commit the key
```

---

## Health Check

- **URL:** `https://longtail-scout.onrender.com/health`
- **Expected:** HTTP 200, body `{"ok":true}` (include a timestamp/uptime field if the implementation provides one).
- Render uses this path to decide the instance is live; judges and your keep-alive pinger (below) use it to confirm availability. If `/health` doesn't exist yet, add it before deploying — do not point Render's health check at `/` (a slow homepage render can cause false-negative restarts).

---

## Free-Tier Sleep / Cold Starts: Impact on Judges + Mitigations

**The problem:** On Render free, the instance spins down after ~15 minutes without traffic. The next visitor — quite possibly a judge clicking your listing link — waits 30–60 seconds staring at a loading page. Some judges will assume the demo is broken and move on. This is the single biggest free-tier risk to your score.

**Mitigations (apply all of them):**

1. **Keep-alive ping:** Use a free uptime pinger (e.g. UptimeRobot free plan, or cron-job.org) to `GET /health` every 5–10 minutes. This keeps the instance warm during the judging window. Note: 24/7 pinging consumes the 750 free hours/month — a month of always-on is ~730 hours, which fits, but only just; ping at 10-minute intervals and stop the pinger after judging ends. (Check Render's current terms on keep-alive pinging at deploy time.)
2. **Warm-up before sharing:** Click the demo link yourself 2 minutes before posting it anywhere (submission, X post, video description). Never share a cold URL.
3. **Fast first paint:** The landing page should render its shell instantly and show a friendly "Waking the scout… fetching live CoinGecko data" state if API calls are slow, rather than a blank page. (If the server itself is asleep, the browser shows a pending load — mitigations 1–2 are what protect against that.)
4. **Snapshot resilience:** If CoinGecko rate-limits during a judge's session, the app must fall back to labeled snapshot data instead of erroring (already a core feature — verify it triggers correctly on the deployed instance, not just locally).
5. **Honest note in README:** One line — "Hosted on a free tier; first load after idle may take up to a minute to wake." Judges who read it will wait; judges who don't are protected by mitigations 1–2.
6. **Backup URL ready:** Keep the Vercel or GitHub Pages fallback URL (above) in the README as "Mirror (snapshot mode)" so a Render outage during judging isn't fatal.

---

## Pre-Submission Verification Checklist

Run every item against the **deployed URL** (not localhost) before submitting:

- [ ] `GET /health` returns 200 in <2s (after warm-up).
- [ ] Homepage loads; CoinGecko attribution visible in footer.
- [ ] Ask box: due-diligence query returns a memo with risk score, factor breakdown, and citation chips showing endpoint + fetch time.
- [ ] Ask box: "why did it move" query returns price windows, category-median comparison, trending rank, pool flow.
- [ ] Pool Scout view lists current Solana pools with reserve/FDV/age/txns and flag reasons.
- [ ] Gainers + category momentum + compare queries each return grounded results (spot-check one figure against coingecko.com manually).
- [ ] Wallet connect: Phantom/Solflare connects read-only; holdings priced with citations. (Test with the demo wallet.)
- [ ] Price-check guard: sample quote returns a pass/warn verdict with deviation %.
- [ ] Snapshot fallback: force it (env flag or blocked-network test) and confirm the stale-data banner shows the original fetch timestamp.
- [ ] Cold-start test: wait 20+ minutes (or trigger a redeploy), load the URL cold, time the wake. Confirm keep-alive pinger is active afterward.
- [ ] Mobile check: open the demo URL on a phone; Ask box usable, tables scroll, citations legible.
- [ ] No secrets exposed: view page source + network tab — `COINGECKO_API_KEY` must never appear client-side (all CoinGecko calls go through the server).
- [ ] README links updated: live demo URL, video URL, GitHub URL all resolve. Screenshots (2–4) present.
- [ ] SUBMISSION.md placeholders `[DEMO_URL]`, `[GITHUB_URL]`, `[VIDEO_URL]` replaced with final URLs.
- [ ] Uptime pinger running; calendar reminder set to check the demo once daily during the judging window.
