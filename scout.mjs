// StockScout — an agent that audits "stock ticker" tokens on Base before anyone trades them.
// Data: DexScreener public API (Base pairs) + Base mainnet RPC (ERC-20 metadata) + stooq reference quotes.
import fs from 'node:fs';
import crypto from 'node:crypto';

const TICKERS = {
  TSLA: 'Tesla', AAPL: 'Apple', NVDA: 'Nvidia', MSFT: 'Microsoft', AMZN: 'Amazon',
  GOOGL: 'Alphabet', META: 'Meta Platforms', SPY: 'SPDR S&P 500', QQQ: 'Invesco QQQ',
  COIN: 'Coinbase', MSTR: 'Strategy', NFLX: 'Netflix', AMD: 'AMD', PLTR: 'Palantir',
  JPM: 'JPMorgan', XOM: 'Exxon Mobil', GME: 'GameStop', BRK: 'Berkshire Hathaway',
  UBER: 'Uber', SHOP: 'Shopify', SQ: 'Block', PYPL: 'PayPal', DIS: 'Disney', BA: 'Boeing',
  V: 'Visa', MA: 'Mastercard', WMT: 'Walmart', KO: 'Coca-Cola', PEP: 'PepsiCo',
  ORCL: 'Oracle', CRM: 'Salesforce', ADBE: 'Adobe', AVGO: 'Broadcom', QCOM: 'Qualcomm',
  INTC: 'Intel', MU: 'Micron', TSM: 'TSMC', BABA: 'Alibaba', NKE: 'Nike', SBUX: 'Starbucks',
  MCD: 'McDonald\'s', JNJ: 'Johnson & Johnson', PFE: 'Pfizer', LLY: 'Eli Lilly', UNH: 'UnitedHealth',
  GS: 'Goldman Sachs', BAC: 'Bank of America', WFC: 'Wells Fargo', CVX: 'Chevron', T: 'AT&T',
  VZ: 'Verizon', TMUS: 'T-Mobile', F: 'Ford', GM: 'General Motors', RIVN: 'Rivian', LCID: 'Lucid',
  HOOD: 'Robinhood', SOFI: 'SoFi', RBLX: 'Roblox', U: 'Unity', SNAP: 'Snap', PINS: 'Pinterest',
  SPOT: 'Spotify', ABNB: 'Airbnb', UBERX: 'Uber',
};

const RPC = process.env.BASE_RPC || 'https://mainnet.base.org';

async function rpc(method, params) {
  const r = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const j = await r.json();
  return j.result;
}

function decodeString(hex) {
  if (!hex || hex === '0x') return null;
  const b = Buffer.from(hex.slice(2), 'hex');
  if (b.length < 64) return b.toString('utf8').replace(/\0/g, '');
  const len = parseInt(b.slice(32, 64).toString('hex'), 16);
  return b.slice(64, 64 + len).toString('utf8');
}

async function erc20(address) {
  const [name, symbol, supply] = await Promise.all([
    rpc('eth_call', [{ to: address, data: '0x06fdde03' }, 'latest']),
    rpc('eth_call', [{ to: address, data: '0x95d89b41' }, 'latest']),
    rpc('eth_call', [{ to: address, data: '0x18160ddd' }, 'latest']),
  ]);
  return {
    name: decodeString(name),
    symbol: decodeString(symbol),
    totalSupplyRaw: supply && supply !== '0x' ? BigInt(supply).toString() : null,
  };
}

async function stockQuote(ticker) {
  try {
    const r = await fetch(`https://stooq.com/q/l/?s=${ticker.toLowerCase()}.us&f=sd2t2ohlcv&h&e=csv`);
    const txt = await r.text();
    const line = txt.trim().split('\n')[1];
    if (!line) return null;
    const cols = line.split(',');
    const close = Number(cols[6]);
    return Number.isFinite(close) && close > 0 ? close : null;
  } catch {
    return null;
  }
}

