# LongTail Scout — Demo Video Script (≤ 3:00)

**Target length:** 2:45–2:55. Hard cap 3:00 for the Superteam Earn listing.
**Format:** Screen recording with voiceover. No face cam required. Record at 1920×1080, browser zoom 110–125% so figures and citations are legible on a phone.

> Core story in one line: *LongTail Scout is a Solana research agent where every number is traceable to a CoinGecko endpoint and a fetch timestamp — no hallucinated prices, ever.*

---

## Timestamped Script

### 0:00–0:20 — Hook / Problem

**On screen:** LongTail Scout home page, Ask box empty and focused. Cursor idle. Title and CoinGecko attribution visible.

**Narration (say exactly, ~45 words ≈ 18s):**
> "Solana's long tail moves fast — and most AI crypto tools invent numbers. LongTail Scout doesn't. It's a Solana research agent powered by CoinGecko, where every figure cites its endpoint and fetch time. Let me show you."

**Action at 0:18:** Start typing the first query (below) so the transition feels continuous.

---

### 0:20–0:55 — Ask Box + Due-Diligence Memo (Risk Score)

**On screen — do this:**
1. Type into the Ask box: `due diligence on JUP` (fallback token if JUP data is thin on recording day: `BONK` or `WIF` — pick whichever shows the richest pool data in your pre-flight check).
2. Submit. Let the memo render fully before scrolling.
3. Slow-scroll the memo top to bottom: headline stats → 0–100 risk score → factor breakdown → category comparables.
4. Hover / point cursor at one citation chip (e.g. `GET /coins/jupiter-exchange-solana · fetched 14:02:11 UTC`).

**Narration:**
> "I ask in plain English. The agent routes this to a due-diligence memo: market cap, liquidity, 24-hour change — and an explainable risk score from 0 to 100, built from liquidity, turnover, volatility, drawdown from all-time high, pool age, and buy-sell imbalance. Every factor shows its inputs. And every number — [pause, cursor on citation] — cites the exact CoinGecko endpoint and the second it was fetched. If a judge wants to verify a figure, they can replay the call."

**Key visual beat:** The risk-score factor bars + the citation chip. Hold 2 seconds on the citation.

---

### 0:55–1:25 — "Why Did It Move?" Explainer

**On screen — do this:**
1. Clear the Ask box. Type: `why did BONK move today?` (or whichever token is trending in pre-flight).
2. Submit. Scroll to the explainer panel: price windows (1h / 24h / 7d), category median comparison, trending rank, pool volume and buy/sell split.
3. Point cursor at the "vs. category median" line and the buy/sell bar.

**Narration:**
> "Second question every trader asks: why did it move? LongTail Scout answers with evidence, not vibes — price across 1-hour, 24-hour and 7-day windows, how it performed versus its category median, its trending rank, and whether on-chain pool flow was actually buy-side. If the move is just beta, it says so. If it's token-specific, the pool data shows it."

---

### 1:25–1:55 — New Solana Pool Scout (Daily Brief)

**On screen — do this:**
1. Click the **Pool Scout / Daily Brief** view (or ask: `scout new Solana pools`).
2. Show the screened table: pool, pair, reserve, FDV, age, 24h transactions, pass/flag status.
3. Click one flagged pool row to expand its detail (reserve/FDV ratio, age, txn count vs. thresholds).

**Narration:**
> "For the long tail itself: the Pool Scout screens brand-new Solana pools — Raydium, Orca, Meteora — by reserve, fully-diluted valuation, pool age and transaction count, straight from CoinGecko's on-chain data. Pools that look like honeypots or one-wallet launches get flagged with the reason shown. This becomes a daily brief you can scan in thirty seconds."

---

### 1:55–2:25 — Wallet Connect + Swap Price-Check Guard

**On screen — do this:**
1. Click **Connect Wallet**. Approve the read-only connection in Phantom/Solflare (pre-unlocked before recording — see checklist).
2. Show holdings priced live: each SPL token with CoinGecko price, USD value, and citation.
3. Open the **Price-Check** tool. Paste a sample swap quote (pre-stage one; see checklist) and run the check. Show the verdict banner: quote vs. CoinGecko market price, deviation %, pass/warn flag.

