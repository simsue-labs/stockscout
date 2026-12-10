// Quick probe: what stock-symbol tokens exist on Base according to DexScreener.
const TICKERS = ['TSLA','AAPL','NVDA','MSFT','AMZN','GOOGL','META','SPY','QQQ','COIN','MSTR','NFLX','AMD','PLTR','BRK','JPM','XOM','GME'];
const out = [];
for (const t of TICKERS) {
  const r = await fetch(`https://api.dexscreener.com/latest/dex/search?q=${t}`);
  const j = await r.json();
  const pairs = (j.pairs || []).filter((p) => p.chainId === 'base');
  for (const p of pairs) {
    out.push({
      q: t,
      sym: p.baseToken.symbol,
      name: p.baseToken.name,
      addr: p.baseToken.address,
      dex: p.dexId,
      liq: Number(p.liquidity?.usd || 0),
      vol24: Number(p.volume?.h24 || 0),
      price: p.priceUsd,
    });
  }
}
out.sort((a, b) => b.liq - a.liq);
const seen = new Set();
for (const x of out) {
  if (seen.has(x.addr)) continue;
  seen.add(x.addr);
  if (x.liq < 500) continue;
  console.log([x.q, x.sym, x.name, x.addr, x.dex, Math.round(x.liq), Math.round(x.vol24), x.price].join(' | '));
}
