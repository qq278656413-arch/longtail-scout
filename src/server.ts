// LongTail Scout server: zero-dependency Node HTTP server.
// Serves the web UI and a JSON API over the agent. PORT env respected (Render/Fly).
// API routes live in handler.ts (shared with the Vercel serverless entry).
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi } from './handler.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT ?? 8787);

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

const server = createServer(async (req, res) => {
  if (await handleApi(req, res)) return;
  const url = new URL(req.url ?? '/', 'http://localhost');
  const path = url.pathname;
  const file = path === '/' ? 'index.html' : path.replace(/^\//, '');
  const full = join(root, 'public', file);
  if (!full.startsWith(join(root, 'public')) || !existsSync(full)) {
    res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'not found' }));
    return;
  }
  res.writeHead(200, { 'content-type': MIME[extname(full)] ?? 'application/octet-stream' });
  res.end(readFileSync(full));
});

server.listen(PORT, () => {
  console.log(`LongTail Scout listening on http://localhost:${PORT}`);
  console.log(process.env.COINGECKO_API_KEY ? 'CoinGecko: Analyst/Pro key configured.' : 'CoinGecko: public endpoints (set COINGECKO_API_KEY for Analyst limits).');
});
