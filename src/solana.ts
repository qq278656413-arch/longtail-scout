// Solana read-only integration: public JSON-RPC for wallet holdings.
// No signing, no transactions — the agent never moves funds.
import { cg, hasApiKey } from './coingecko.ts';
import { fmt, fmtPrice, pct } from './scoring.ts';

// Public RPC endpoints tried in order (some block datacenter egress IPs).
const RPC_ENDPOINTS = [
  process.env.SOLANA_RPC_URL,
  'https://solana-rpc.publicnode.com',
  'https://api.mainnet-beta.solana.com',
].filter((x): x is string => Boolean(x));
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const WSOL = 'So11111111111111111111111111111111111111112';

async function rpc(method: string, params: unknown[]): Promise<unknown> {
  let lastErr: Error | null = null;
  for (const endpoint of RPC_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
      const j = (await res.json()) as { result?: unknown; error?: { message?: string } };
      if (j.error) throw new Error(`Solana RPC: ${j.error.message ?? 'error'}`);
      return j.result;
    } catch (e) {
      lastErr = e as Error;
    }
  }
  throw lastErr ?? new Error('Solana RPC unavailable');
}

export interface Holding { mint: string; amount: number; priceUsd: number | null; valueUsd: number | null; change24h: number | null }

export async function walletHoldings(owner: string): Promise<{ sol: number; holdings: Holding[]; totalUsd: number; notes: string[] }> {
  const notes: string[] = [];
  const bal = (await rpc('getBalance', [owner])) as { value: number };
  const sol = bal.value / 1e9;
  const mints = new Map<string, number>();
  for (const program of [TOKEN_PROGRAM, TOKEN_2022]) {
    try {
      const r = (await rpc('getTokenAccountsByOwner', [owner, { programId: program }, { encoding: 'jsonParsed' }])) as {
        value: { account: { data: { parsed: { info: { mint: string; tokenAmount: { uiAmount: number | null } } } } } }[];
      };
      for (const a of r.value ?? []) {
        const info = a.account.data.parsed.info;
        const amt = info.tokenAmount.uiAmount ?? 0;
        if (amt > 0) mints.set(info.mint, (mints.get(info.mint) ?? 0) + amt);
      }
    } catch {
      notes.push(`Token program ${program.slice(0, 6)}… query failed (RPC limit) — holdings may be partial.`);
    }
  }
  const addresses = [...mints.keys()];
  const priceMap = new Map<string, { usd: number; chg: number | null }>();
  // CoinGecko's public tier allows 1 contract address per token_price call;
  // keyed (Analyst/Pro) plans allow batches. Chunk accordingly.
  const chunkSize = hasApiKey() ? 50 : 1;
  for (let i = 0; i < addresses.length; i += chunkSize) {
    const chunk = addresses.slice(i, i + chunkSize);
    if (i > 0 && chunkSize === 1) await new Promise((r) => setTimeout(r, 400));
    try {
      const p = await cg.solanaTokenPrices(chunk);
      const data = p.data as Record<string, Record<string, unknown>>;
      for (const [addr, row] of Object.entries(data ?? {})) {
        priceMap.set(addr, { usd: Number(row.usd), chg: row.usd_24h_change != null ? Number(row.usd_24h_change) : null });
      }
    } catch {
      notes.push('CoinGecko token-price batch failed — some holdings unpriced.');
    }
  }
  let solPrice: number | null = null;
  try {
    const sp = await cg.simplePrice(['solana']);
    solPrice = Number(((sp.data as Record<string, Record<string, unknown>>)?.solana)?.usd) || null;
  } catch { /* optional */ }
  const holdings: Holding[] = addresses.map((mint) => {
    const amount = mints.get(mint) ?? 0;
    const pr = mint === WSOL && solPrice ? { usd: solPrice, chg: null } : priceMap.get(mint.toLowerCase()) ?? priceMap.get(mint);
    return { mint, amount, priceUsd: pr?.usd ?? null, valueUsd: pr ? amount * pr.usd : null, change24h: pr?.chg ?? null };
  }).sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0));
  const totalUsd = (solPrice ? sol * solPrice : 0) + holdings.reduce((a, h) => a + (h.valueUsd ?? 0), 0);
  return { sol, holdings, totalUsd, notes };
}

export function holdingsFacts(h: Awaited<ReturnType<typeof walletHoldings>>): string[] {
  const facts = [
    `SOL balance ${h.sol.toFixed(4)} SOL. Priced portfolio total ≈ $${fmt(h.totalUsd)} (CoinGecko prices).`,
    ...h.holdings.slice(0, 8).map((x) =>
      `${x.mint.slice(0, 6)}…${x.mint.slice(-4)}: ${x.amount.toLocaleString('en-US', { maximumFractionDigits: 4 })} tokens${x.priceUsd != null ? ` @ ${fmtPrice(x.priceUsd)} = $${fmt(x.valueUsd ?? NaN)} (${pct(x.change24h)} 24h)` : ' — no CoinGecko price (illiquid or unlisted; treat with caution)'}.`),
  ];
  const unpriced = h.holdings.filter((x) => x.priceUsd == null).length;
  if (unpriced) facts.push(`${unpriced} holding(s) have no CoinGecko price — long-tail tokens like these need a pool check (ask "due diligence <address>") before trusting any valuation.`);
  const biggest = h.holdings[0];
  if (biggest?.valueUsd && h.totalUsd > 0 && biggest.valueUsd / h.totalUsd > 0.5)
    facts.push(`Concentration flag: one token is ${((biggest.valueUsd / h.totalUsd) * 100).toFixed(0)}% of priced value.`);
  facts.push(...h.notes);
  return facts;
}
