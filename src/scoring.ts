// Explainable scoring: every component is a named, inspectable function of
// CoinGecko figures. No black box — the memo prints each component's inputs.

export interface RiskComponent {
  name: string;
  score: number; // 0 (safest) .. 100 (riskiest)
  weight: number;
  detail: string;
}

const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
const logScale = (v: number, lo: number, hi: number) =>
  clamp(((Math.log10(Math.max(v, 1)) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))) * 100);

export function liquidityRisk(reserveUsd: number | null): RiskComponent {
  if (reserveUsd == null) return { name: 'Liquidity depth', score: 70, weight: 0.25, detail: 'No pool reserve data — treated as thin.' };
  const s = 100 - logScale(reserveUsd, 1_000, 10_000_000);
  return { name: 'Liquidity depth', score: clamp(s), weight: 0.25, detail: `Top pool reserve $${fmt(reserveUsd)} (log scale $1k–$10M).` };
}

export function turnoverRisk(volume24h: number | null, mcap: number | null): RiskComponent {
  if (!volume24h || !mcap) return { name: 'Turnover (vol/mcap)', score: 60, weight: 0.15, detail: 'Missing volume or market cap.' };
  const t = volume24h / mcap;
  // Healthy band 0.05–0.5; too low = illiquid, too high = wash/churn risk.
  const s = t < 0.02 ? 85 : t < 0.05 ? 60 : t <= 0.5 ? 25 : t <= 1.5 ? 55 : 80;
  return { name: 'Turnover (vol/mcap)', score: s, weight: 0.15, detail: `24h volume is ${(t * 100).toFixed(1)}% of market cap.` };
}

export function volatilityRisk(prices: number[]): RiskComponent {
  if (prices.length < 10) return { name: 'Volatility (30d)', score: 60, weight: 0.2, detail: 'Not enough price history.' };
  const rets: number[] = [];
  for (let i = 1; i < prices.length; i++) if (prices[i - 1] > 0) rets.push(Math.log(prices[i] / prices[i - 1]));
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length);
  const dailySd = sd * Math.sqrt(Math.max(1, prices.length / 30));
  const s = clamp(dailySd * 400); // 25% daily sd -> 100
  return { name: 'Volatility (30d)', score: s, weight: 0.2, detail: `Daily return stdev ≈ ${(dailySd * 100).toFixed(1)}% over 30d.` };
}

export function athDrawdownRisk(changeFromAthPct: number | null): RiskComponent {
  if (changeFromAthPct == null) return { name: 'Drawdown from ATH', score: 55, weight: 0.15, detail: 'ATH data unavailable.' };
  const s = clamp(Math.abs(Math.min(changeFromAthPct, 0)) * 1.1);
  return { name: 'Drawdown from ATH', score: s, weight: 0.15, detail: `${changeFromAthPct.toFixed(1)}% from all-time high.` };
}

export function poolAgeRisk(ageDays: number | null): RiskComponent {
  if (ageDays == null) return { name: 'Pool age', score: 65, weight: 0.1, detail: 'Pool creation time unavailable.' };
  const s = ageDays < 1 ? 95 : ageDays < 7 ? 75 : ageDays < 30 ? 50 : ageDays < 180 ? 30 : 15;
  return { name: 'Pool age', score: s, weight: 0.1, detail: `Oldest tracked pool is ${ageDays.toFixed(1)} days old.` };
}

export function flowRisk(buys: number | null, sells: number | null): RiskComponent {
  if (buys == null || sells == null || buys + sells === 0)
    return { name: 'Buy/sell flow (24h)', score: 55, weight: 0.15, detail: 'No 24h transaction flow data.' };
  const buyShare = buys / (buys + sells);
  const s = clamp(Math.abs(buyShare - 0.5) * 160 + (buys + sells < 50 ? 25 : 0));
  return {
    name: 'Buy/sell flow (24h)',
    score: s,
    weight: 0.15,
    detail: `${buys} buys vs ${sells} sells (${(buyShare * 100).toFixed(0)}% buys).`,
  };
}

export function combineRisk(components: RiskComponent[]): { score: number; label: string } {
  const w = components.reduce((a, c) => a + c.weight, 0);
  const score = Math.round(components.reduce((a, c) => a + c.score * c.weight, 0) / w);
  const label = score < 30 ? 'Lower risk' : score < 50 ? 'Moderate risk' : score < 70 ? 'Elevated risk' : 'High risk';
  return { score, label };
}

export function momentumScore(change1h: number, change24h: number, change7d: number): number {
  const raw = 0.2 * clamp(change1h * 4, -40, 40) + 0.45 * clamp(change24h * 2, -50, 50) + 0.35 * clamp(change7d, -60, 60);
  return Math.round(clamp(50 + raw / 2));
}

export function poolScoutScore(p: {
  reserveUsd: number;
  fdvUsd: number | null;
  ageHours: number;
  txns24h: number;
  volume24h: number;
}): { score: number; flags: string[] } {
  const flags: string[] = [];
  let s = 50;
  s += logScale(p.reserveUsd, 1_000, 1_000_000) * 0.25 - 12.5;
  if (p.reserveUsd < 5_000) flags.push('thin liquidity (<$5k reserve)');
  if (p.fdvUsd && p.reserveUsd > 0) {
    const ratio = p.fdvUsd / p.reserveUsd;
    if (ratio > 50) { s -= 18; flags.push(`FDV/reserve ${ratio.toFixed(0)}× — exit liquidity is a sliver of valuation`); }
    else if (ratio > 20) { s -= 8; flags.push(`FDV/reserve ${ratio.toFixed(0)}×`); }
  }
  if (p.ageHours < 2) { s -= 12; flags.push('pool <2h old'); }
  else if (p.ageHours > 72) s += 6;
  if (p.txns24h < 20) { s -= 10; flags.push('very few trades in 24h'); }
  else if (p.txns24h > 300) s += 8;
  if (p.reserveUsd > 0 && p.volume24h / p.reserveUsd > 3) { s -= 8; flags.push('volume >3× reserve — churn/wash pattern'); }
  return { score: Math.round(clamp(s)), flags };
}

export function fmt(n: number): string {
  if (!isFinite(n)) return '—';
  if (Math.abs(n) >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (Math.abs(n) >= 1e3) return (n / 1e3).toFixed(1) + 'k';
  return n.toFixed(Math.abs(n) < 1 ? 4 : 2);
}

export function fmtPrice(n: number): string {
  if (!isFinite(n)) return '—';
  if (n >= 100) return '$' + n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (n >= 1) return '$' + n.toFixed(3);
  if (n >= 0.01) return '$' + n.toFixed(4);
  return '$' + n.toPrecision(3);
}

export function pct(n: number | null | undefined): string {
  if (n == null || !isFinite(n)) return '—';
  return (n >= 0 ? '+' : '') + n.toFixed(1) + '%';
}
