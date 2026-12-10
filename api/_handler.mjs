// src/coingecko.ts
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
var root = join(dirname(fileURLToPath(import.meta.url)), "..");
try {
  const envPath = join(root, ".env");
  if (existsSync(envPath)) process.loadEnvFile(envPath);
} catch {
}
var API_KEY = process.env.COINGECKO_API_KEY ?? "";
var DEMO_KEY = process.env.COINGECKO_DEMO_KEY ?? "";
var OFFLINE = process.env.OFFLINE === "1";
var CG_BASE = API_KEY ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";
var GT_BASE = "https://api.geckoterminal.com/api/v2";
var cache = /* @__PURE__ */ new Map();
var TTL_MS = 6e4;
var snapshot = null;
function loadSnapshot() {
  if (!snapshot) {
    const p = join(root, "data", "snapshot.json");
    snapshot = existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : {};
  }
  return snapshot;
}
function headers() {
  const h = { accept: "application/json" };
  if (API_KEY) h["x-cg-pro-api-key"] = API_KEY;
  else if (DEMO_KEY) h["x-cg-demo-api-key"] = DEMO_KEY;
  return h;
}
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function fetchJson(url, label, snapshotKey) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  if (OFFLINE) return fromSnapshot(label, snapshotKey);
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: headers(), signal: AbortSignal.timeout(15e3) });
      if (res.status === 429) {
        await sleep(1200 * (attempt + 1));
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const value = {
        data: await res.json(),
        source: label,
        fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
        stale: false
      };
      cache.set(url, { at: Date.now(), value });
      return value;
    } catch (e) {
      lastErr = e;
      await sleep(600 * (attempt + 1));
    }
  }
  if (hit) return { ...hit.value, stale: true };
  const snap = fromSnapshot(label, snapshotKey);
  if (snap.data != null) return snap;
  throw new Error(`CoinGecko request failed (${label}): ${lastErr?.message ?? "rate limited"}`);
}
function fromSnapshot(label, snapshotKey) {
  const s = loadSnapshot();
  return {
    data: snapshotKey ? s[snapshotKey] ?? null : null,
    source: `${label} (offline snapshot)`,
    fetchedAt: String(s.captured_at ?? (/* @__PURE__ */ new Date()).toISOString()),
    stale: true
  };
}
var cg = {
  trending: () => fetchJson(`${CG_BASE}/search/trending`, "CoinGecko /search/trending", "trending"),
  markets: (perPage = 100) => fetchJson(
    `${CG_BASE}/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=${perPage}&page=1&price_change_percentage=1h,24h,7d`,
    "CoinGecko /coins/markets",
    "markets"
  ),
  categories: () => fetchJson(`${CG_BASE}/coins/categories`, "CoinGecko /coins/categories", "categories"),
  search: (q) => fetchJson(`${CG_BASE}/search?query=${encodeURIComponent(q)}`, `CoinGecko /search?query=${q}`),
  coin: (id) => fetchJson(
    `${CG_BASE}/coins/${encodeURIComponent(id)}?localization=false&tickers=false&community_data=false&developer_data=false`,
    `CoinGecko /coins/${id}`
  ),
  marketChart: (id, days = 30) => fetchJson(
    `${CG_BASE}/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${days}`,
    `CoinGecko /coins/${id}/market_chart`
  ),
  simplePrice: (ids) => fetchJson(
    `${CG_BASE}/simple/price?ids=${ids.join(",")}&vs_currencies=usd&include_24hr_change=true&include_market_cap=true`,
    "CoinGecko /simple/price"
  ),
  solanaTokenPrices: (addresses) => fetchJson(
    `${CG_BASE}/simple/token_price/solana?contract_addresses=${addresses.join(",")}&vs_currencies=usd&include_24hr_change=true&include_market_cap=true`,
    "CoinGecko /simple/token_price/solana"
  ),
  // Onchain (Solana) via CoinGecko's GeckoTerminal API
  solTrendingPools: () => fetchJson(`${GT_BASE}/networks/solana/trending_pools?page=1`, "CoinGecko onchain /networks/solana/trending_pools", "solPools"),
  solNewPools: () => fetchJson(`${GT_BASE}/networks/solana/new_pools?page=1`, "CoinGecko onchain /networks/solana/new_pools", "solNewPools"),
  solTokenPools: (address) => fetchJson(`${GT_BASE}/networks/solana/tokens/${address}/pools?page=1`, `CoinGecko onchain /tokens/${address.slice(0, 8)}\u2026/pools`),
  solTokenInfo: (address) => fetchJson(`${GT_BASE}/networks/solana/tokens/${address}`, `CoinGecko onchain /tokens/${address.slice(0, 8)}\u2026`),
  searchPools: (q) => fetchJson(`${GT_BASE}/search/pools?query=${encodeURIComponent(q)}&network=solana`, `CoinGecko onchain /search/pools?query=${q}`)
};

