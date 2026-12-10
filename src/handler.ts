// Shared API handler: used by the standalone Node server (server.ts), the
// Vercel serverless entry (api/[...path].js) and the Cloudflare Worker entry
// (worker.ts). Handles /health, /actions.json and every /api/* route.
import { ask, dueDiligence, whyMoved, poolScout, gainers, trendingNow, categoryMomentum, priceCheck } from './agent.ts';
import { walletHoldings, holdingsFacts } from './solana.ts';
import { cg } from './coingecko.ts';

export interface ApiResult { status: number; body: unknown }

// Platform-neutral core: returns null when the path is not an API route.
export async function handleApiRequest(method: string, url: URL, bodyText: string): Promise<ApiResult | null> {
  const path = url.pathname;
  try {
    if (path === '/health' || path === '/api/health') return { status: 200, body: { ok: true, service: 'longtail-scout', time: new Date().toISOString() } };

    if (path === '/api/ask' && method === 'POST') {
      let body: Record<string, unknown> = {};
      try { body = JSON.parse(bodyText || '{}'); } catch { body = {}; }
      const q = String(body.question ?? '').slice(0, 500);
      if (!q) return { status: 400, body: { error: 'question required' } };
      return { status: 200, body: await ask(q) };
    }
    if (path === '/api/dd') return { status: 200, body: await dueDiligence(url.searchParams.get('q') ?? '') };
    if (path === '/api/why') return { status: 200, body: await whyMoved(url.searchParams.get('q') ?? '') };
    if (path === '/api/scout') return { status: 200, body: await poolScout() };
    if (path === '/api/gainers') return { status: 200, body: await gainers() };
    if (path === '/api/trending') return { status: 200, body: await trendingNow() };
    if (path === '/api/categories') return { status: 200, body: await categoryMomentum() };
    if (path === '/api/price-check') {
      const q = url.searchParams.get('q') ?? '';
      const quote = Number(url.searchParams.get('quote'));
      if (!q || !isFinite(quote)) return { status: 400, body: { error: 'q and numeric quote required' } };
      return { status: 200, body: await priceCheck(q, quote) };
    }
    if (path === '/api/markets') {
      const m = await cg.markets(100);
      return { status: 200, body: { rows: m.data, source: m.source, fetchedAt: m.fetchedAt, stale: m.stale } };
    }
    if (path === '/api/chart') {
      const id = url.searchParams.get('id') ?? '';
      const c = await cg.marketChart(id, Number(url.searchParams.get('days') ?? 30));
      return { status: 200, body: { prices: ((c.data as { prices?: [number, number][] })?.prices ?? []), source: c.source, fetchedAt: c.fetchedAt, stale: c.stale } };
    }
    if (path === '/api/wallet') {
      const addr = url.searchParams.get('address') ?? '';
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr)) return { status: 400, body: { error: 'valid Solana address required' } };
      const h = await walletHoldings(addr);
      return {
        status: 200,
        body: {
          kind: 'wallet', title: `Wallet ${addr.slice(0, 6)}…${addr.slice(-4)}`,
          verdict: `Priced total ≈ $${h.totalUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })} across SOL + ${h.holdings.length} token account(s). Read-only: nothing was signed.`,
          facts: holdingsFacts(h),
          sources: [{ label: 'Solana public RPC getTokenAccountsByOwner + CoinGecko /simple/token_price/solana', fetchedAt: new Date().toISOString(), stale: false }],
          data: h,
        },
      };
    }
    // Solana Actions metadata (Blink-ready discovery; read-only, no tx built)
    if (path === '/actions.json' || path === '/api/actions-json') {
      return { status: 200, body: { rules: [{ pathPattern: '/api/actions/price-check*', apiPath: '/api/actions/price-check*' }] } };
    }
    if (path === '/api/actions/price-check') {
      return {
        status: 200,
        body: {
          type: 'action',
          title: 'LongTail Scout — swap price check',
          description: 'Compare a swap quote against CoinGecko market price before you sign. Read-only analysis; this action never builds a transaction.',
          label: 'Check quote',
          links: { actions: [{ label: 'Check quote', href: '/api/price-check?q={token}&quote={quote}', parameters: [{ name: 'token', label: 'Token (ticker or Solana address)', required: true }, { name: 'quote', label: 'Quoted price in USD', required: true, type: 'number' }] }] },
        },
      };
    }
    return null;
  } catch (e) {
    return { status: 502, body: { error: (e as Error).message } };
  }
}

type Req = import('node:http').IncomingMessage;
type Res = import('node:http').ServerResponse;

// Node wrapper used by server.ts and the Vercel bundle.
export async function handleApi(req: Req, res: Res): Promise<boolean> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  let bodyText = '';
  if (req.method === 'POST') {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    bodyText = Buffer.concat(chunks).toString('utf8');
  }
  const result = await handleApiRequest(req.method ?? 'GET', url, bodyText);
  if (!result) return false;
  res.writeHead(result.status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(result.body));
  return true;
}
