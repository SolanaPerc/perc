# Changelog

Notable changes to the public client. Dates are UTC.

## Unreleased

### Added
- Fee destination fixed at launch: Dev or burn (`perp-fees.ts`), with the claim and burn builders (`perp-burn-tx.ts`) and their tests against the engine client and the token library.
- A launch can name a fee recipient other than the launcher and fund it for network fees (`percTradableLaunch`).

### Changed
- Pool verification checks the market's fee recipient against the listed destination (`percPoolProblem`).

## 0.1.0 - 2026-12-27

### Added
- Mainnet program addresses, lengths and hashes (`perc-mainnet.ts`) and the network switch (`perp-network.ts`).
- Launch and trading transaction builders, checked byte for byte against the vendored engine client.
- Account readers, pool verification and stale-feed pause (`perp-trade.ts`).
- A market's own trades and liquidations read from confirmed transactions (`perp-activity.ts`).
- Liquidation rules (`perp-keeper.ts`) and the first mainnet liquidation as a test fixture.
- Lean governance rules and proofs (`programs/perc-governance`).
- Architecture, verification and research documents; contribution and security policies; automated client tests.
