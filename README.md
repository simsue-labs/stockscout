# StockScout

An agent that audits stock-ticker tokens on Base before anyone trades them.

Anyone can deploy a contract called `AAPL`, `MSTR` or `COIN` on Base. A trader looking at a wallet or a DEX listing has no cheap way to tell whether the contract behind the ticker has anything to do with the company. StockScout scans Base pairs for tokens wearing equity tickers, reads each contract's on-chain metadata, and scores how far the token is from what its ticker claims. It emits one signed brief per run.

Live brief: **https://stockscout-base.netlify.app**

## What a run does

1. For each ticker in the watchlist (29 US equity tickers), query DexScreener's public pairs API and keep the deepest pair on Base.
2. Read the token contract through Base mainnet RPC: `name()`, `symbol()`, `totalSupply()`.
3. Pull a reference quote for the underlying (stooq) where available.
4. Score the token and write `data.json` with an ed25519 attestation over the verdict tuples.

## Scoring

| Signal | Weight |
|---|---|
| Liquidity < $10k | +40 (clusters under $100k: +20) |
| No 24h volume | +20 |
| On-chain name does not match the company behind the ticker | +25 |
| Non-equity naming (`…AI`, `verse`, `moon`, `strategy`, `coin`) | +10 |
| Supply above 10^15 units | +5 |
| Unreadable ERC-20 metadata | +10 |
| Price far from the underlying (>50% off) | +10 |

Verdict: `likely_impostor` (≥55) · `unverified` (≥25) · `no_issuer_evidence` (below 25) · `known_issuer` (name matches a known issuer family, regardless of score).

The agent never calls a token safe. The best verdict it can give without an issuer registry is `no_issuer_evidence`.

## Run of 2026-12-10 (Base mainnet)

65 tickers scanned → 18 tokens with a Base pair (top 8 by risk):

| Ticker | On-chain name | Liquidity | Verdict | Risk |
|---|---|---|---|---|
| PINS | CPPINSIGHTS github.com/andreasfertig/CPPINSIGHTS | $4.3k | likely_impostor | 90 |
| UBER | NICEGUI github.com/zauberzeug/NICEGUI | $3.4k | likely_impostor | 90 |
| SHOP | Sweatshop | $5.3k | likely_impostor | 90 |
| PYPL | PayPal Holdings, Inc. | $177 | likely_impostor | 85 |
| COIN | coin | $66.6k | likely_impostor | 80 |
| MSTR | Moon Strategy | $7.6k | likely_impostor | 65 |
| META | MetaverseAI | $308k | likely_impostor | 60 |
| DIS | Sandisk Corporation | $1.09M | unverified | 25 |
| WMT | WorldMobileToken | $252k | unverified | 25 |
| JPM | JPmorgan Dollar | $32k | likely_impostor | 70 |
| LLY | Sally | $78k | likely_impostor | 70 |

11 of 18 ticker tokens on Base in this run are likely impostors by name, supply or liquidity; none carried issuer evidence. The daily GitHub Action re-runs the screen at 00:10 UTC and commits `BRIEF.md`.

## Daily brief

`BRIEF.md` is regenerated on every run and diffs against the previous snapshot (NEW / CHANGED / GONE). A scheduled GitHub Action commits it at 00:10 UTC.

## Run it

```bash
node scout.mjs          # writes data.json, prints the table
```

Node 20+. No dependencies, no API keys, no wallet, no funds. RPC defaults to `https://mainnet.base.org`; override with `BASE_RPC`.

## Limits

- A token with no Base pair carrying the ticker is invisible to this screen.
- `known_issuer` only recognises issuer families by name; it is not a registry lookup.
- Liquidity and volume are DexScreener aggregates, not audited figures.
- This is a screen, not investment advice or due diligence.

Built for the Base Builder Quest — Stocks Maxxing Season (Agentic Stock Finance).