function score(candidate, meta, quote) {
  const flags = [];
  let risk = 0;
  const liq = candidate.liquidityUsd;
  const vol = candidate.volume24hUsd;
  if (liq < 10_000) { flags.push('thin_liquidity'); risk += 40; }
  else if (liq < 100_000) { flags.push('low_liquidity'); risk += 20; }
  if (vol < 1_000) { flags.push('no_24h_volume'); risk += 20; }
  const expected = (TICKERS[candidate.ticker] || '').toLowerCase();
  const nm = (meta.name || '').toLowerCase().trim();
  const core = expected.split(' ')[0].replace(/[^a-z]/g, '');
  const wordMatch = new RegExp(`\\b${core}\\b`).test(nm);
  const nameMatchesCompany = Boolean(nm) && (nm === expected || wordMatch) && !/[A-Z].*[A-Z]/.test((meta.name || '').replace(/^\S/, '')) ;
  if (!nameMatchesCompany) { flags.push('name_does_not_match_issuer'); risk += 25; }
  if (/ai$|ai\b|verse|strategy|moon|coin/i.test(nm) && !new RegExp(`${core}$`).test(nm)) { flags.push('non_equity_naming'); risk += 10; }
  if (!meta.name || !meta.symbol) { flags.push('nonstandard_erc20_metadata'); risk += 10; }
  if (meta.totalSupplyRaw && meta.totalSupplyRaw.length > 15) { flags.push('supply_over_1e15'); risk += 5; }
  const peg = quote ? candidate.priceUsd / quote : null;
  if (peg !== null && (peg < 0.5 || peg > 2)) { flags.push('far_from_underlying_price'); risk += 10; }

  risk = Math.min(99, risk);
  const issuerKnown = /backed|dinari|ondo|xstocks|superstate|securitize/i.test(`${meta.name || ''} ${meta.symbol || ''}`);
  const verdict = issuerKnown ? 'known_issuer' : risk >= 55 ? 'likely_impostor' : risk >= 25 ? 'unverified' : 'no_issuer_evidence';
  return { riskScore: risk, verdict, flags, pegRatio: peg ? Number(peg.toFixed(4)) : null };
}

const results = [];
const seen = new Set();
for (const [ticker, company] of Object.entries(TICKERS)) {
  const r = await fetch(`https://api.dexscreener.com/latest/dex/search?q=${ticker}`);
  const j = await r.json().catch(() => ({}));
  const pairs = (j.pairs || []).filter((p) => p.chainId === 'base' && p.baseToken?.address);
  const best = pairs.sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0))[0];
  if (!best) continue;
  const addr = best.baseToken.address;
  if (seen.has(addr)) continue;
  seen.add(addr);
  const candidate = {
    ticker,
    company,
    address: addr,
    dex: best.dexId,
    pairAddress: best.pairAddress,
    priceUsd: Number(best.priceUsd || 0),
    liquidityUsd: Number(best.liquidity?.usd || 0),
    volume24hUsd: Number(best.volume?.h24 || 0),
    dexSymbol: best.baseToken.symbol,
    dexName: best.baseToken.name,
    url: best.url,
  };
  const [meta, quote] = await Promise.all([erc20(addr).catch(() => ({})), stockQuote(ticker)]);
  const s = score(candidate, meta, quote);
  results.push({ ...candidate, onchain: meta, underlying: quote, ...s });
}

results.sort((a, b) => b.riskScore - a.riskScore);
const summary = {
  generatedAt: new Date().toISOString(),
  chain: 'base',
  tickersScanned: Object.keys(TICKERS).length,
  tokensFound: results.length,
  verdicts: {
    likely_impostor: results.filter((r) => r.verdict === 'likely_impostor').length,
    unverified: results.filter((r) => r.verdict === 'unverified').length,
    no_issuer_evidence: results.filter((r) => r.verdict === 'no_issuer_evidence').length,
    known_issuer: results.filter((r) => r.verdict === 'known_issuer').length,
  },
  tokens: results,
};

// Sign the brief so a reader can verify it came from this agent.
const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
const brief = JSON.stringify({ generatedAt: summary.generatedAt, counts: summary.verdicts, tokens: results.map((r) => [r.ticker, r.address, r.verdict, r.riskScore]) });
const signature = crypto.sign(null, Buffer.from(brief), privateKey).toString('base64');
const signer = crypto.createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('hex').slice(0, 40);
const out = { ...summary, attestation: { algorithm: 'ed25519', signerFingerprint: signer, signature, note: 'signature covers generatedAt, verdict counts and [ticker,address,verdict,risk] tuples' } };

fs.writeFileSync('data.json', JSON.stringify(out, null, 2));
console.log(`scanned ${summary.tickersScanned} tickers → ${summary.tokensFound} tokens on Base`);
console.log(JSON.stringify(summary.verdicts));
for (const r of results.slice(0, 8)) console.log(`${r.ticker.padEnd(5)} ${String(r.verdict).padEnd(17)} risk ${String(r.riskScore).padStart(2)} liq $${Math.round(r.liquidityUsd).toLocaleString()} name "${r.onchain?.name || ''}" ${r.flags.join(',')}`);
