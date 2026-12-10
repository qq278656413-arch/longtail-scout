// CLI mirror of the web agent. Usage:
//   npm run cli -- ask "why did bonk move?"
//   npm run cli -- dd <ticker|name|solana-address>
//   npm run cli -- why <ticker> | scout | gainers | trending | categories
//   npm run cli -- check <ticker|address> <quoteUsd>
//   npm run cli -- wallet <solana-address>
//   npm run cli -- watch <ticker> [thresholdPct]   (polls, prints alerts)
import { ask, dueDiligence, whyMoved, poolScout, gainers, trendingNow, categoryMomentum, priceCheck, type Analysis } from './agent.ts';
import { walletHoldings, holdingsFacts } from './solana.ts';
import { cg } from './coingecko.ts';

function print(a: Analysis) {
  console.log(`\n# ${a.title}\n`);
  console.log(a.verdict + '\n');
  for (const f of a.facts) console.log(`- ${f}`);
  console.log('\nSources (CoinGecko):');
  for (const s of a.sources) console.log(`  · ${s.label} @ ${s.fetchedAt}${s.stale ? ' [stale snapshot]' : ''}`);
  console.log('\nData by CoinGecko. Not financial advice.');
}

const [cmd, ...rest] = process.argv.slice(2);
const arg = rest.join(' ');

try {
  switch (cmd) {
    case 'ask': print(await ask(arg)); break;
    case 'dd': print(await dueDiligence(arg)); break;
    case 'why': print(await whyMoved(arg)); break;
    case 'scout': print(await poolScout()); break;
    case 'gainers': print(await gainers()); break;
    case 'trending': print(await trendingNow()); break;
    case 'categories': print(await categoryMomentum()); break;
    case 'check': {
      const [target, quote] = rest;
      print(await priceCheck(target, Number(quote)));
      break;
    }
    case 'wallet': {
      const h = await walletHoldings(rest[0]);
      print({
        kind: 'wallet', title: `Wallet ${rest[0].slice(0, 6)}…${rest[0].slice(-4)}`,
        verdict: `Priced total ≈ $${h.totalUsd.toFixed(2)}. Read-only.`,
        facts: holdingsFacts(h),
        sources: [{ label: 'Solana RPC + CoinGecko /simple/token_price/solana', fetchedAt: new Date().toISOString(), stale: false }],
      });
      break;
    }
    case 'watch': {
      const target = rest[0];
      const threshold = Number(rest[1] ?? 5);
      console.log(`Watching ${target}; alert on |1h move| >= ${threshold}%. Ctrl+C to stop.`);
      let last = 0;
      for (;;) {
        const a = await whyMoved(target);
        const d = a.data as { c1?: number; c24?: number };
        const c1 = d.c1 ?? 0;
        if (Math.abs(c1) >= threshold && c1 !== last) {
          console.log(`\n[ALERT ${new Date().toISOString()}] ${a.verdict}`);
          last = c1;
        } else {
          console.log(`[${new Date().toISOString()}] ${target} 1h ${c1.toFixed(2)}% 24h ${(d.c24 ?? 0).toFixed(2)}%`);
        }
        await new Promise((r) => setTimeout(r, 60_000));
      }
    }
    default:
      console.log('Usage: npm run cli -- <ask|dd|why|scout|gainers|trending|categories|check|wallet|watch> [args]');
      console.log('Example: npm run cli -- ask "why did bonk move?"');
  }
} catch (e) {
  console.error('Error:', (e as Error).message);
  console.error('Tip: set OFFLINE=1 to run against the bundled snapshot, or COINGECKO_API_KEY for higher limits.');
  process.exit(1);
}
void cg;
