// The agent brain: routes natural-language questions to grounded analyses.
// Every analysis returns { title, verdict, facts[], sources[] } where each
// fact is a string built ONLY from fetched CoinGecko figures, and sources
// list the endpoints + fetch times behind them.
import { cg, type Sourced } from './coingecko.ts';
import {
  liquidityRisk, turnoverRisk, volatilityRisk, athDrawdownRisk, poolAgeRisk, flowRisk,
  combineRisk, momentumScore, poolScoutScore, fmt, fmtPrice, pct, type RiskComponent,
} from './scoring.ts';

export interface Analysis {
  kind: string;
  title: string;
  verdict: string;
  facts: string[];
  sources: { label: string; fetchedAt: string; stale: boolean }[];
  data?: unknown;
}

const srcOf = (...ss: Sourced<unknown>[]) => ss.map((s) => ({ label: s.source, fetchedAt: s.fetchedAt, stale: s.stale }));
const num = (v: unknown): number | null => (typeof v === 'number' && isFinite(v) ? v : v != null && v !== '' && isFinite(Number(v)) ? Number(v) : null);
const SOL_ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export type Intent =
  | { kind: 'due-diligence'; target: string }
  | { kind: 'why-moved'; target: string }
  | { kind: 'compare'; a: string; b: string }
  | { kind: 'pool-scout' }
  | { kind: 'gainers' }
  | { kind: 'trending' }
  | { kind: 'categories' }
  | { kind: 'price-check'; target: string; quoteUsd: number }
  | { kind: 'overview' };

export function parseIntent(qRaw: string): Intent {
  const q = qRaw.trim();
  const lower = q.toLowerCase();
  const addr = q.split(/\s+/).find((w) => SOL_ADDR.test(w));
  const quote = q.match(/quote[d]?\s*(?:at|of)?\s*\$?([0-9]*\.?[0-9]+)/i) ?? q.match(/\$([0-9]*\.?[0-9]+)\s*(?:quote|offer)/i);
  if ((lower.includes('price check') || lower.includes('swap') || lower.includes('quote')) && quote)
    return { kind: 'price-check', target: addr ?? extractTarget(q), quoteUsd: Number(quote[1]) };
  if (/why.*(move|pump|dump|up|down|drop|rally|crash)|what happened|explain.*move/.test(lower))
    return { kind: 'why-moved', target: addr ?? extractTarget(q) };
  const cmp = lower.match(/compare\s+(.+?)\s+(?:vs|versus|and|with)\s+(.+)/) ?? lower.match(/(.+?)\s+vs\.?\s+(.+)/);
  if (cmp) return { kind: 'compare', a: clean(cmp[1]), b: clean(cmp[2]) };
  if (/new pool|pool scout|fresh pool|launch|sniff/.test(lower)) return { kind: 'pool-scout' };
  if (/gainer|loser|movers|top.*(up|down)/.test(lower)) return { kind: 'gainers' };
  if (/trending|hot|popular/.test(lower)) return { kind: 'trending' };
  if (/categor|sector|narrative/.test(lower)) return { kind: 'categories' };
  if (/due diligence|research|analy|safe|risk|check|look at|tell me about|what is/.test(lower) || addr)
    return { kind: 'due-diligence', target: addr ?? extractTarget(q) };
  const t = extractTarget(q);
  return t ? { kind: 'due-diligence', target: t } : { kind: 'overview' };
}

const STOP = new Set(['the', 'a', 'an', 'is', 'it', 'me', 'about', 'why', 'did', 'do', 'does', 'what', 'how', 'token', 'coin', 'please', 'check', 'research', 'analyze', 'analyse', 'look', 'at', 'on', 'of', 'for', 'move', 'moved', 'moving', 'price', 'safe', 'risk', 'due', 'diligence', 'tell', 'give', 'show', 'explain', 'today', 'now', 'up', 'down', 'pump', 'dump', 'rally', 'crash', 'drop']);
function clean(s: string): string {
  return s.replace(/[^a-z0-9 $.-]/gi, '').trim();
}
function extractTarget(q: string): string {
  const words = q.replace(/[^a-zA-Z0-9 $.-]/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w.toLowerCase()));
  return words.join(' ').trim();
}

