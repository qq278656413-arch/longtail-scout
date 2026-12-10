// Cloudflare Worker entry: API routes via the shared handler core, static UI
// via Workers Assets (public/). The CoinGecko key arrives as a Worker secret
// (COINGECKO_API_KEY) and is injected per request.
import { handleApiRequest } from './handler.ts';
import { configureCoinGecko } from './coingecko.ts';

interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> };
  COINGECKO_API_KEY?: string;
  COINGECKO_DEMO_KEY?: string;
  OFFLINE?: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    configureCoinGecko({
      apiKey: env.COINGECKO_API_KEY ?? '',
      demoKey: env.COINGECKO_DEMO_KEY ?? '',
      offline: env.OFFLINE === '1',
    });
    const url = new URL(request.url);
    const bodyText = request.method === 'POST' ? await request.text() : '';
    const result = await handleApiRequest(request.method, url, bodyText);
    if (result) {
      return new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
      });
    }
    return env.ASSETS.fetch(request);
  },
};
