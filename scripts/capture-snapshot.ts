// Refresh data/snapshot.json with real CoinGecko responses (used as the
// labeled stale-data fallback when live calls fail). Run: npm run snapshot
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const urls: Record<string, string> = {
  trending: 'https://api.coingecko.com/api/v3/search/trending',
  markets: 'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=100&page=1&price_change_percentage=1h,24h,7d',
  categories: 'https://api.coingecko.com/api/v3/coins/categories',
  solPools: 'https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=1',
  solNewPools: 'https://api.geckoterminal.com/api/v2/networks/solana/new_pools?page=1',
};
const out: Record<string, unknown> = {
  captured_at: new Date().toISOString(),
  source: 'CoinGecko public API + GeckoTerminal (CoinGecko onchain)',
};
for (const [k, u] of Object.entries(urls)) {
  const r = await fetch(u, { headers: { accept: 'application/json' } });
  console.log(k, r.status);
  if (r.ok) out[k] = await r.json();
  await new Promise((s) => setTimeout(s, 1500));
}
writeFileSync(join(root, 'data', 'snapshot.json'), JSON.stringify(out));
console.log('snapshot written');