// ---- Resolution helpers -----------------------------------------------------------

interface CoinRef { id: string; name: string; symbol: string }

async function resolveCoin(target: string): Promise<CoinRef | null> {
  if (!target) return null;
  const s = await cg.search(target);
  const coins = ((s.data as { coins?: (CoinRef & { market_cap_rank?: number | null })[] })?.coins ?? []);
  if (!coins.length) return null;
  const t = target.toLowerCase();
  const byRank = [...coins].sort((a, b) => (a.market_cap_rank ?? 99999) - (b.market_cap_rank ?? 99999));
  return (
    coins.find((c) => c.name?.toLowerCase() === t) ??
    coins.find((c) => c.id === t) ??
    coins.find((c) => c.symbol?.toLowerCase() === t) ??
    byRank[0]
  );
}

function marketRow(markets: Sourced<unknown>, id: string): Record<string, unknown> | null {
  const rows = markets.data as Record<string, unknown>[];
  return Array.isArray(rows) ? rows.find((r) => r.id === id) ?? null : null;
}

function poolAttrs(p: Record<string, unknown>): Record<string, unknown> {
  return (p.attributes ?? {}) as Record<string, unknown>;
}
function topPool(poolsData: unknown): Record<string, unknown> | null {
  const arr = (poolsData as { data?: Record<string, unknown>[] })?.data ?? [];
  if (!arr.length) return null;
  return [...arr].sort((a, b) => (num(poolAttrs(b).reserve_in_usd) ?? 0) - (num(poolAttrs(a).reserve_in_usd) ?? 0))[0];
}
function poolFacts(p: Record<string, unknown>): { reserve: number | null; ageDays: number | null; buys: number | null; sells: number | null; volume24h: number | null; fdv: number | null; name: string } {
  const a = poolAttrs(p);
  const tx = (a.transactions as Record<string, Record<string, unknown>>)?.h24 ?? {};
  const created = a.pool_created_at ? Date.parse(String(a.pool_created_at)) : NaN;
  return {
    reserve: num(a.reserve_in_usd),
    ageDays: isFinite(created) ? (Date.now() - created) / 86_400_000 : null,
    buys: num(tx.buys), sells: num(tx.sells),
    volume24h: num((a.volume_usd as Record<string, unknown>)?.h24),
    fdv: num(a.fdv_usd),
    name: String(a.name ?? 'pool'),
  };
}

// ---- Analyses ---------------------------------------------------------------------