// src/scoring.ts
var clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
var logScale = (v, lo, hi) => clamp((Math.log10(Math.max(v, 1)) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo)) * 100);
function liquidityRisk(reserveUsd) {
  if (reserveUsd == null) return { name: "Liquidity depth", score: 70, weight: 0.25, detail: "No pool reserve data \u2014 treated as thin." };
  const s = 100 - logScale(reserveUsd, 1e3, 1e7);
  return { name: "Liquidity depth", score: clamp(s), weight: 0.25, detail: `Top pool reserve $${fmt(reserveUsd)} (log scale $1k\u2013$10M).` };
}
function turnoverRisk(volume24h, mcap) {
  if (!volume24h || !mcap) return { name: "Turnover (vol/mcap)", score: 60, weight: 0.15, detail: "Missing volume or market cap." };
  const t = volume24h / mcap;
  const s = t < 0.02 ? 85 : t < 0.05 ? 60 : t <= 0.5 ? 25 : t <= 1.5 ? 55 : 80;
  return { name: "Turnover (vol/mcap)", score: s, weight: 0.15, detail: `24h volume is ${(t * 100).toFixed(1)}% of market cap.` };
}
function volatilityRisk(prices) {
  if (prices.length < 10) return { name: "Volatility (30d)", score: 60, weight: 0.2, detail: "Not enough price history." };
  const rets = [];
  for (let i = 1; i < prices.length; i++) if (prices[i - 1] > 0) rets.push(Math.log(prices[i] / prices[i - 1]));
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length);
  const dailySd = sd * Math.sqrt(Math.max(1, prices.length / 30));
  const s = clamp(dailySd * 400);
  return { name: "Volatility (30d)", score: s, weight: 0.2, detail: `Daily return stdev \u2248 ${(dailySd * 100).toFixed(1)}% over 30d.` };
}
function athDrawdownRisk(changeFromAthPct) {
  if (changeFromAthPct == null) return { name: "Drawdown from ATH", score: 55, weight: 0.15, detail: "ATH data unavailable." };
  const s = clamp(Math.abs(Math.min(changeFromAthPct, 0)) * 1.1);
  return { name: "Drawdown from ATH", score: s, weight: 0.15, detail: `${changeFromAthPct.toFixed(1)}% from all-time high.` };
}
function poolAgeRisk(ageDays) {
  if (ageDays == null) return { name: "Pool age", score: 65, weight: 0.1, detail: "Pool creation time unavailable." };
  const s = ageDays < 1 ? 95 : ageDays < 7 ? 75 : ageDays < 30 ? 50 : ageDays < 180 ? 30 : 15;
  return { name: "Pool age", score: s, weight: 0.1, detail: `Oldest tracked pool is ${ageDays.toFixed(1)} days old.` };
}
function flowRisk(buys, sells) {
  if (buys == null || sells == null || buys + sells === 0)
    return { name: "Buy/sell flow (24h)", score: 55, weight: 0.15, detail: "No 24h transaction flow data." };
  const buyShare = buys / (buys + sells);
  const s = clamp(Math.abs(buyShare - 0.5) * 160 + (buys + sells < 50 ? 25 : 0));
  return {
    name: "Buy/sell flow (24h)",
    score: s,
    weight: 0.15,
    detail: `${buys} buys vs ${sells} sells (${(buyShare * 100).toFixed(0)}% buys).`
  };
}
function combineRisk(components) {
  const w = components.reduce((a, c) => a + c.weight, 0);
  const score = Math.round(components.reduce((a, c) => a + c.score * c.weight, 0) / w);
  const label = score < 30 ? "Lower risk" : score < 50 ? "Moderate risk" : score < 70 ? "Elevated risk" : "High risk";
  return { score, label };
}
function momentumScore(change1h, change24h, change7d) {
  const raw = 0.2 * clamp(change1h * 4, -40, 40) + 0.45 * clamp(change24h * 2, -50, 50) + 0.35 * clamp(change7d, -60, 60);
  return Math.round(clamp(50 + raw / 2));
}
function poolScoutScore(p) {
  const flags = [];
  let s = 50;
  s += logScale(p.reserveUsd, 1e3, 1e6) * 0.25 - 12.5;
  if (p.reserveUsd < 5e3) flags.push("thin liquidity (<$5k reserve)");
  if (p.fdvUsd && p.reserveUsd > 0) {
    const ratio = p.fdvUsd / p.reserveUsd;
    if (ratio > 50) {
      s -= 18;
      flags.push(`FDV/reserve ${ratio.toFixed(0)}\xD7 \u2014 exit liquidity is a sliver of valuation`);
    } else if (ratio > 20) {
      s -= 8;
      flags.push(`FDV/reserve ${ratio.toFixed(0)}\xD7`);
    }
  }
  if (p.ageHours < 2) {
    s -= 12;
    flags.push("pool <2h old");
  } else if (p.ageHours > 72) s += 6;
  if (p.txns24h < 20) {
    s -= 10;
    flags.push("very few trades in 24h");
  } else if (p.txns24h > 300) s += 8;
  if (p.reserveUsd > 0 && p.volume24h / p.reserveUsd > 3) {
    s -= 8;
    flags.push("volume >3\xD7 reserve \u2014 churn/wash pattern");
  }
  return { score: Math.round(clamp(s)), flags };
}
function fmt(n) {
  if (!isFinite(n)) return "\u2014";
  if (Math.abs(n) >= 1e9) return (n / 1e9).toFixed(2) + "B";
  if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(2) + "M";
  if (Math.abs(n) >= 1e3) return (n / 1e3).toFixed(1) + "k";
  return n.toFixed(Math.abs(n) < 1 ? 4 : 2);
}
function fmtPrice(n) {
  if (!isFinite(n)) return "\u2014";
  if (n >= 100) return "$" + n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (n >= 1) return "$" + n.toFixed(3);
  if (n >= 0.01) return "$" + n.toFixed(4);
  return "$" + n.toPrecision(3);
}
function pct(n) {
  if (n == null || !isFinite(n)) return "\u2014";
  return (n >= 0 ? "+" : "") + n.toFixed(1) + "%";
}

