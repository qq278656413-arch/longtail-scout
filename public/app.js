// LongTail Scout web UI. Talks to the local JSON API; renders grounded answers
// with source citations, risk meters and a canvas price chart.
const $ = (s) => document.querySelector(s);
const fmt = (n) => n == null || !isFinite(n) ? '—' : Math.abs(n) >= 1e9 ? (n/1e9).toFixed(2)+'B' : Math.abs(n) >= 1e6 ? (n/1e6).toFixed(2)+'M' : Math.abs(n) >= 1e3 ? (n/1e3).toFixed(1)+'k' : n.toFixed(2);
const price = (n) => n == null || !isFinite(n) ? '—' : n >= 100 ? '$'+n.toLocaleString('en-US',{maximumFractionDigits:2}) : n >= 1 ? '$'+n.toFixed(3) : n >= .01 ? '$'+n.toFixed(4) : '$'+n.toPrecision(3);
const pct = (n) => n == null || !isFinite(n) ? '—' : (n >= 0 ? '+' : '') + n.toFixed(1) + '%';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

let watchlist = JSON.parse(localStorage.getItem('lts_watch') ?? '[]');
let lastMarket = [];

function riskBadge(score) {
  if (score == null) return '';
  const cls = score < 50 ? 'risk-low' : score < 70 ? 'risk-mid' : 'risk-high';
  return `<span class="badge ${cls}">Risk ${score}/100</span>`;
}

function renderAnswer(a) {
  const box = $('#answer');
  box.classList.remove('hidden');
  const risk = a.data?.risk?.score;
  let meters = '';
  if (a.data?.components?.length) {
    meters = `<div class="meters">${a.data.components.map(c => `
      <div class="meter"><strong>${esc(c.name)}</strong> · ${Math.round(c.score)}
      <div class="bar"><div class="fill" style="width:${Math.round(c.score)}%"></div></div>
      <small>${esc(c.detail)}</small></div>`).join('')}</div>`;
  }
  box.innerHTML = `
    <h2>${esc(a.title)}${riskBadge(risk)}</h2>
    <div class="verdict">${esc(a.verdict)}</div>
    ${meters}
    <ul class="facts">${(a.facts ?? []).map(f => `<li>${esc(f)}</li>`).join('')}</ul>
    ${a.data?.chart?.length ? '<canvas class="chart" id="priceChart" width="1000" height="150"></canvas>' : ''}
    <div class="sources">Sources: ${(a.sources ?? []).map(s => `<span class="${s.stale ? 'stale' : ''}">${esc(s.label)} @ ${esc(s.fetchedAt.slice(11,19))}Z${s.stale ? ' (stale snapshot)' : ''}</span>`).join(' · ')}</div>`;
  if (a.data?.chart?.length) drawChart(a.data.chart);
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function drawChart(prices) {
  const cv = $('#priceChart'); if (!cv) return;
  const ctx = cv.getContext('2d');
  const w = cv.width, h = cv.height, pad = 12;
  const min = Math.min(...prices), max = Math.max(...prices), span = max - min || 1;
  ctx.strokeStyle = '#14f195'; ctx.lineWidth = 2; ctx.beginPath();
  prices.forEach((p, i) => {
    const x = pad + (i / (prices.length - 1)) * (w - pad * 2);
    const y = h - pad - ((p - min) / span) * (h - pad * 2);
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.fillStyle = '#93a0c4'; ctx.font = '13px sans-serif';
  ctx.fillText('30d price (CoinGecko market_chart)  min ' + price(min) + '  max ' + price(max), pad, 16);
}

async function ask(q) {
  const box = $('#answer');
  box.classList.remove('hidden');
  box.innerHTML = '<p class="loading">Fetching CoinGecko data and reasoning over it…</p>';
  try {
    const r = await fetch('/api/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: q }) });
    const a = await r.json();
    if (a.error) throw new Error(a.error);
    renderAnswer(a);
  } catch (e) {
    box.innerHTML = `<p class="loading">Request failed: ${esc(e.message)}. The agent retries with backoff and falls back to a dated snapshot — try again in a few seconds.</p>`;
  }
}

$('#askForm').addEventListener('submit', (e) => { e.preventDefault(); const q = $('#askInput').value.trim(); if (q) ask(q); });
document.querySelectorAll('.chips button').forEach(b => b.addEventListener('click', () => { $('#askInput').value = b.dataset.q; ask(b.dataset.q); }));

$('#checkForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const target = $('#checkTarget').value.trim(), quote = $('#checkQuote').value;
  const out = $('#checkResult');
  out.innerHTML = '<p class="loading">Checking against CoinGecko market price…</p>';
  try {
    const r = await fetch(`/api/price-check?q=${encodeURIComponent(target)}&quote=${encodeURIComponent(quote)}`);
    const a = await r.json();
    if (a.error) throw new Error(a.error);
    out.innerHTML = `<div class="verdict" style="margin-top:10px">${esc(a.verdict)}</div><ul class="facts">${a.facts.map(f => `<li>${esc(f)}</li>`).join('')}</ul>`;
  } catch (err) { out.innerHTML = `<p class="loading">${esc(err.message)}</p>`; }
});

function renderWatchlist() {
  const el = $('#watchlist');
  if (!watchlist.length) { el.innerHTML = '<p class="hint">No watched coins yet — star one on the board.</p>'; return; }
  el.innerHTML = watchlist.map(id => {
    const row = lastMarket.find(r => r.id === id);
    return `<div class="watchitem"><span>${esc(row?.name ?? id)}</span><span class="${(row?.price_change_percentage_1h_in_currency ?? 0) >= 0 ? 'pos' : 'neg'}">1h ${pct(row?.price_change_percentage_1h_in_currency)}</span></div>`;
  }).join('');
}

function checkAlerts() {
  const box = $('#alerts');
  for (const id of watchlist) {
    const row = lastMarket.find(r => r.id === id);
    const c1 = row?.price_change_percentage_1h_in_currency;
    if (row && c1 != null && Math.abs(c1) >= 5) {
      const div = document.createElement('div');
      div.className = 'alert';
      div.textContent = `⚠ ${row.name} moved ${pct(c1)} in 1h (24h ${pct(row.price_change_percentage_24h_in_currency)}). Ask "why did ${row.symbol} move?" for the grounded breakdown.`;
      box.prepend(div);
    }
  }
}

async function loadMarket() {
  try {
    const r = await fetch('/api/markets');
    const j = await r.json();
    lastMarket = j.rows ?? [];
    $('#marketMeta').textContent = `${j.source} · ${j.fetchedAt.slice(11,19)}Z${j.stale ? ' · stale snapshot' : ''}`;
    const tb = $('#marketTable tbody');
    tb.innerHTML = lastMarket.slice(0, 30).map((row, i) => `
      <tr><td>${i + 1}</td><td><strong>${esc(row.name)}</strong> <span style="color:var(--muted)">${esc(String(row.symbol).toUpperCase())}</span></td>
      <td>${price(row.current_price)}</td>
      <td class="${row.price_change_percentage_1h_in_currency >= 0 ? 'pos' : 'neg'}">${pct(row.price_change_percentage_1h_in_currency)}</td>
      <td class="${row.price_change_percentage_24h_in_currency >= 0 ? 'pos' : 'neg'}">${pct(row.price_change_percentage_24h_in_currency)}</td>
      <td class="${row.price_change_percentage_7d_in_currency >= 0 ? 'pos' : 'neg'}">${pct(row.price_change_percentage_7d_in_currency)}</td>
      <td>$${fmt(row.market_cap)}</td>
      <td><button class="star ${watchlist.includes(row.id) ? 'on' : ''}" data-id="${esc(row.id)}" title="Watch">★</button></td></tr>`).join('');
    tb.querySelectorAll('.star').forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.id;
      watchlist = watchlist.includes(id) ? watchlist.filter(x => x !== id) : [...watchlist, id];
      localStorage.setItem('lts_watch', JSON.stringify(watchlist));
      b.classList.toggle('on');
      renderWatchlist();
    }));
    renderWatchlist();
    checkAlerts();
  } catch (e) {
    $('#marketMeta').textContent = 'market load failed: ' + e.message;
  }
}

