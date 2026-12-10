import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIntent } from '../src/agent.ts';
import { liquidityRisk, combineRisk, poolScoutScore, momentumScore } from '../src/scoring.ts';

test('intent: why-moved', () => {
  const i = parseIntent('why did bonk move?');
  assert.equal(i.kind, 'why-moved');
  assert.equal((i as { target: string }).target.toLowerCase(), 'bonk');
});

test('intent: due diligence by address', () => {
  const addr = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
  const i = parseIntent(`due diligence ${addr}`);
  assert.equal(i.kind, 'due-diligence');
  assert.equal((i as { target: string }).target, addr);
});

test('intent: compare', () => {
  const i = parseIntent('compare solana vs jupiter');
  assert.equal(i.kind, 'compare');
});

test('intent: pool scout and gainers', () => {
  assert.equal(parseIntent('scout new pools').kind, 'pool-scout');
  assert.equal(parseIntent('top gainers').kind, 'gainers');
  assert.equal(parseIntent('category momentum').kind, 'categories');
});

test('intent: price check with quote', () => {
  const i = parseIntent('price check bonk quote $0.00002');
  assert.equal(i.kind, 'price-check');
  assert.equal((i as { quoteUsd: number }).quoteUsd, 0.00002);
});

test('liquidity risk decreases with reserve', () => {
  assert.ok(liquidityRisk(2_000).score > liquidityRisk(5_000_000).score);
});

test('combineRisk stays in range', () => {
  const r = combineRisk([liquidityRisk(50_000)]);
  assert.ok(r.score >= 0 && r.score <= 100);
});

test('pool scout flags thin, high-FDV pools', () => {
  const bad = poolScoutScore({ reserveUsd: 2_000, fdvUsd: 5_000_000, ageHours: 1, txns24h: 5, volume24h: 9_000 });
  const good = poolScoutScore({ reserveUsd: 500_000, fdvUsd: 2_000_000, ageHours: 200, txns24h: 800, volume24h: 200_000 });
  assert.ok(bad.score < good.score);
  assert.ok(bad.flags.length >= 2);
});

test('momentum is bounded', () => {
  assert.ok(momentumScore(50, 80, 200) <= 100);
  assert.ok(momentumScore(-50, -80, -90) >= 0);
});
