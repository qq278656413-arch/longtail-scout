// LongTail Scout server: zero-dependency Node HTTP server.
// Serves the web UI and a JSON API over the agent. PORT env respected (Render/Fly).
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ask, dueDiligence, whyMoved, poolScout, gainers, trendingNow, categoryMomentum, priceCheck } from './agent.ts';
import { walletHoldings, holdingsFacts } from './solana.ts';
import { cg } from './coingecko.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT ?? 8787);

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

function sendJson(res: import('node:http').ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readBody(req: import('node:http').IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return {}; }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const path = url.pathname;
  try {
    if (path === '/health') return sendJson(res, 200, { ok: true, service: 'longtail-scout', time: new Date().toISOString() });

    if (path === '/api/ask' && req.method === 'POST') {
      const body = await readBody(req);
      const q = String(body.question ?? '').slice(0, 500);
      if (!q) return sendJson(res, 400, { error: 'question required' });
      return sendJson(res, 200, await ask(q));
    }
    if (path === '/api/dd') return sendJson(res, 200, await dueDiligence(url.searchParams.get('q') ?? ''));
    if (path === '/api/why') return sendJson(res, 200, await whyMoved(url.searchParams.get('q') ?? ''));
    if (path === '/api/scout') return sendJson(res, 200, await poolScout());
    if (path === '/api/gainers') return sendJson(res, 200, await gainers());
    if (path === '/api/trending') return sendJson(res, 200, await trendingNow());
    if (path === '/api/categories') return sendJson(res, 200, await categoryMomentum());
    if (path === '/api/price-check') {
      const q = url.searchParams.get('q') ?? '';
      const quote = Number(url.searchParams.get('quote'));
      if (!q || !isFinite(quote)) return sendJson(res, 400, { error: 'q and numeric quote required' });
      return sendJson(res, 200, await priceCheck(q, quote));
    }
    if (path === '/api/markets') {
      const m = await cg.markets(100);
      return sendJson(res, 200, { rows: m.data, source: m.source, fetchedAt: m.fetchedAt, stale: m.stale });
    }
    if (path === '/api/chart') {
      const id = url.searchParams.get('id') ?? '';
      const c = await cg.marketChart(id, Number(url.searchParams.get('days') ?? 30));
      return sendJson(res, 200, { prices: ((c.data as { prices?: [number, number][] })?.prices ?? []), source: c.source, fetchedAt: c.fetchedAt, stale: c.stale });
    }
    if (path === '/api/wallet') {
      const addr = url.searchParams.get('address') ?? '';
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr)) return sendJson(res, 400, { error: 'valid Solana address required' });
      const h = await walletHoldings(addr);
      return sendJson(res, 200, {
        kind: 'wallet', title: `Wallet ${addr.slice(0, 6)}…${addr.slice(-4)}`,
        verdict: `Priced total ≈ $${h.totalUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })} across SOL + ${h.holdings.length} token account(s). Read-only: nothing was signed.`,
        facts: holdingsFacts(h),
        sources: [{ label: 'Solana public RPC getTokenAccountsByOwner + CoinGecko /simple/token_price/solana', fetchedAt: new Date().toISOString(), stale: false }],
        data: h,
      });
    }
    // Solana Actions metadata (Blink-ready discovery; read-only, no tx built)
    if (path === '/actions.json') {
      return sendJson(res, 200, { rules: [{ pathPattern: '/api/actions/price-check*', apiPath: '/api/actions/price-check*' }] });
    }
    if (path === '/api/actions/price-check') {
      return sendJson(res, 200, {
        type: 'action',
        title: 'LongTail Scout — swap price check',
        description: 'Compare a swap quote against CoinGecko market price before you sign. Read-only analysis; this action never builds a transaction.',
        label: 'Check quote',
        links: { actions: [{ label: 'Check quote', href: '/api/price-check?q={token}&quote={quote}', parameters: [{ name: 'token', label: 'Token (ticker or Solana address)', required: true }, { name: 'quote', label: 'Quoted price in USD', required: true, type: 'number' }] }] },
      });
    }

    // Static UI
    const file = path === '/' ? 'index.html' : path.replace(/^\//, '');
    const full = join(root, 'public', file);
    if (!full.startsWith(join(root, 'public')) || !existsSync(full)) return sendJson(res, 404, { error: 'not found' });
    res.writeHead(200, { 'content-type': MIME[extname(full)] ?? 'application/octet-stream' });
    res.end(readFileSync(full));
  } catch (e) {
    sendJson(res, 502, { error: (e as Error).message });
  }
});

server.listen(PORT, () => {
  console.log(`LongTail Scout listening on http://localhost:${PORT}`);
  console.log(process.env.COINGECKO_API_KEY ? 'CoinGecko: Analyst/Pro key configured.' : 'CoinGecko: public endpoints (set COINGECKO_API_KEY for Analyst limits).');
});