$('#connectBtn').addEventListener('click', async () => {
  const provider = window.solana;
  const box = $('#answer');
  box.classList.remove('hidden');
  if (!provider?.isPhantom && !provider) {
    box.innerHTML = '<h2>No Solana wallet detected</h2><div class="verdict">Install Phantom or Solflare to connect read-only — or paste any public address below. The agent never asks for keys or signatures.</div><form id="addrForm" class="askbar"><input id="addrInput" placeholder="Paste a Solana address…" /><button class="btn primary">Analyze wallet</button></form>';
    $('#addrForm').addEventListener('submit', (e) => { e.preventDefault(); analyzeWallet($('#addrInput').value.trim()); });
    return;
  }
  try {
    const resp = await provider.connect({ onlyIfTrusted: false });
    analyzeWallet(resp.publicKey.toString());
  } catch {
    box.innerHTML = '<p class="loading">Wallet connection declined. You can still paste a public address via the Ask box: “wallet &lt;address&gt;” is not needed — use the connect button again or ask for due diligence on any token address.</p>';
  }
});

async function analyzeWallet(address) {
  const box = $('#answer');
  box.classList.remove('hidden');
  box.innerHTML = '<p class="loading">Reading wallet via Solana RPC and pricing holdings with CoinGecko…</p>';
  try {
    const r = await fetch(`/api/wallet?address=${encodeURIComponent(address)}`);
    const a = await r.json();
    if (a.error) throw new Error(a.error);
    renderAnswer(a);
  } catch (e) { box.innerHTML = `<p class="loading">${esc(e.message)}</p>`; }
}

loadMarket();
setInterval(loadMarket, 60_000);