export async function dueDiligence(target: string): Promise<Analysis> {
  if (SOL_ADDR.test(target)) return solanaTokenDD(target);
  const ref = await resolveCoin(target);
  if (!ref) return notFound(target);
  const [markets, coin, chart] = await Promise.all([cg.markets(250), cg.coin(ref.id), cg.marketChart(ref.id, 30)]);
  const row = marketRow(markets, ref.id);
  const c = coin.data as Record<string, unknown>;
  const md = (c.market_data ?? {}) as Record<string, Record<string, unknown>>;
  const price = num(row?.current_price) ?? num(md.current_price?.usd);
  const mcap = num(row?.market_cap) ?? num(md.market_cap?.usd);
  const vol = num(row?.total_volume) ?? num(md.total_volume?.usd);
  const athChg = num(row?.ath_change_percentage) ?? num(md.ath_change_percentage?.usd);
  const prices = ((chart.data as { prices?: [number, number][] })?.prices ?? []).map((p) => p[1]);

  // Solana pool context when the coin has a Solana platform address
  const platforms = (c.platforms ?? {}) as Record<string, string>;
  let pool: ReturnType<typeof poolFacts> | null = null;
  const poolSources: Sourced<unknown>[] = [];
  if (platforms.solana) {
    try {
      const pools = await cg.solTokenPools(platforms.solana);
      poolSources.push(pools);
      const tp = topPool(pools.data);
      if (tp) pool = poolFacts(tp);
    } catch { /* pool context is optional */ }
  }

  const components: RiskComponent[] = [
    liquidityRisk(pool?.reserve ?? (vol ? vol * 0.5 : null)),
    turnoverRisk(vol, mcap),
    volatilityRisk(prices),
    athDrawdownRisk(athChg),
    poolAgeRisk(pool?.ageDays ?? null),
    flowRisk(pool?.buys ?? null, pool?.sells ?? null),
  ];
  const risk = combineRisk(components);
  const cats = (c.categories as string[]) ?? [];
  const chg = (field: string) =>
    num(row?.[field]) ?? num((md[field] as Record<string, unknown> | undefined)?.usd);
  const momentum = momentumScore(chg('price_change_percentage_1h_in_currency') ?? 0, chg('price_change_percentage_24h_in_currency') ?? 0, chg('price_change_percentage_7d_in_currency') ?? 0);

  const facts = [
    `${ref.name} (${ref.symbol.toUpperCase()}) trades at ${price != null ? fmtPrice(price) : '—'}; market cap $${mcap != null ? fmt(mcap) : '—'}, 24h volume $${vol != null ? fmt(vol) : '—'}.`,
    `Momentum score ${momentum}/100 (1h ${pct(chg('price_change_percentage_1h_in_currency'))}, 24h ${pct(chg('price_change_percentage_24h_in_currency'))}, 7d ${pct(chg('price_change_percentage_7d_in_currency'))}).`,
    `Risk score ${risk.score}/100 — ${risk.label}. Components: ${components.map((x) => `${x.name} ${Math.round(x.score)} (${x.detail})`).join('; ')}.`,
    cats.length ? `Categories: ${cats.slice(0, 4).join(', ')}.` : 'No category tags on CoinGecko.',
    pool
      ? `Deepest Solana pool: ${pool.name}, reserve $${pool.reserve != null ? fmt(pool.reserve) : '—'}, pool age ${pool.ageDays != null ? pool.ageDays.toFixed(1) : '—'} days, 24h flow ${pool.buys ?? '—'} buys / ${pool.sells ?? '—'} sells.`
      : platforms.solana
        ? 'Has a Solana contract address but no tracked Solana pool reserve was returned.'
        : 'No Solana contract address listed — Solana pool checks skipped.',
    athChg != null ? `Currently ${athChg.toFixed(1)}% from its all-time high.` : 'ATH distance unavailable.',
  ];
  return {
    kind: 'due-diligence',
    title: `Due diligence — ${ref.name}`,
    verdict: `${risk.label} (${risk.score}/100), momentum ${momentum}/100. ${risk.score >= 70 ? 'Treat as speculative; size accordingly and verify liquidity before any trade.' : risk.score >= 50 ? 'Tradeable only with a plan: check pool depth and slippage first.' : 'Liquidity and flow look comparatively healthy for the long tail.'}`,
    facts,
    sources: srcOf(markets, coin, chart, ...poolSources),
    data: { coin: ref, price, mcap, vol, risk, components, momentum, categories: cats, pool, chart: prices.slice(-60) },
  };
}