// src/agent.ts
var srcOf = (...ss) => ss.map((s) => ({ label: s.source, fetchedAt: s.fetchedAt, stale: s.stale }));
var num = (v) => typeof v === "number" && isFinite(v) ? v : v != null && v !== "" && isFinite(Number(v)) ? Number(v) : null;
var SOL_ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
function parseIntent(qRaw) {
  const q = qRaw.trim();
  const lower = q.toLowerCase();
  const addr = q.split(/\s+/).find((w) => SOL_ADDR.test(w));
  const quote = q.match(/quote[d]?\s*(?:at|of)?\s*\$?([0-9]*\.?[0-9]+)/i) ?? q.match(/\$([0-9]*\.?[0-9]+)\s*(?:quote|offer)/i);
  if ((lower.includes("price check") || lower.includes("swap") || lower.includes("quote")) && quote)
    return { kind: "price-check", target: addr ?? extractTarget(q), quoteUsd: Number(quote[1]) };
  if (/why.*(move|pump|dump|up|down|drop|rally|crash)|what happened|explain.*move/.test(lower))
    return { kind: "why-moved", target: addr ?? extractTarget(q) };
  const cmp = lower.match(/compare\s+(.+?)\s+(?:vs|versus|and|with)\s+(.+)/) ?? lower.match(/(.+?)\s+vs\.?\s+(.+)/);
  if (cmp) return { kind: "compare", a: clean(cmp[1]), b: clean(cmp[2]) };
  if (/new pool|pool scout|fresh pool|launch|sniff/.test(lower)) return { kind: "pool-scout" };
  if (/gainer|loser|movers|top.*(up|down)/.test(lower)) return { kind: "gainers" };
  if (/trending|hot|popular/.test(lower)) return { kind: "trending" };
  if (/categor|sector|narrative/.test(lower)) return { kind: "categories" };
  if (/due diligence|research|analy|safe|risk|check|look at|tell me about|what is/.test(lower) || addr)
    return { kind: "due-diligence", target: addr ?? extractTarget(q) };
  const t = extractTarget(q);
  return t ? { kind: "due-diligence", target: t } : { kind: "overview" };
}
var STOP = /* @__PURE__ */ new Set(["the", "a", "an", "is", "it", "me", "about", "why", "did", "do", "does", "what", "how", "token", "coin", "please", "check", "research", "analyze", "analyse", "look", "at", "on", "of", "for", "move", "moved", "moving", "price", "safe", "risk", "due", "diligence", "tell", "give", "show", "explain", "today", "now", "up", "down", "pump", "dump", "rally", "crash", "drop"]);
function clean(s) {
  return s.replace(/[^a-z0-9 $.-]/gi, "").trim();
}
function extractTarget(q) {
  const words = q.replace(/[^a-zA-Z0-9 $.-]/g, " ").split(/\s+/).filter((w) => w && !STOP.has(w.toLowerCase()));
  return words.join(" ").trim();
}
async function resolveCoin(target) {
  if (!target) return null;
  const s = await cg.search(target);
  const coins = s.data?.coins ?? [];
  if (!coins.length) return null;
  const t = target.toLowerCase();
  const byRank = [...coins].sort((a, b) => (a.market_cap_rank ?? 99999) - (b.market_cap_rank ?? 99999));
  return coins.find((c) => c.name?.toLowerCase() === t) ?? coins.find((c) => c.id === t) ?? coins.find((c) => c.symbol?.toLowerCase() === t) ?? byRank[0];
}
function marketRow(markets, id) {
  const rows = markets.data;
  return Array.isArray(rows) ? rows.find((r) => r.id === id) ?? null : null;
}
function poolAttrs(p) {
  return p.attributes ?? {};
}
function topPool(poolsData) {
  const arr = poolsData?.data ?? [];
  if (!arr.length) return null;
  return [...arr].sort((a, b) => (num(poolAttrs(b).reserve_in_usd) ?? 0) - (num(poolAttrs(a).reserve_in_usd) ?? 0))[0];
}
function poolFacts(p) {
  const a = poolAttrs(p);
  const tx = a.transactions?.h24 ?? {};
  const created = a.pool_created_at ? Date.parse(String(a.pool_created_at)) : NaN;
  return {
    reserve: num(a.reserve_in_usd),
    ageDays: isFinite(created) ? (Date.now() - created) / 864e5 : null,
    buys: num(tx.buys),
    sells: num(tx.sells),
    volume24h: num(a.volume_usd?.h24),
    fdv: num(a.fdv_usd),
    name: String(a.name ?? "pool")
  };
}
async function dueDiligence(target) {
  if (SOL_ADDR.test(target)) return solanaTokenDD(target);
  const ref = await resolveCoin(target);
  if (!ref) return notFound(target);
  const [markets, coin, chart] = await Promise.all([cg.markets(250), cg.coin(ref.id), cg.marketChart(ref.id, 30)]);
  const row = marketRow(markets, ref.id);
  const c = coin.data;
  const md = c.market_data ?? {};
  const price = num(row?.current_price) ?? num(md.current_price?.usd);
  const mcap = num(row?.market_cap) ?? num(md.market_cap?.usd);
  const vol = num(row?.total_volume) ?? num(md.total_volume?.usd);
  const athChg = num(row?.ath_change_percentage) ?? num(md.ath_change_percentage?.usd);
  const prices = (chart.data?.prices ?? []).map((p) => p[1]);
  const platforms = c.platforms ?? {};
  let pool = null;
  const poolSources = [];
  if (platforms.solana) {
    try {
      const pools = await cg.solTokenPools(platforms.solana);
      poolSources.push(pools);
      const tp = topPool(pools.data);
      if (tp) pool = poolFacts(tp);
    } catch {
    }
  }
  const components = [
    liquidityRisk(pool?.reserve ?? (vol ? vol * 0.5 : null)),
    turnoverRisk(vol, mcap),
    volatilityRisk(prices),
    athDrawdownRisk(athChg),
    poolAgeRisk(pool?.ageDays ?? null),
    flowRisk(pool?.buys ?? null, pool?.sells ?? null)
  ];
  const risk = combineRisk(components);
  const cats = c.categories ?? [];
  const chg = (field) => num(row?.[field]) ?? num(md[field]?.usd);
  const momentum = momentumScore(chg("price_change_percentage_1h_in_currency") ?? 0, chg("price_change_percentage_24h_in_currency") ?? 0, chg("price_change_percentage_7d_in_currency") ?? 0);
  const facts = [
    `${ref.name} (${ref.symbol.toUpperCase()}) trades at ${price != null ? fmtPrice(price) : "\u2014"}; market cap $${mcap != null ? fmt(mcap) : "\u2014"}, 24h volume $${vol != null ? fmt(vol) : "\u2014"}.`,
    `Momentum score ${momentum}/100 (1h ${pct(chg("price_change_percentage_1h_in_currency"))}, 24h ${pct(chg("price_change_percentage_24h_in_currency"))}, 7d ${pct(chg("price_change_percentage_7d_in_currency"))}).`,
    `Risk score ${risk.score}/100 \u2014 ${risk.label}. Components: ${components.map((x) => `${x.name} ${Math.round(x.score)} (${x.detail})`).join("; ")}.`,
    cats.length ? `Categories: ${cats.slice(0, 4).join(", ")}.` : "No category tags on CoinGecko.",
    pool ? `Deepest Solana pool: ${pool.name}, reserve $${pool.reserve != null ? fmt(pool.reserve) : "\u2014"}, pool age ${pool.ageDays != null ? pool.ageDays.toFixed(1) : "\u2014"} days, 24h flow ${pool.buys ?? "\u2014"} buys / ${pool.sells ?? "\u2014"} sells.` : platforms.solana ? "Has a Solana contract address but no tracked Solana pool reserve was returned." : "No Solana contract address listed \u2014 Solana pool checks skipped.",
    athChg != null ? `Currently ${athChg.toFixed(1)}% from its all-time high.` : "ATH distance unavailable."
  ];
  return {
    kind: "due-diligence",
    title: `Due diligence \u2014 ${ref.name}`,
    verdict: `${risk.label} (${risk.score}/100), momentum ${momentum}/100. ${risk.score >= 70 ? "Treat as speculative; size accordingly and verify liquidity before any trade." : risk.score >= 50 ? "Tradeable only with a plan: check pool depth and slippage first." : "Liquidity and flow look comparatively healthy for the long tail."}`,
    facts,
    sources: srcOf(markets, coin, chart, ...poolSources),
    data: { coin: ref, price, mcap, vol, risk, components, momentum, categories: cats, pool, chart: prices.slice(-60) }
  };
}
async function solanaTokenDD(address) {
  const [info, pools, prices] = await Promise.all([cg.solTokenInfo(address), cg.solTokenPools(address), cg.solanaTokenPrices([address])]);
  const t = info.data?.data ?? {};
  const ta = t.attributes ?? {};
  const tp = topPool(pools.data);
  const pool = tp ? poolFacts(tp) : null;
  const priceRow = prices.data?.[address.toLowerCase()] ?? prices.data?.[address];
  const price = num(priceRow?.usd);
  const components = [
    liquidityRisk(pool?.reserve ?? null),
    turnoverRisk(pool?.volume24h ?? null, pool?.fdv ?? null),
    poolAgeRisk(pool?.ageDays ?? null),
    flowRisk(pool?.buys ?? null, pool?.sells ?? null)
  ];
  const risk = combineRisk(components);
  const name = String(ta.name ?? "Solana token");
  const symbol = String(ta.symbol ?? "");
  return {
    kind: "due-diligence",
    title: `Due diligence \u2014 ${name} ${symbol ? `(${symbol})` : ""}`,
    verdict: `${risk.label} (${risk.score}/100) from onchain pool data. ${pool && (pool.reserve ?? 0) < 1e4 ? "Liquidity is thin \u2014 expect heavy slippage and exit risk." : "Check the flags below before sizing."}`,
    facts: [
      `Contract ${address.slice(0, 6)}\u2026${address.slice(-4)} on Solana; CoinGecko price ${price != null ? fmtPrice(price) : "not listed"}, 24h change ${pct(num(priceRow?.usd_24h_change))}.`,
      pool ? `Deepest pool ${pool.name}: reserve $${pool.reserve != null ? fmt(pool.reserve) : "\u2014"}, FDV $${pool.fdv != null ? fmt(pool.fdv) : "\u2014"}, age ${pool.ageDays != null ? pool.ageDays.toFixed(1) : "\u2014"} days, 24h volume $${pool.volume24h != null ? fmt(pool.volume24h) : "\u2014"}, flow ${pool.buys ?? "\u2014"} buys / ${pool.sells ?? "\u2014"} sells.` : "No Solana pools returned for this address.",
      `Risk components: ${components.map((x) => `${x.name} ${Math.round(x.score)} (${x.detail})`).join("; ")}.`
    ],
    sources: srcOf(info, pools, prices),
    data: { address, name, symbol, price, pool, risk, components }
  };
}
async function whyMoved(target) {
  const ref = await resolveCoin(target);
  if (!ref) return notFound(target);
  const [markets, trending, categories, coin] = await Promise.all([cg.markets(250), cg.trending(), cg.categories(), cg.coin(ref.id)]);
  const row = marketRow(markets, ref.id);
  const c24 = num(row?.price_change_percentage_24h_in_currency);
  const c1 = num(row?.price_change_percentage_1h_in_currency);
  const c7 = num(row?.price_change_percentage_7d_in_currency);
  const trendCoins = (trending.data?.coins ?? []).map((x) => x.item);
  const trendIdx = trendCoins.findIndex((x) => x.id === ref.id);
  const cats = coin.data.categories ?? [];
  const catRows = categories.data ?? [];
  const catMove = cats.map((name) => catRows.find((r) => String(r.name).toLowerCase() === name.toLowerCase())).find(Boolean);
  const catChg = catMove ? num(catMove.market_cap_change_24h) : null;
  const allRows = markets.data ?? [];
  const sorted = [...allRows].sort((a, b) => (num(b.price_change_percentage_24h_in_currency) ?? -999) - (num(a.price_change_percentage_24h_in_currency) ?? -999));
  const rank24 = sorted.findIndex((r) => r.id === ref.id) + 1;
  const drivers = [];
  if (c24 != null && catChg != null) {
    const idiosyncratic = c24 - catChg;
    drivers.push(
      Math.abs(idiosyncratic) < 2 ? `The move tracks its category (${cats[0] ?? "category"} market cap ${pct(catChg)} in 24h) \u2014 this looks like a sector move, not coin-specific news.` : `The coin moved ${pct(c24)} vs its category's ${pct(catChg)} \u2014 a ${pct(idiosyncratic)} idiosyncratic gap, so something coin-specific (listing, unlock, whale flow, narrative) is likely in play.`
    );
  }
  if (trendIdx >= 0) drivers.push(`It is #${trendIdx + 1} on CoinGecko trending searches right now \u2014 attention is arriving, which often amplifies moves in both directions.`);
  if (c1 != null && c24 != null && Math.sign(c1) !== Math.sign(c24)) drivers.push(`Short-term flow is reversing: 1h ${pct(c1)} against 24h ${pct(c24)}.`);
  if (c7 != null && c24 != null && Math.abs(c24) > Math.abs(c7)) drivers.push(`Most of the 7d move (${pct(c7)}) happened in the last 24h \u2014 a fresh impulse, not a slow trend.`);
  if (!drivers.length) drivers.push("No dominant driver stands out in category, trending, or timeframe data \u2014 the move is within normal long-tail noise for its liquidity.");
  return {
    kind: "why-moved",
    title: `Why did ${ref.name} move?`,
    verdict: `${ref.symbol.toUpperCase()} is ${pct(c24)} in 24h (rank #${rank24 || "\u2014"} of tracked coins by 24h change). ${drivers[0]}`,
    facts: [
      `Price ${fmtPrice(num(row?.current_price) ?? NaN)}; 1h ${pct(c1)}, 24h ${pct(c24)}, 7d ${pct(c7)}; 24h volume $${fmt(num(row?.total_volume) ?? NaN)}.`,
      ...drivers,
      `Category context: ${cats.slice(0, 3).join(", ") || "untagged"}${catChg != null ? `; category market cap ${pct(catChg)} (24h)` : ""}.`
    ],
    sources: srcOf(markets, trending, categories, coin),
    data: { coin: ref, c1, c24, c7, trendIdx, rank24 }
  };
}
async function poolScout() {
  const [fresh, trending] = await Promise.all([cg.solNewPools(), cg.solTrendingPools()]);
  const rows = [...fresh.data?.data ?? [], ...trending.data?.data ?? []];
  const seen = /* @__PURE__ */ new Set();
  const scored = rows.filter((p) => {
    const id = String(p.id);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  }).map((p) => {
    const f = poolFacts(p);
    const a = poolAttrs(p);
    const tx = a.transactions?.h24 ?? {};
    const s = poolScoutScore({
      reserveUsd: f.reserve ?? 0,
      fdvUsd: f.fdv,
      ageHours: (f.ageDays ?? 0) * 24,
      txns24h: (num(tx.buys) ?? 0) + (num(tx.sells) ?? 0),
      volume24h: f.volume24h ?? 0
    });
    return { name: f.name, ...f, score: s.score, flags: s.flags, price: num(a.base_token_price_usd) };
  }).sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 8);
  return {
    kind: "pool-scout",
    title: "Solana new-pool scout brief",
    verdict: `Screened ${scored.length} fresh/trending Solana pools. ${top[0] ? `Best risk-adjusted: ${top[0].name} (score ${top[0].score}/100).` : "No pools returned."} ${scored.filter((x) => x.flags.length).length} pools carry risk flags.`,
    facts: top.map((p) => `${p.name} \u2014 score ${p.score}/100, reserve $${fmt(p.reserve ?? NaN)}, FDV $${fmt(p.fdv ?? NaN)}, age ${p.ageDays != null ? p.ageDays.toFixed(1) : "\u2014"}d, 24h vol $${fmt(p.volume24h ?? NaN)}${p.flags.length ? `; flags: ${p.flags.join(", ")}` : "; no flags"}.`),
    sources: srcOf(fresh, trending),
    data: { pools: scored.slice(0, 25) }
  };
}
async function gainers() {
  const markets = await cg.markets(250);
  const rows = (markets.data ?? []).filter((r) => num(r.price_change_percentage_24h_in_currency) != null);
  const up = [...rows].sort((a, b) => (num(b.price_change_percentage_24h_in_currency) ?? 0) - (num(a.price_change_percentage_24h_in_currency) ?? 0)).slice(0, 5);
  const down = [...rows].sort((a, b) => (num(a.price_change_percentage_24h_in_currency) ?? 0) - (num(b.price_change_percentage_24h_in_currency) ?? 0)).slice(0, 5);
  const line = (r) => `${r.name} (${String(r.symbol).toUpperCase()}) ${pct(num(r.price_change_percentage_24h_in_currency))} \u2014 mcap $${fmt(num(r.market_cap) ?? NaN)}, vol $${fmt(num(r.total_volume) ?? NaN)}`;
  return {
    kind: "gainers",
    title: "Top movers (24h)",
    verdict: `Biggest gainer: ${up[0]?.name} ${pct(num(up[0]?.price_change_percentage_24h_in_currency))}. Biggest loser: ${down[0]?.name} ${pct(num(down[0]?.price_change_percentage_24h_in_currency))}. Ask "why did X move" for a grounded breakdown of any of them.`,
    facts: ["Gainers:", ...up.map(line), "Losers:", ...down.map(line)],
    sources: srcOf(markets),
    data: { up, down }
  };
}
async function trendingNow() {
  const [trending, pools] = await Promise.all([cg.trending(), cg.solTrendingPools()]);
  const coins = (trending.data?.coins ?? []).slice(0, 10);
  const poolRows = (pools.data?.data ?? []).slice(0, 5).map((p) => poolFacts(p));
  return {
    kind: "trending",
    title: "Trending now",
    verdict: `${coins[0]?.item?.name ?? "\u2014"} leads CoinGecko search trending; on Solana, ${poolRows[0]?.name ?? "\u2014"} is the top trending pool by activity.`,
    facts: [
      ...coins.map((c, i) => `#${i + 1} ${c.item.name} (${String(c.item.symbol).toUpperCase()}) \u2014 market cap rank ${c.item.market_cap_rank ?? "\u2014"}.`),
      ...poolRows.map((p) => `Solana pool ${p.name}: reserve $${fmt(p.reserve ?? NaN)}, 24h vol $${fmt(p.volume24h ?? NaN)}, flow ${p.buys ?? "\u2014"}/${p.sells ?? "\u2014"} buys/sells.`)
    ],
    sources: srcOf(trending, pools),
    data: { coins: coins.map((c) => c.item), pools: poolRows }
  };
}
async function categoryMomentum() {
  const categories = await cg.categories();
  const rows = (categories.data ?? []).filter((r) => num(r.market_cap_change_24h) != null);
  const up = [...rows].sort((a, b) => (num(b.market_cap_change_24h) ?? 0) - (num(a.market_cap_change_24h) ?? 0)).slice(0, 6);
  const down = [...rows].sort((a, b) => (num(a.market_cap_change_24h) ?? 0) - (num(b.market_cap_change_24h) ?? 0)).slice(0, 3);
  const line = (r) => `${r.name}: ${pct(num(r.market_cap_change_24h))} (mcap $${fmt(num(r.market_cap) ?? NaN)}, vol $${fmt(num(r.volume_24h) ?? NaN)})`;
  return {
    kind: "categories",
    title: "Category momentum (24h)",
    verdict: `Strongest narrative: ${up[0]?.name} ${pct(num(up[0]?.market_cap_change_24h))}. Weakest: ${down[0]?.name} ${pct(num(down[0]?.market_cap_change_24h))}.`,
    facts: ["Leading:", ...up.map(line), "Lagging:", ...down.map(line)],
    sources: srcOf(categories),
    data: { up, down }
  };
}
async function compare(a, b) {
  const [da, db] = await Promise.all([dueDiligence(a), dueDiligence(b)]);
  const ra = da.data ?? {};
  const rb = db.data ?? {};
  const safer = (ra.risk?.score ?? 100) <= (rb.risk?.score ?? 100) ? da.title : db.title;
  return {
    kind: "compare",
    title: `${a} vs ${b}`,
    verdict: `Lower risk: ${safer.replace("Due diligence \u2014 ", "")}. Momentum \u2014 ${a}: ${ra.momentum ?? "\u2014"}/100, ${b}: ${rb.momentum ?? "\u2014"}/100.`,
    facts: [`${da.title}: ${da.facts[0]}`, `${da.facts[2] ?? ""}`, `${db.title}: ${db.facts[0]}`, `${db.facts[2] ?? ""}`],
    sources: [...da.sources, ...db.sources],
    data: { a: da.data, b: db.data }
  };
}
async function priceCheck(target, quoteUsd) {
  let market = null;
  let label = target;
  let sources = [];
  if (SOL_ADDR.test(target)) {
    const p = await cg.solanaTokenPrices([target]);
    sources = [p];
    const row = p.data?.[target.toLowerCase()];
    market = num(row?.usd);
    label = `${target.slice(0, 6)}\u2026${target.slice(-4)}`;
  } else {
    const ref = await resolveCoin(target);
    if (!ref) return notFound(target);
    const p = await cg.simplePrice([ref.id]);
    sources = [p];
    market = num(p.data?.[ref.id]?.usd);
    label = ref.name;
  }
  if (market == null) return { kind: "price-check", title: "Price check", verdict: `No CoinGecko market price for ${label} \u2014 do not trade blind.`, facts: [], sources: srcOf(...sources) };
  const gap = (quoteUsd - market) / market * 100;
  const verdict = Math.abs(gap) <= 1 ? "Quote is in line with market \u2014 proceed if slippage settings are sane." : Math.abs(gap) <= 3 ? "Quote deviates noticeably \u2014 check pool depth and slippage before signing." : "BLOCK: quote deviates sharply from CoinGecko market price. Likely thin liquidity, stale route, or a bad actor.";
  return {
    kind: "price-check",
    title: `Swap price check \u2014 ${label}`,
    verdict: `${verdict} (gap ${pct(gap)})`,
    facts: [`Your quote: ${fmtPrice(quoteUsd)} per token. CoinGecko market: ${fmtPrice(market)}. Gap: ${pct(gap)}.`],
    sources: srcOf(...sources),
    data: { market, quoteUsd, gap }
  };
}
async function overview() {
  const [t, g] = await Promise.all([trendingNow(), gainers()]);
  return {
    kind: "overview",
    title: "Market overview",
    verdict: `${t.verdict} ${g.verdict}`,
    facts: [...t.facts.slice(0, 5), ...g.facts.slice(0, 6)],
    sources: [...t.sources, ...g.sources],
    data: { trending: t.data, gainers: g.data }
  };
}
function notFound(target) {
  return {
    kind: "not-found",
    title: "Not found",
    verdict: `CoinGecko search returned nothing for "${target}". Try a ticker (e.g. BONK), a full name, or paste a Solana contract address.`,
    facts: [],
    sources: [{ label: "CoinGecko /search", fetchedAt: (/* @__PURE__ */ new Date()).toISOString(), stale: false }]
  };
}
async function ask(question) {
  const intent = parseIntent(question);
  switch (intent.kind) {
    case "due-diligence":
      return dueDiligence(intent.target);
    case "why-moved":
      return whyMoved(intent.target);
    case "compare":
      return compare(intent.a, intent.b);
    case "pool-scout":
      return poolScout();
    case "gainers":
      return gainers();
    case "trending":
      return trendingNow();
    case "categories":
      return categoryMomentum();
    case "price-check":
      return priceCheck(intent.target, intent.quoteUsd);
    default:
      return overview();
  }
}

