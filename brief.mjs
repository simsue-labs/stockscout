// Writes a human-readable daily brief from data.json and reports what changed since the last run.
import fs from 'node:fs';

const data = JSON.parse(fs.readFileSync('data.json', 'utf8'));
const prev = fs.existsSync('data.prev.json') ? JSON.parse(fs.readFileSync('data.prev.json', 'utf8')) : null;

const byAddr = new Map((prev?.tokens || []).map((t) => [t.address, t]));
const changes = [];
for (const t of data.tokens) {
  const p = byAddr.get(t.address);
  if (!p) { changes.push(`NEW  ${t.ticker} ${t.address.slice(0, 10)}… → ${t.verdict} (risk ${t.riskScore})`); continue; }
  if (p.verdict !== t.verdict || p.riskScore !== t.riskScore) {
    changes.push(`CHANGED  ${t.ticker} ${p.verdict} ${p.riskScore} → ${t.verdict} ${t.riskScore}`);
  }
}
for (const p of prev?.tokens || []) {
  if (!data.tokens.some((t) => t.address === p.address)) changes.push(`GONE  ${p.ticker} ${p.address.slice(0, 10)}…`);
}

const flagged = data.tokens.filter((t) => t.verdict === 'likely_impostor');
const lines = [
  `# StockScout brief — ${data.generatedAt.slice(0, 10)}`,
  '',
  `${data.tickersScanned} tickers scanned on Base · ${data.tokensFound} tokens carrying a stock ticker · ` +
    `${flagged.length} likely impostor · ${data.verdicts.unverified} unverified · ${data.verdicts.known_issuer} known issuer`,
  '',
];
if (changes.length) {
  lines.push('## What changed since the last run', '');
  for (const c of changes.slice(0, 20)) lines.push(`- ${c}`);
  lines.push('');
} 
lines.push('## Tokens worth a second look', '');
for (const t of data.tokens.slice(0, 10)) {
  const name = t.onchain?.name || t.dexName;
  lines.push(
    `- **${t.ticker}** (${t.company}) is \`${t.onchain?.symbol || t.dexSymbol}\` "${name}" at ${t.address} — ` +
      `${t.verdict.replace(/_/g, ' ')} (risk ${t.riskScore}); liquidity $${Math.round(t.liquidityUsd).toLocaleString()}, 24h $${Math.round(t.volume24hUsd).toLocaleString()}; ` +
      `${t.flags.length ? t.flags.join(', ') : 'no flags'}.`,
  );
}
lines.push('');
lines.push('No token in this run carried issuer evidence. A ticker is not a claim: check the contract, the issuer and the liquidity before trading.');
lines.push('');
lines.push(`Attestation: ed25519 signer fingerprint \`${data.attestation.signerFingerprint}\` over the verdict tuples.`);

fs.writeFileSync('BRIEF.md', lines.join('\n') + '\n');
fs.copyFileSync('data.json', 'data.prev.json');
console.log(lines.slice(0, 12).join('\n'));