async function solanaTokenDD(address: string): Promise<Analysis> {
  const [info, pools, prices] = await Promise.all([cg.solTokenInfo(address), cg.solTokenPools(address), cg.solanaTokenPrices([address])]);
  const t = ((info.data as { data?: Record<string, unknown> })?.data ?? {}) as Record<string, unknown>;
  const ta = (t.attributes ?? {}) as Record<string, unknown>;
  const tp = topPool(pools.data);
  const pool = tp ? poolFacts(tp) : null;
  const priceRow = (prices.data as Record<string, Record<string, unknown>>)?.[address.toLowerCase()] ?? (prices.data as Record<string, Record<string, unknown>>)?.[address];
  const price = num(priceRow?.usd);
  const components = [
    liquidityRisk(pool?.reserve ?? null),
    turnoverRisk(pool?.volume24h ?? null, pool?.fdv ?? null),
    poolAgeRisk(pool?.ageDays ?? null),
    flowRisk(pool?.buys ?? null, pool?.sells ?? null),
  ];
  const risk = combineRisk(components);
  const name = String(ta.name ?? 'Solana token');
  const symbol = String(ta.symbol ?? '');
  return {
    kind: 'due-diligence',
    title: `Due diligence — ${name} ${symbol ? `(${symbol})` : ''}`,
    verdict: `${risk.label} (${risk.score}/100) from onchain pool data. ${pool && (pool.reserve ?? 0) < 10_000 ? 'Liquidity is thin — expect heavy slippage and exit risk.' : 'Check the flags below before sizing.'}`,
    facts: [
      `Contract ${address.slice(0, 6)}…${address.slice(-4)} on Solana; CoinGecko price ${price != null ? fmtPrice(price) : 'not listed'}, 24h change ${pct(num(priceRow?.usd_24h_change))}.`,
      pool
        ? `Deepest pool ${pool.name}: reserve $${pool.reserve != null ? fmt(pool.reserve) : '—'}, FDV $${pool.fdv != null ? fmt(pool.fdv) : '—'}, age ${pool.ageDays != null ? pool.ageDays.toFixed(1) : '—'} days, 24h volume $${pool.volume24h != null ? fmt(pool.volume24h) : '—'}, flow ${pool.buys ?? '—'} buys / ${pool.sells ?? '—'} sells.`
        : 'No Solana pools returned for this address.',
      `Risk components: ${components.map((x) => `${x.name} ${Math.round(x.score)} (${x.detail})`).join('; ')}.`,
    ],
    sources: srcOf(info, pools, prices),
    data: { address, name, symbol, price, pool, risk, components },
  };
}

export async function whyMoved(target: string): Promise<Analysis> {
  const ref = await resolveCoin(target);
  if (!ref) return notFound(target);
  const [markets, trending, categories, coin] = await Promise.all([cg.markets(250), cg.trending(), cg.categories(), cg.coin(ref.id)]);
  const row = marketRow(markets, ref.id);
  const c24 = num(row?.price_change_percentage_24h_in_currency);
  const c1 = num(row?.price_change_percentage_1h_in_currency);
  const c7 = num(row?.price_change_percentage_7d_in_currency);
  const trendCoins = ((trending.data as { coins?: { item: CoinRef }[] })?.coins ?? []).map((x) => x.item);
  const trendIdx = trendCoins.findIndex((x) => x.id === ref.id);
  const cats = ((coin.data as Record<string, unknown>).categories as string[]) ?? [];
  const catRows = (categories.data as Record<string, unknown>[]) ?? [];
  const catMove = cats
    .map((name) => catRows.find((r) => String(r.name).toLowerCase() === name.toLowerCase()))
    .find(Boolean);
  const catChg = catMove ? num(catMove.market_cap_change_24h) : null;
  const allRows = (markets.data as Record<string, unknown>[]) ?? [];
  const sorted = [...allRows].sort((a, b) => (num(b.price_change_percentage_24h_in_currency) ?? -999) - (num(a.price_change_percentage_24h_in_currency) ?? -999));
  const rank24 = sorted.findIndex((r) => r.id === ref.id) + 1;

  const drivers: string[] = [];
  if (c24 != null && catChg != null) {
    const idiosyncratic = c24 - catChg;
    drivers.push(
      Math.abs(idiosyncratic) < 2
        ? `The move tracks its category (${cats[0] ?? 'category'} market cap ${pct(catChg)} in 24h) — this looks like a sector move, not coin-specific news.`
        : `The coin moved ${pct(c24)} vs its category's ${pct(catChg)} — a ${pct(idiosyncratic)} idiosyncratic gap, so something coin-specific (listing, unlock, whale flow, narrative) is likely in play.`,
    );
  }
  if (trendIdx >= 0) drivers.push(`It is #${trendIdx + 1} on CoinGecko trending searches right now — attention is arriving, which often amplifies moves in both directions.`);
  if (c1 != null && c24 != null && Math.sign(c1) !== Math.sign(c24)) drivers.push(`Short-term flow is reversing: 1h ${pct(c1)} against 24h ${pct(c24)}.`);
  if (c7 != null && c24 != null && Math.abs(c24) > Math.abs(c7)) drivers.push(`Most of the 7d move (${pct(c7)}) happened in the last 24h — a fresh impulse, not a slow trend.`);
  if (!drivers.length) drivers.push('No dominant driver stands out in category, trending, or timeframe data — the move is within normal long-tail noise for its liquidity.');

  return {
    kind: 'why-moved',
    title: `Why did ${ref.name} move?`,
    verdict: `${ref.symbol.toUpperCase()} is ${pct(c24)} in 24h (rank #${rank24 || '—'} of tracked coins by 24h change). ${drivers[0]}`,
    facts: [
      `Price ${fmtPrice(num(row?.current_price) ?? NaN)}; 1h ${pct(c1)}, 24h ${pct(c24)}, 7d ${pct(c7)}; 24h volume $${fmt(num(row?.total_volume) ?? NaN)}.`,
      ...drivers,
      `Category context: ${cats.slice(0, 3).join(', ') || 'untagged'}${catChg != null ? `; category market cap ${pct(catChg)} (24h)` : ''}.`,
    ],
    sources: srcOf(markets, trending, categories, coin),
    data: { coin: ref, c1, c24, c7, trendIdx, rank24 },
  };
}