// src/solana.ts
var RPC = process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com";
var TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
var TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
var WSOL = "So11111111111111111111111111111111111111112";
async function rpc(method, params) {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
  });
  if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
  const j = await res.json();
  if (j.error) throw new Error(`Solana RPC: ${j.error.message ?? "error"}`);
  return j.result;
}
async function walletHoldings(owner) {
  const notes = [];
  const bal = await rpc("getBalance", [owner]);
  const sol = bal.value / 1e9;
  const mints = /* @__PURE__ */ new Map();
  for (const program of [TOKEN_PROGRAM, TOKEN_2022]) {
    try {
      const r = await rpc("getTokenAccountsByOwner", [owner, { programId: program }, { encoding: "jsonParsed" }]);
      for (const a of r.value ?? []) {
        const info = a.account.data.parsed.info;
        const amt = info.tokenAmount.uiAmount ?? 0;
        if (amt > 0) mints.set(info.mint, (mints.get(info.mint) ?? 0) + amt);
      }
    } catch {
      notes.push(`Token program ${program.slice(0, 6)}\u2026 query failed (RPC limit) \u2014 holdings may be partial.`);
    }
  }
  const addresses = [...mints.keys()];
  const priceMap = /* @__PURE__ */ new Map();
  const chunkSize = process.env.COINGECKO_API_KEY ? 50 : 1;
  for (let i = 0; i < addresses.length; i += chunkSize) {
    const chunk = addresses.slice(i, i + chunkSize);
    if (i > 0 && chunkSize === 1) await new Promise((r) => setTimeout(r, 400));
    try {
      const p = await cg.solanaTokenPrices(chunk);
      const data = p.data;
      for (const [addr, row] of Object.entries(data ?? {})) {
        priceMap.set(addr, { usd: Number(row.usd), chg: row.usd_24h_change != null ? Number(row.usd_24h_change) : null });
      }
    } catch {
      notes.push("CoinGecko token-price batch failed \u2014 some holdings unpriced.");
    }
  }
  let solPrice = null;
  try {
    const sp = await cg.simplePrice(["solana"]);
    solPrice = Number(sp.data?.solana?.usd) || null;
  } catch {
  }
  const holdings = addresses.map((mint) => {
    const amount = mints.get(mint) ?? 0;
    const pr = mint === WSOL && solPrice ? { usd: solPrice, chg: null } : priceMap.get(mint.toLowerCase()) ?? priceMap.get(mint);
    return { mint, amount, priceUsd: pr?.usd ?? null, valueUsd: pr ? amount * pr.usd : null, change24h: pr?.chg ?? null };
  }).sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0));
  const totalUsd = (solPrice ? sol * solPrice : 0) + holdings.reduce((a, h) => a + (h.valueUsd ?? 0), 0);
  return { sol, holdings, totalUsd, notes };
}
function holdingsFacts(h) {
  const facts = [
    `SOL balance ${h.sol.toFixed(4)} SOL. Priced portfolio total \u2248 $${fmt(h.totalUsd)} (CoinGecko prices).`,
    ...h.holdings.slice(0, 8).map((x) => `${x.mint.slice(0, 6)}\u2026${x.mint.slice(-4)}: ${x.amount.toLocaleString("en-US", { maximumFractionDigits: 4 })} tokens${x.priceUsd != null ? ` @ ${fmtPrice(x.priceUsd)} = $${fmt(x.valueUsd ?? NaN)} (${pct(x.change24h)} 24h)` : " \u2014 no CoinGecko price (illiquid or unlisted; treat with caution)"}.`)
  ];
  const unpriced = h.holdings.filter((x) => x.priceUsd == null).length;
  if (unpriced) facts.push(`${unpriced} holding(s) have no CoinGecko price \u2014 long-tail tokens like these need a pool check (ask "due diligence <address>") before trusting any valuation.`);
  const biggest = h.holdings[0];
  if (biggest?.valueUsd && h.totalUsd > 0 && biggest.valueUsd / h.totalUsd > 0.5)
    facts.push(`Concentration flag: one token is ${(biggest.valueUsd / h.totalUsd * 100).toFixed(0)}% of priced value.`);
  facts.push(...h.notes);
  return facts;
}