**Narration:**
> "Connect a Solana wallet — read-only, no signing, no custody — and holdings are priced live from CoinGecko token prices. Then the guard: paste any swap quote and LongTail Scout checks it against the CoinGecko market price. If a quote deviates beyond tolerance — bad routing, thin pool, or worse — it flags it before you sign anything."

**Safety line (keep in):** "Read-only" and "before you sign" matter to judges. Do not cut them.

---

### 2:25–2:40 — CLI + Offline Snapshot Honesty (fast cut)

**On screen — do this:**
1. Cut to terminal (pre-opened, large font). Run: `node src/cli.js ask "top Solana gainers today"` — let output render.
2. Cut back to web UI. Toggle **Snapshot Mode** (or show the stale-data banner from your pre-staged snapshot). Point at the amber "Snapshot data — fetched [timestamp], may be stale" label.

**Narration:**
> "Everything the web agent does, the CLI does too — same router, same citations. And if the API rate-limits, the app falls back to a local snapshot — clearly labeled as stale, with its original fetch time. It never silently passes old data off as live."

---

### 2:40–2:55 — Close: Solana + CoinGecko Grounding Story

**On screen:** Return to the home page / memo view. End card (simple text overlay is fine): project name, "Powered by CoinGecko API", GitHub URL, live demo URL.

**Narration:**
> "LongTail Scout: Solana-native — SPL tokens, on-chain pools, wallet-aware — and CoinGecko-grounded, with a citation on every number. Zero dependencies, runs with npm start. Links below. Thanks for watching."

**End at ≤ 2:55.** Leave 3–5 seconds of end card if you need padding; do not add new narration after 2:55.

---

## Timing Safety

