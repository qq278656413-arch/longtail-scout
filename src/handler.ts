// Shared API handler: used by the standalone Node server (server.ts) and by
// the Vercel serverless entry (api/[...path].js, generated bundle _handler.mjs).
// Handles /health, /actions.json and every /api/* route. Returns true when the
// request was handled; the standalone server falls through to static files.
import { ask, dueDiligence, whyMoved, poolScout, gainers, trendingNow, categoryMomentum, priceCheck } from './agent.ts';
import { walletHoldings, holdingsFacts } from './solana.ts';
import { cg } from './coingecko.ts';

type Req = import('node:http').IncomingMessage;
type Res = import('node:http').ServerResponse;

function sendJson(res: Res, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readBody(req: Req): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return {}; }
}

export async function handleApi(req: Req, res: Res): Promise<boolean> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const path = url.pathname;
  try {
    if (path === '/health' || path === '/api/health') { sendJson(res, 200, { ok: true, service: 'longtail-scout', time: new Date().toISOString() }); return true; }

    if (path === '/api/ask' && req.method === 'POST') {
      const body = await readBody(req);
      const q = String(body.question ?? '').slice(0, 500);
      if (!q) { sendJson(res, 400, { error: 'question required' }); return true; }
      sendJson(res, 200, await ask(q)); return true;
    }
    if (path === '/api/dd') { sendJson(res, 200, await dueDiligence(url.searchParams.get('q') ?? '')); return true; }
    if (path === '/api/why') { sendJson(res, 200, await whyMoved(url.searchParams.get('q') ?? '')); return true; }
    if (path === '/api/scout') { sendJson(res, 200, await poolScout()); return true; }
    if (path === '/api/gainers') { sendJson(res, 200, await gainers()); return true; }
    if (path === '/api/trending') { sendJson(res, 200, await trendingNow()); return true; }
    if (path === '/api/categories') { sendJson(res, 200, await categoryMomentum()); return true; }
    if (path === '/api/price-check') {
      const q = url.searchParams.get('q') ?? '';
      const quote = Number(url.searchParams.get('quote'));
      if (!q || !isFinite(quote)) { sendJson(res, 400, { error: 'q and numeric quote required' }); return true; }
      sendJson(res, 200, await priceCheck(q, quote)); return true;
    }
    if (path === '/api/markets') {
      const m = await cg.markets(100);
      sendJson(res, 200, { rows: m.data, source: m.source, fetchedAt: m.fetchedAt, stale: m.stale }); return true;
    }
    if (path === '/api/chart') {
      const id = url.searchParams.get('id') ?? '';
      const c = await cg.marketChart(id, Number(url.searchParams.get('days') ?? 30));
      sendJson(res, 200, { prices: ((c.data as { prices?: [number, number][] })?.prices ?? []), source: c.source, fetchedAt: c.fetchedAt, stale: c.stale }); return true;
    }
    if (path === '/api/wallet') {
      const addr = url.searchParams.get('address') ?? '';
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr)) { sendJson(res, 400, { error: 'valid Solana address required' }); return true; }
      const h = await walletHoldings(addr);
      sendJson(res, 200, {
        kind: 'wallet', title: `Wallet ${addr.slice(0, 6)}…${addr.slice(-4)}`,
        verdict: `Priced total ≈ $${h.totalUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })} across SOL + ${h.holdings.length} token account(s). Read-only: nothing was signed.`,
        facts: holdingsFacts(h),
        sources: [{ label: 'Solana public RPC getTokenAccountsByOwner + CoinGecko /simple/token_price/solana', fetchedAt: new Date().toISOString(), stale: false }],
        data: h,
      }); return true;
    }
    // Solana Actions metadata (Blink-ready discovery; read-only, no tx built)
    if (path === '/actions.json' || path === '/api/actions-json') {
      sendJson(res, 200, { rules: [{ pathPattern: '/api/actions/price-check*', apiPath: '/api/actions/price-check*' }] }); return true;
    }
    if (path === '/api/actions/price-check') {
      sendJson(res, 200, {
        type: 'action',
        title: 'LongTail Scout — swap price check',
        description: 'Compare a swap quote against CoinGecko market price before you sign. Read-only analysis; this action never builds a transaction.',
        label: 'Check quote',
        links: { actions: [{ label: 'Check quote', href: '/api/price-check?q={token}&quote={quote}', parameters: [{ name: 'token', label: 'Token (ticker or Solana address)', required: true }, { name: 'quote', label: 'Quoted price in USD', required: true, type: 'number' }] }] },
      }); return true;
    }
    return false;
  } catch (e) {
    sendJson(res, 502, { error: (e as Error).message });
    return true;
  }
}
