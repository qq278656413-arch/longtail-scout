// CoinGecko data client: caching, backoff, provenance, offline snapshot fallback.
// Every response carries { data, source, fetchedAt, stale } so the agent can
// cite exactly where each number came from.
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import snapshotData from '../data/snapshot.json' with { type: 'json' };

export interface Sourced<T> {
  data: T;
  source: string; // human-readable endpoint label
  fetchedAt: string; // ISO timestamp
  stale: boolean; // true when served from cache/snapshot after a live failure
}

let root = '.';
try { root = join(dirname(fileURLToPath(import.meta.url)), '..'); } catch { /* Workers bundle: no file URL; .env loading is skipped */ }
// Local runs: load .env (Node >= 20.12 built-in, no dependency) so a copied
// .env actually takes effect. On hosted platforms (Render) there is no .env
// file and dashboard env vars are used as-is.
try {
  const envPath = join(root, '.env');
  if (typeof process.loadEnvFile === 'function' && existsSync(envPath)) process.loadEnvFile(envPath);
} catch { /* fall back to process env / public endpoints */ }
let API_KEY = process.env.COINGECKO_API_KEY ?? '';
let DEMO_KEY = process.env.COINGECKO_DEMO_KEY ?? '';
let OFFLINE = process.env.OFFLINE === '1';

// Hosted runtimes that pass secrets per-request (Cloudflare Workers) configure
// the client explicitly instead of relying on process.env.
export function configureCoinGecko(opts: { apiKey?: string; demoKey?: string; offline?: boolean }) {
  if (opts.apiKey !== undefined) API_KEY = opts.apiKey;
  if (opts.demoKey !== undefined) DEMO_KEY = opts.demoKey;
  if (opts.offline !== undefined) OFFLINE = opts.offline;
}
export function hasApiKey(): boolean { return API_KEY.length > 0; }

function cgBase(): string { return API_KEY ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3'; }
const GT_BASE = 'https://api.geckoterminal.com/api/v2'; // CoinGecko's onchain (GeckoTerminal) API

const cache = new Map<string, { at: number; value: Sourced<unknown> }>();
const TTL_MS = 60_000;

function loadSnapshot(): Record<string, unknown> {
  return snapshotData as Record<string, unknown>;
}

function headers(): Record<string, string> {
  const h: Record<string, string> = { accept: 'application/json' };
  if (API_KEY) h['x-cg-pro-api-key'] = API_KEY;
  else if (DEMO_KEY) h['x-cg-demo-api-key'] = DEMO_KEY;
  return h;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url: string, label: string, snapshotKey?: string): Promise<Sourced<unknown>> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  if (OFFLINE) return fromSnapshot(label, snapshotKey);
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: headers(), signal: AbortSignal.timeout(15_000) });
      if (res.status === 429) {
        await sleep(1200 * (attempt + 1));
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const value: Sourced<unknown> = {
        data: await res.json(),
        source: label,
        fetchedAt: new Date().toISOString(),
        stale: false,
      };
      cache.set(url, { at: Date.now(), value });
      return value;
    } catch (e) {
      lastErr = e as Error;
      await sleep(600 * (attempt + 1));
    }
  }
  if (hit) return { ...hit.value, stale: true };
  const snap = fromSnapshot(label, snapshotKey);
  if (snap.data != null) return snap;
  throw new Error(`CoinGecko request failed (${label}): ${lastErr?.message ?? 'rate limited'}`);
}

function fromSnapshot(label: string, snapshotKey?: string): Sourced<unknown> {
  const s = loadSnapshot();
  return {
    data: snapshotKey ? (s[snapshotKey] ?? null) : null,
    source: `${label} (offline snapshot)`,
    fetchedAt: String(s.captured_at ?? new Date().toISOString()),
    stale: true,
  };
}

// ---- Typed-ish endpoint wrappers -------------------------------------------------

export const cg = {
  trending: () => fetchJson(`${cgBase()}/search/trending`, 'CoinGecko /search/trending', 'trending'),
  markets: (perPage = 100) =>
    fetchJson(
      `${cgBase()}/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=${perPage}&page=1&price_change_percentage=1h,24h,7d`,
      'CoinGecko /coins/markets',
      'markets',
    ),
  categories: () => fetchJson(`${cgBase()}/coins/categories`, 'CoinGecko /coins/categories', 'categories'),
  search: async (q: string) => {
    try {
      return await fetchJson(`${cgBase()}/search?query=${encodeURIComponent(q)}`, `CoinGecko /search?query=${q}`);
    } catch {
      // Resilience: resolve tickers/names from the offline snapshot's market
      // board so due diligence still works during API outages/rate limits.
      const rows = (loadSnapshot()['markets'] as { id: string; symbol: string; name: string; market_cap_rank?: number }[] | undefined) ?? [];
      const needle = q.trim().toLowerCase();
      const coins = rows
        .filter((r) => r.symbol?.toLowerCase() === needle || r.name?.toLowerCase().includes(needle) || r.id === needle)
        .map((r) => ({ id: r.id, symbol: r.symbol, name: r.name, market_cap_rank: r.market_cap_rank ?? null }));
      if (!coins.length) throw new Error(`CoinGecko search unavailable and "${q}" is not in the offline snapshot`);
      return { data: { coins }, source: 'offline snapshot (CoinGecko /search fallback)', fetchedAt: new Date().toISOString(), stale: true };
    }
  },
  coin: (id: string) =>
    fetchJson(
      `${cgBase()}/coins/${encodeURIComponent(id)}?localization=false&tickers=false&community_data=false&developer_data=false`,
      `CoinGecko /coins/${id}`,
    ),
  marketChart: (id: string, days = 30) =>
    fetchJson(
      `${cgBase()}/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${days}`,
      `CoinGecko /coins/${id}/market_chart`,
    ),
  simplePrice: (ids: string[]) =>
    fetchJson(
      `${cgBase()}/simple/price?ids=${ids.join(',')}&vs_currencies=usd&include_24hr_change=true&include_market_cap=true`,
      'CoinGecko /simple/price',
    ),
  solanaTokenPrices: (addresses: string[]) =>
    fetchJson(
      `${cgBase()}/simple/token_price/solana?contract_addresses=${addresses.join(',')}&vs_currencies=usd&include_24hr_change=true&include_market_cap=true`,
      'CoinGecko /simple/token_price/solana',
    ),
  // Onchain (Solana) via CoinGecko's GeckoTerminal API
  solTrendingPools: () => fetchJson(`${GT_BASE}/networks/solana/trending_pools?page=1`, 'CoinGecko onchain /networks/solana/trending_pools', 'solPools'),
  solNewPools: () => fetchJson(`${GT_BASE}/networks/solana/new_pools?page=1`, 'CoinGecko onchain /networks/solana/new_pools', 'solNewPools'),
  solTokenPools: (address: string) =>
    fetchJson(`${GT_BASE}/networks/solana/tokens/${address}/pools?page=1`, `CoinGecko onchain /tokens/${address.slice(0, 8)}…/pools`),
  solTokenInfo: (address: string) =>
    fetchJson(`${GT_BASE}/networks/solana/tokens/${address}`, `CoinGecko onchain /tokens/${address.slice(0, 8)}…`),
  searchPools: (q: string) => fetchJson(`${GT_BASE}/search/pools?query=${encodeURIComponent(q)}&network=solana`, `CoinGecko onchain /search/pools?query=${q}`),
};