| Segment | Budget | If you're running long, cut… |
|---|---|---|
| Hook | 0:20 | Nothing — it's already minimal |
| Due diligence | 0:35 | Category comparables scroll (show, don't narrate) |
| Why it moved | 0:30 | The 7-day window mention |
| Pool Scout | 0:30 | The row-expansion click |
| Wallet + guard | 0:30 | Nothing — this is the Solana proof |
| CLI + snapshot | 0:15 | CLI half; keep the stale-label beat |
| Close | 0:15 | Nothing |

Rehearse once with a stopwatch. If the take lands at 3:01+, re-record — do not speed up audio in post (judges notice, and pitch-shifted audio reads as low-effort).

---

## Recording Checklist

### Setup (do all of this before pressing record)

- [ ] Resolution 1920×1080, 30fps minimum. Browser zoom 110–125%. Hide bookmarks bar and unrelated tabs.
- [ ] Notifications OFF (OS Focus/Do Not Disturb + Slack/Discord/Telegram closed). Phone on silent, out of frame.
- [ ] Server running locally (`npm start`) OR on the live demo URL — recording against the **live demo URL** is stronger evidence for judges; local is the fallback if the free tier is cold (see DEPLOY.md).
- [ ] `COINGECKO_API_KEY` set in the server env if you have one (higher rate limits = smoother recording). Verify one live call succeeds before recording.
- [ ] **Pre-flight data check (10 min before recording):** run each scripted query once. Confirm: (a) due-diligence token returns full data + pools, (b) "why did it move" token has a visible move and trending presence, (c) Pool Scout shows ≥5 pools with at least one flagged row, (d) gainers query returns results. Swap tokens in the script if any check fails — the script's fallbacks are JUP / BONK / WIF.
- [ ] Wallet pre-unlocked, on Solana mainnet, holding at least 2–3 recognizable SPL tokens (small balances are fine; consider a dedicated demo wallet so personal balances aren't on video). Connection approval popup rehearsed once.
- [ ] Sample swap quote pre-staged in a text file ready to paste (a Jupiter quote for a small SOL→USDC or SOL→JUP swap). Ideally prepare one *good* quote (passes) — if time allows, a second deliberately bad one (flags) is a stronger demo, but only if it fits the 0:30 budget.
- [ ] Terminal pre-opened, font ≥16pt, CLI command pre-typed but not yet run (press Enter on camera).
- [ ] Snapshot mode pre-staged: snapshot file present and toggle tested, so the stale banner appears instantly.
- [ ] Script printed or on a second screen. Water nearby. One full rehearsal take recorded and watched before the real take.

### During recording

- [ ] Move the cursor deliberately; park it on the element you're narrating. No cursor circling.
- [ ] Pause ~1s after each result renders before speaking over it — judges need to read.
- [ ] If a query is slow (>4s), keep narrating the *previous* point or say "fetching live from CoinGecko" — never sit in silence, never apologize for the API.

### Fallback: Live API Rate-Limits Mid-Recording

This is the most likely failure. Plan, in order:

1. **First choice — Snapshot Mode:** Toggle snapshot mode on camera and say the line already in the script ("falls back to a local snapshot — clearly labeled as stale"). The failure becomes a feature demo. The snapshot must be a *recent* real fetch (refresh it right before recording) so figures still look current.
2. **Second choice — Pause and resume:** Stop recording, wait 60s for the rate-limit window, resume from the segment start, stitch in editing. Only if snapshot mode is unavailable.
3. **Never:** show an error page, a spinner for >5s, or retry-click repeatedly on camera. Cut and restart the segment instead.
4. If rate limits hit during **pre-flight**, record the entire video in snapshot mode and add one spoken line in the close: "Recorded in snapshot mode; the live demo fetches fresh data." Honesty here costs nothing with judges — the citation timestamps prove the data is real.

### After recording

- [ ] Watch the full take at 1× speed. Check: every figure legible, citations readable, audio clean, no personal data (wallet balances you didn't intend to show, notifications, email addresses) visible.
- [ ] Verify total runtime ≤ 3:00. Trim dead air at segment joins before cutting content.
- [ ] Export MP4 (H.264), 1080p. Upload to YouTube (unlisted or public), Loom, or X per listing rules. Paste the final URL into SUBMISSION.md `[VIDEO_URL]`.

---

## Suggested Title & Description

### YouTube / Loom title

```
LongTail Scout — Solana AI Research Agent with CoinGecko-Cited Answers | Superteam Earn × CoinGecko
```

### Description (YouTube / Loom)

```
LongTail Scout is a Solana-focused AI research agent powered by the CoinGecko API.
Ask in plain English — due diligence, "why did it move?", new-pool scouting,
gainers, category momentum, comparisons — and every figure in the answer cites
its CoinGecko endpoint and fetch timestamp. No hallucinated prices.

Features shown:
• Explainable 0–100 token risk score (liquidity, turnover, volatility, ATH
  drawdown, pool age, buy/sell imbalance) with category comparables
• "Why did it move?" explainer: price windows vs. category median, trending
  rank, on-chain pool flow
• New Solana pool scout screening Raydium / Orca / Meteora pools by reserve,
  FDV, age and transactions into a daily brief
• Read-only Solana wallet connect with CoinGecko-priced holdings
• Swap-quote price-check guard that flags quotes deviating from CoinGecko
  market price
• CLI mirroring the web agent; clearly labeled offline snapshot fallback

Zero npm dependencies. Runs with: npm start (Node >= 22)

Live demo: [DEMO_URL]
GitHub: [GITHUB_URL]

Data: CoinGecko API (https://www.coingecko.com/en/api) — prices, market data,
trending, categories, and Solana on-chain pool data.
Built for the Superteam Earn × CoinGecko hackathon. Not financial advice.
```

### X (Twitter) post text (attach video; keep under 280 chars for the post itself)

```
LongTail Scout 🛰️ A Solana research agent where every number cites its CoinGecko endpoint + fetch time.

Risk-scored due diligence, "why did it move?", new-pool scouting, wallet pricing + a swap-quote guard.

Live: [DEMO_URL]
Code: [GITHUB_URL]

@SuperteamEarn @CoinGecko
```

> Replace `[DEMO_URL]` / `[GITHUB_URL]` before posting; verify the tagged handles against the official listing before publishing (see SUBMISSION.md `[X_HANDLES]`).

---

## Screenshots to Capture While Recording (README needs 2–4)

Grab these frames during the same session (PNG, 1920×1080 or window-sized):

1. Due-diligence memo with risk score + citation chips visible → `screenshots/01-due-diligence.png`
2. "Why did it move?" explainer with category-median comparison → `screenshots/02-why-it-moved.png`
3. Pool Scout daily brief table with a flagged pool → `screenshots/03-pool-scout.png`
4. Wallet holdings + price-check guard verdict → `screenshots/04-wallet-guard.png`
