// Vercel serverless entry. All /api/* routes delegate to the shared handler
// (source: src/handler.ts, bundled to _handler.mjs with esbuild).
import { handleApi } from './_handler.mjs';

export default async function handler(req, res) {
  const handled = await handleApi(req, res);
  if (!handled) {
    res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'not found' }));
  }
}