export async function poolScout(): Promise<Analysis> {
  const [fresh, trending] = await Promise.all([cg.solNewPools(), cg.solTrendingPools()]);
  const rows = [...(((fresh.data as { data?: Record<string, unknown>[] })?.data ?? [])), ...(((trending.data as { data?: Record<string, unknown>[] })?.data ?? []))];
  const seen = new Set<string>();
  const scored = rows
    .filter((p) => { const id = String(p.id); if (seen.has(id)) return false; seen.add(id); return true; })
    .map((p) => {
      const f = poolFacts(p);
      const a = poolAttrs(p);
      const tx = (a.transactions as Record<string, Record<string, unknown>>)?.h24 ?? {};
      const s = poolScoutScore({
        reserveUsd: f.reserve ?? 0, fdvUsd: f.fdv, ageHours: (f.ageDays ?? 0) * 24,
        txns24h: (num(tx.buys) ?? 0) + (num(tx.sells) ?? 0), volume24h: f.volume24h ?? 0,
      });
      return { name: f.name, ...f, score: s.score, flags: s.flags, price: num(a.base_token_price_usd) };
    })
    .sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 8);
  return {
    kind: 'pool-scout',
    title: 'Solana new-pool scout brief',
    verdict: `Screened ${scored.length} fresh/trending Solana pools. ${top[0] ? `Best risk-adjusted: ${top[0].name} (score ${top[0].score}/100).` : 'No pools returned.'} ${scored.filter((x) => x.flags.length).length} pools carry risk flags.`,
    facts: top.map((p) => `${p.name} — score ${p.score}/100, reserve $${fmt(p.reserve ?? NaN)}, FDV $${fmt(p.fdv ?? NaN)}, age ${p.ageDays != null ? p.ageDays.toFixed(1) : '—'}d, 24h vol $${fmt(p.volume24h ?? NaN)}${p.flags.length ? `; flags: ${p.flags.join(', ')}` : '; no flags'}.`),
    sources: srcOf(fresh, trending),
    data: { pools: scored.slice(0, 25) },
  };
}

