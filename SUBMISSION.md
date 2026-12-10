# LongTail Scout — Superteam Earn Submission Answers

Copy-paste ready for the Superteam Earn listing form. Replace the bracketed placeholders before submitting.

**Links (fill in before submitting):**
- GitHub repo: https://github.com/qq278656413-arch/longtail-scout
- Demo video (≤3 min): https://youtu.be/AogX6LI3fPo
- Live demo: https://longtail-scout.qq278656413.workers.dev
- X / social handles: (none provided)

---

## 1. Project name and one-line pitch

**LongTail Scout — a Solana AI research agent powered by CoinGecko where every number cites its endpoint and fetch time: risk-scored due diligence, "why did it move?" explanations, new-pool scouting, and a swap-quote price-check guard, with zero hallucinated prices.**

---

## 2. What role does CoinGecko API play in your project?

CoinGecko is LongTail Scout's single source of truth — the agent has no other market data feed, and it is architecturally incapable of inventing a price. Every figure the agent outputs is fetched live from the CoinGecko API, cached with its provenance, and rendered with a citation chip showing the exact endpoint and fetch timestamp (e.g. `GET /coins/jupiter-exchange-solana · fetched 14:02:11 UTC`), so any judge can replay the call and verify the number.

Concretely, the API powers every feature:

- **Token due-diligence memos** combine `/coins/markets` and `/coins/{id}` (price, market cap, FDV, 24h volume, ATH and drawdown, category) with `/coins/{id}/market_chart` (volatility and price windows) to compute an explainable 0–100 risk score from liquidity, turnover, volatility, ATH drawdown, pool age, and buy/sell imbalance — with category comparables drawn from the same endpoints, so the token is benchmarked against real peers, not vibes.
- **"Why did it move?"** cross-references `/coins/{id}/market_chart` price windows (1h/24h/7d) against the category median from `/coins/categories`, the token's rank in `/search/trending`, and on-chain pool volume and buy/sell flow — separating market beta from token-specific moves.
- **New-pool scouting and pool analytics** use CoinGecko's on-chain endpoints (`/onchain/networks/solana/new_pools`, `/onchain/networks/solana/trending_pools`, `/onchain/networks/solana/pools/{address}`, `/onchain/networks/solana/tokens/{address}/pools`) for reserve, FDV, pool age, and transaction counts across Raydium, Orca, and Meteora.
- **Gainers, category momentum, and comparisons** are routed to `/coins/markets` (with `price_change_percentage` windows), `/coins/categories`, and `/search/trending`, so every ranking is computed from fetched data at answer time.
- **Wallet pricing and the swap guard** use `/simple/token_price/solana` (batched by mint address) to value holdings and to benchmark any swap quote against the CoinGecko market price.

Two design commitments make the integration trustworthy rather than decorative. First, **traceability**: the natural-language router classifies each query (due diligence, why-did-it-move, pool scouting, gainers, category momentum, compare) and binds it to a fixed, auditable set of endpoints — the LLM-style phrasing never touches the numbers themselves. Second, **honest degradation**: if the API rate-limits, the app falls back to a local snapshot that is visibly labeled stale with its original fetch time, rather than silently presenting old data as live. All CoinGecko calls are made server-side (the optional `COINGECKO_API_KEY` is never exposed to the browser), and the app runs with zero npm dependencies via `npm start` on Node ≥ 22. CoinGecko attribution is displayed in the UI footer and README.

---

## 3. How does your project use Solana?

LongTail Scout is Solana-native, not a multi-chain dashboard with a Solana tab. Solana is where its data lives, where its users' assets sit, and where its safety checks act:

- **Solana on-chain pools as a first-class data source.** The Pool Scout screens brand-new Solana liquidity pools across Raydium, Orca, and Meteora — via CoinGecko's Solana on-chain endpoints (`/onchain/networks/solana/new_pools`, `.../trending_pools`, `.../pools/{address}`) — by reserve depth, FDV, pool age, and 24h transaction count, flagging honeypot-shaped launches (thin reserve against huge FDV, minutes-old pools, single-wallet transaction patterns) with the flag reason shown. Pool-level volume and buy/sell imbalance also feed both the due-diligence risk score and the "why did it move?" explainer, so on-chain flow — not just CEX-style price — drives the analysis.
- **SPL token identity throughout.** Tokens are resolved and priced by their Solana mint addresses (`/simple/token_price/solana` with contract addresses), and due-diligence memos are keyed to the token's Solana pools, so the long-tail SPL tokens that exist only on Solana DEXes — the ones with no CEX listing and no other research coverage — are exactly what the agent is built to analyze.
- **Read-only Solana wallet connect.** Users connect Phantom or Solflare (read-only: no signing requests, no custody, no transaction construction) and see their SPL holdings priced live via CoinGecko token prices, each with its endpoint-and-timestamp citation — turning the research agent into a portfolio-aware tool without ever asking for keys or signatures.
- **Swap-quote price-check guard.** Before signing a swap, a user can paste any quote (e.g. from Jupiter) and LongTail Scout benchmarks it against the CoinGecko market price for that mint pair, flagging deviations beyond tolerance — catching bad routing, thin-pool slippage, or manipulated quotes *before* the transaction is signed. It is a pre-trade safety layer for Solana's long tail, where quote quality varies wildly.
- **Solana-first query surface.** The Ask box, CLI, and daily pool brief are all scoped to the Solana ecosystem (Solana gainers, Solana category momentum, Solana new pools), reflecting where long-tail research is most underserved: thousands of SPL tokens launching into DEX pools daily, with no analyst coverage and abundant rug risk.

In short: CoinGecko provides the verified market and on-chain data; Solana provides the assets, the pools, the wallets, and the risk surface the agent exists to make navigable.