// src/handler.ts
function sendJson(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}
async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return {};
  }
}
async function handleApi(req, res) {
  const url = new URL(req.url ?? "/", "http://localhost");
  const path = url.pathname;
  try {
    if (path === "/health" || path === "/api/health") {
      sendJson(res, 200, { ok: true, service: "longtail-scout", time: (/* @__PURE__ */ new Date()).toISOString() });
      return true;
    }
    if (path === "/api/ask" && req.method === "POST") {
      const body = await readBody(req);
      const q = String(body.question ?? "").slice(0, 500);
      if (!q) {
        sendJson(res, 400, { error: "question required" });
        return true;
      }
      sendJson(res, 200, await ask(q));
      return true;
    }
    if (path === "/api/dd") {
      sendJson(res, 200, await dueDiligence(url.searchParams.get("q") ?? ""));
      return true;
    }
    if (path === "/api/why") {
      sendJson(res, 200, await whyMoved(url.searchParams.get("q") ?? ""));
      return true;
    }
    if (path === "/api/scout") {
      sendJson(res, 200, await poolScout());
      return true;
    }
    if (path === "/api/gainers") {
      sendJson(res, 200, await gainers());
      return true;
    }
    if (path === "/api/trending") {
      sendJson(res, 200, await trendingNow());
      return true;
    }
    if (path === "/api/categories") {
      sendJson(res, 200, await categoryMomentum());
      return true;
    }
    if (path === "/api/price-check") {
      const q = url.searchParams.get("q") ?? "";
      const quote = Number(url.searchParams.get("quote"));
      if (!q || !isFinite(quote)) {
        sendJson(res, 400, { error: "q and numeric quote required" });
        return true;
      }
      sendJson(res, 200, await priceCheck(q, quote));
      return true;
    }
    if (path === "/api/markets") {
      const m = await cg.markets(100);
      sendJson(res, 200, { rows: m.data, source: m.source, fetchedAt: m.fetchedAt, stale: m.stale });
      return true;
    }
    if (path === "/api/chart") {
      const id = url.searchParams.get("id") ?? "";
      const c = await cg.marketChart(id, Number(url.searchParams.get("days") ?? 30));
      sendJson(res, 200, { prices: c.data?.prices ?? [], source: c.source, fetchedAt: c.fetchedAt, stale: c.stale });
      return true;
    }
    if (path === "/api/wallet") {
      const addr = url.searchParams.get("address") ?? "";
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr)) {
        sendJson(res, 400, { error: "valid Solana address required" });
        return true;
      }
      const h = await walletHoldings(addr);
      sendJson(res, 200, {
        kind: "wallet",
        title: `Wallet ${addr.slice(0, 6)}\u2026${addr.slice(-4)}`,
        verdict: `Priced total \u2248 $${h.totalUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })} across SOL + ${h.holdings.length} token account(s). Read-only: nothing was signed.`,
        facts: holdingsFacts(h),
        sources: [{ label: "Solana public RPC getTokenAccountsByOwner + CoinGecko /simple/token_price/solana", fetchedAt: (/* @__PURE__ */ new Date()).toISOString(), stale: false }],
        data: h
      });
      return true;
    }
    if (path === "/actions.json" || path === "/api/actions-json") {
      sendJson(res, 200, { rules: [{ pathPattern: "/api/actions/price-check*", apiPath: "/api/actions/price-check*" }] });
      return true;
    }
    if (path === "/api/actions/price-check") {
      sendJson(res, 200, {
        type: "action",
        title: "LongTail Scout \u2014 swap price check",
        description: "Compare a swap quote against CoinGecko market price before you sign. Read-only analysis; this action never builds a transaction.",
        label: "Check quote",
        links: { actions: [{ label: "Check quote", href: "/api/price-check?q={token}&quote={quote}", parameters: [{ name: "token", label: "Token (ticker or Solana address)", required: true }, { name: "quote", label: "Quoted price in USD", required: true, type: "number" }] }] }
      });
      return true;
    }
    return false;
  } catch (e) {
    sendJson(res, 502, { error: e.message });
    return true;
  }
}
export {
  handleApi
};