export async function gainers(): Promise<Analysis> {
  const markets = await cg.markets(250);
  const rows = ((markets.data as Record<string, unknown>[]) ?? []).filter((r) => num(r.price_change_percentage_24h_in_currency) != null);
  const up = [...rows].sort((a, b) => (num(b.price_change_percentage_24h_in_currency) ?? 0) - (num(a.price_change_percentage_24h_in_currency) ?? 0)).slice(0, 5);
  const down = [...rows].sort((a, b) => (num(a.price_change_percentage_24h_in_currency) ?? 0) - (num(b.price_change_percentage_24h_in_currency) ?? 0)).slice(0, 5);
  const line = (r: Record<string, unknown>) => `${r.name} (${String(r.symbol).toUpperCase()}) ${pct(num(r.price_change_percentage_24h_in_currency))} — mcap $${fmt(num(r.market_cap) ?? NaN)}, vol $${fmt(num(r.total_volume) ?? NaN)}`;
  return {
    kind: 'gainers',
    title: 'Top movers (24h)',
    verdict: `Biggest gainer: ${up[0]?.name} ${pct(num(up[0]?.price_change_percentage_24h_in_currency))}. Biggest loser: ${down[0]?.name} ${pct(num(down[0]?.price_change_percentage_24h_in_currency))}. Ask "why did X move" for a grounded breakdown of any of them.`,
    facts: ['Gainers:', ...up.map(line), 'Losers:', ...down.map(line)],
    sources: srcOf(markets),
    data: { up, down },
  };
}

export async function trendingNow(): Promise<Analysis> {
  const [trending, pools] = await Promise.all([cg.trending(), cg.solTrendingPools()]);
  const coins = ((trending.data as { coins?: { item: Record<string, unknown> }[] })?.coins ?? []).slice(0, 10);
  const poolRows = ((pools.data as { data?: Record<string, unknown>[] })?.data ?? []).slice(0, 5).map((p) => poolFacts(p));
  return {
    kind: 'trending',
    title: 'Trending now',
    verdict: `${coins[0]?.item?.name ?? '—'} leads CoinGecko search trending; on Solana, ${poolRows[0]?.name ?? '—'} is the top trending pool by activity.`,
    facts: [
      ...coins.map((c, i) => `#${i + 1} ${c.item.name} (${String(c.item.symbol).toUpperCase()}) — market cap rank ${c.item.market_cap_rank ?? '—'}.`),
      ...poolRows.map((p) => `Solana pool ${p.name}: reserve $${fmt(p.reserve ?? NaN)}, 24h vol $${fmt(p.volume24h ?? NaN)}, flow ${p.buys ?? '—'}/${p.sells ?? '—'} buys/sells.`),
    ],
    sources: srcOf(trending, pools),
    data: { coins: coins.map((c) => c.item), pools: poolRows },
  };
}

export async function categoryMomentum(): Promise<Analysis> {
  const categories = await cg.categories();
  const rows = ((categories.data as Record<string, unknown>[]) ?? []).filter((r) => num(r.market_cap_change_24h) != null);
  const up = [...rows].sort((a, b) => (num(b.market_cap_change_24h) ?? 0) - (num(a.market_cap_change_24h) ?? 0)).slice(0, 6);
  const down = [...rows].sort((a, b) => (num(a.market_cap_change_24h) ?? 0) - (num(b.market_cap_change_24h) ?? 0)).slice(0, 3);
  const line = (r: Record<string, unknown>) => `${r.name}: ${pct(num(r.market_cap_change_24h))} (mcap $${fmt(num(r.market_cap) ?? NaN)}, vol $${fmt(num(r.volume_24h) ?? NaN)})`;
  return {
    kind: 'categories',
    title: 'Category momentum (24h)',
    verdict: `Strongest narrative: ${up[0]?.name} ${pct(num(up[0]?.market_cap_change_24h))}. Weakest: ${down[0]?.name} ${pct(num(down[0]?.market_cap_change_24h))}.`,
    facts: ['Leading:', ...up.map(line), 'Lagging:', ...down.map(line)],
    sources: srcOf(categories),
    data: { up, down },
  };
}

