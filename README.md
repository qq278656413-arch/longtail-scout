# LongTail Scout

**A Solana long-tail research agent that answers only with numbers it can cite.** Ask it why a token moved, whether a fresh pool is safe to touch, or whether a swap quote is honest — every figure in every answer carries the CoinGecko endpoint and fetch timestamp behind it. If live data fails, it falls back to a dated snapshot and labels it *stale* instead of inventing numbers.

Built for the Superteam × CoinGecko **Long Tail** hackathon (AI Agents track), 1–15 Dec 2026.

![Home — ask bar, market board, price-check guard](screenshots/01-home.png)

## What it does

| Capability | Example | What happens |
|---|---|---|
| **Due diligence** | `due diligence JUP` or paste a Solana address | Memo with price/mcap/volume, momentum score, and an explainable 0–100 risk score (six named components: liquidity depth, turnover, 30d volatility, ATH drawdown, pool age, buy/sell flow), category context, deepest Solana pool, 30d chart |
| **Why did it move?** | `why did BONK move?` | Separates sector moves from coin-specific ones (coin vs category 24h gap), checks trending-search attention, timeframe reversals and impulse timing |
| **New-pool scout** | `new pools` | Screens fresh + trending Solana pools (reserve, FDV/reserve ratio, age, trade count, churn patterns) into a ranked daily brief with risk flags |
| **Swap price-check guard** | `price check BONK quote $0.00002` | Compares a quoted price with CoinGecko's market price; verdict escalates from "in line" to **BLOCK** at >3% deviation |
| **Market board + alerts** | — | Top-100 board (1h/24h/7d), star-to-watchlist, in-tab alerts on ≥5% 1h moves |
| **Wallet analysis** | Connect Phantom/Solflare or paste an address | Read-only: SOL + SPL holdings via Solana RPC, priced with CoinGecko token prices, concentration and unpriced-token flags |
| **Compare / movers / categories / trending** | `compare SOL vs JUP` | Side-by-side risk + momentum, top gainers/losers, narrative momentum, trending coins + pools |
| **CLI + watch mode** | `npm run cli -- watch bonk 5` | Same agent in the terminal; watch mode polls and prints alerts |

![Due diligence — explainable risk meters, chart, sources](screenshots/02-due-diligence.png)

## Quick start

Requires **Node ≥ 22.6** (uses built-in TypeScript type-stripping). **Zero npm dependencies** — nothing to install.

```bash
git clone <this-repo>
cd longtail-scout
npm start            # web UI + API on http://localhost:8787
```

Optional: copy `.env.example` to `.env` and add a CoinGecko Analyst key for higher limits. Without a key the app uses CoinGecko's public endpoints (with caching, backoff, and a labeled snapshot fallback).

```bash
npm run cli -- ask "why did bonk move?"
npm run cli -- dd DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263   # BONK by address
npm run cli -- scout
npm run cli -- check bonk 0.0000025
npm test             # 9 unit tests (intent routing + scoring)
OFFLINE=1 npm start  # force the bundled snapshot (demo insurance)
```

## How CoinGecko API is used

CoinGecko is the product's only market-data source; the agent's reasoning is built directly on these endpoints:

- **`/coins/markets`** (1h/24h/7d changes) — market board, movers, momentum inputs, 24h-change rankings.
- **`/coins/{id}`** — categories, ATH distance, Solana contract address discovery for pool lookups.
- **`/coins/{id}/market_chart`** — 30d volatility (return stdev) and the UI price chart.
- **`/search` + `/search/trending`** — ticker/name resolution (rank-aware) and attention signals for "why did it move?".
- **`/coins/categories`** — category market-cap momentum; the coin-vs-category gap is the core of the move explainer.
- **`/simple/price` + `/simple/token_price/solana`** — swap price-check guard and wallet holdings pricing.
- **Onchain endpoints (GeckoTerminal)** — `/networks/solana/trending_pools`, `/new_pools`, `/tokens/{address}`, `/tokens/{address}/pools`, `/search/pools`: reserves, FDV, pool age, 24h buy/sell flow. These drive liquidity/flow risk components and the pool scout.

Engineering details judges may care about:

- **Provenance wrapper:** every fetch returns `{ data, source, fetchedAt, stale }`; answers print their sources. `COINGECKO_API_KEY` switches the client to `pro-api.coingecko.com` (Analyst plan) automatically.
- **Rate-limit hygiene:** 60s in-memory cache, exponential backoff on 429, stale-cache serving, then a dated `data/snapshot.json` fallback (real captured responses, refreshed by `npm run snapshot`) that is always labeled stale in the UI.
- **No fabricated results:** scores are deterministic functions of fetched figures (`src/scoring.ts`), each printed with its inputs. Unit tests cover routing and scoring invariants.

![Why did it move? — sector vs idiosyncratic decomposition](screenshots/03-why-moved.png)

## How Solana is used

- **Solana onchain data is a first-class input:** pool reserves, FDV, age and buy/sell flow from CoinGecko's Solana onchain endpoints feed the risk model and the new-pool scout; any Solana contract address can be due-diligenced directly.
- **Wallet connect (read-only):** Phantom/Solflare via `window.solana`, or paste any public address. Holdings are read with Solana JSON-RPC (`getBalance`, `getTokenAccountsByOwner` for both Token and Token-2022 programs) and priced via CoinGecko. The app never requests signatures or moves funds.
- **Pre-trade guard:** the price-check compares a swap quote against CoinGecko's Solana token price and blocks (in advice) deviations >3% — the "price check for agent trades" pattern, usable by humans or other agents.
- **Actions-ready:** `/actions.json` + `/api/actions/price-check` expose the guard as a Solana Action (read-only analysis endpoint) so it can be embedded as a Blink.
- **Payout wallet:** the team's Solana wallet is used only to receive any prize; the product itself is non-custodial and key-free.

![Pool scout — ranked fresh Solana pools with risk flags](screenshots/04-pool-scout.png)

## Architecture

```
public/            Web UI (vanilla JS, canvas chart, no CDN deps)
src/server.ts      Zero-dependency HTTP server: UI + JSON API + /health + Actions
src/agent.ts       Intent router + grounded analyses (DD, why-moved, scout, …)
src/scoring.ts     Explainable risk/momentum/pool scoring (pure functions)
src/coingecko.ts   CoinGecko client: cache, backoff, provenance, snapshot fallback
src/solana.ts      Solana RPC wallet reads + CoinGecko pricing
src/cli.ts         CLI mirror + watch mode
data/snapshot.json Real captured CoinGecko responses (labeled fallback)
tests/             node:test unit tests
```

Data flow: question → intent router → parallel CoinGecko fetches (cached) → scoring functions → memo whose every sentence is built from fetched figures → UI renders verdict, risk meters, chart and source citations.

## Demo

- Live demo: _[added at submission]_
- Demo video: https://youtu.be/AogX6LI3fPo
- Video (≤3 min): _[added at submission]_ — script in `DEMO_SCRIPT.md`
- Deployment notes: `DEPLOY.md` (Render free tier, `render.yaml` included)

## Attribution & safety

Data by [CoinGecko](https://www.coingecko.com/en/api); onchain pool data via CoinGecko (GeckoTerminal). CoinGecko attribution is shown in the UI footer and on every answer's source line. No API keys are committed (`.env` is gitignored; see `.env.example`). LongTail Scout is a research tool, **not financial advice**; it never signs transactions.

## License

MIT