export async function compare(a: string, b: string): Promise<Analysis> {
  const [da, db] = await Promise.all([dueDiligence(a), dueDiligence(b)]);
  const ra = (da.data as { risk?: { score: number }; momentum?: number }) ?? {};
  const rb = (db.data as { risk?: { score: number }; momentum?: number }) ?? {};
  const safer = (ra.risk?.score ?? 100) <= (rb.risk?.score ?? 100) ? da.title : db.title;
  return {
    kind: 'compare',
    title: `${a} vs ${b}`,
    verdict: `Lower risk: ${safer.replace('Due diligence — ', '')}. Momentum — ${a}: ${ra.momentum ?? '—'}/100, ${b}: ${rb.momentum ?? '—'}/100.`,
    facts: [`${da.title}: ${da.facts[0]}`, `${da.facts[2] ?? ''}`, `${db.title}: ${db.facts[0]}`, `${db.facts[2] ?? ''}`],
    sources: [...da.sources, ...db.sources],
    data: { a: da.data, b: db.data },
  };
}

export async function priceCheck(target: string, quoteUsd: number): Promise<Analysis> {
  let market: number | null = null;
  let label = target;
  let sources: Sourced<unknown>[] = [];
  if (SOL_ADDR.test(target)) {
    const p = await cg.solanaTokenPrices([target]);
    sources = [p];
    const row = (p.data as Record<string, Record<string, unknown>>)?.[target.toLowerCase()];
    market = num(row?.usd);
    label = `${target.slice(0, 6)}…${target.slice(-4)}`;
  } else {
    const ref = await resolveCoin(target);
    if (!ref) return notFound(target);
    const p = await cg.simplePrice([ref.id]);
    sources = [p];
    market = num(((p.data as Record<string, Record<string, unknown>>)?.[ref.id])?.usd);
    label = ref.name;
  }
  if (market == null) return { kind: 'price-check', title: 'Price check', verdict: `No CoinGecko market price for ${label} — do not trade blind.`, facts: [], sources: srcOf(...sources) };
  const gap = ((quoteUsd - market) / market) * 100;
  const verdict = Math.abs(gap) <= 1 ? 'Quote is in line with market — proceed if slippage settings are sane.' : Math.abs(gap) <= 3 ? 'Quote deviates noticeably — check pool depth and slippage before signing.' : 'BLOCK: quote deviates sharply from CoinGecko market price. Likely thin liquidity, stale route, or a bad actor.';
  return {
    kind: 'price-check',
    title: `Swap price check — ${label}`,
    verdict: `${verdict} (gap ${pct(gap)})`,
    facts: [`Your quote: ${fmtPrice(quoteUsd)} per token. CoinGecko market: ${fmtPrice(market)}. Gap: ${pct(gap)}.`],
    sources: srcOf(...sources),
    data: { market, quoteUsd, gap },
  };
}

export async function overview(): Promise<Analysis> {
  const [t, g] = await Promise.all([trendingNow(), gainers()]);
  return {
    kind: 'overview',
    title: 'Market overview',
    verdict: `${t.verdict} ${g.verdict}`,
    facts: [...t.facts.slice(0, 5), ...g.facts.slice(0, 6)],
    sources: [...t.sources, ...g.sources],
    data: { trending: t.data, gainers: g.data },
  };
}

function notFound(target: string): Analysis {
  return {
    kind: 'not-found',
    title: 'Not found',
    verdict: `CoinGecko search returned nothing for "${target}". Try a ticker (e.g. BONK), a full name, or paste a Solana contract address.`,
    facts: [],
    sources: [{ label: 'CoinGecko /search', fetchedAt: new Date().toISOString(), stale: false }],
  };
}

export async function ask(question: string): Promise<Analysis> {
  const intent = parseIntent(question);
  switch (intent.kind) {
    case 'due-diligence': return dueDiligence(intent.target);
    case 'why-moved': return whyMoved(intent.target);
    case 'compare': return compare(intent.a, intent.b);
    case 'pool-scout': return poolScout();
    case 'gainers': return gainers();
    case 'trending': return trendingNow();
    case 'categories': return categoryMomentum();
    case 'price-check': return priceCheck(intent.target, intent.quoteUsd);
    default: return overview();
  }
}
