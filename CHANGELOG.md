# Changelog

Notable changes to the public client. Dates are UTC.

## Unreleased

### Added
- Fee destination fixed at launch: Dev or burn (`perp-fees.ts`), with the claim and burn builders (`perp-burn-tx.ts`) and their tests against the engine client and the token library.
- A launch can name a fee recipient other than the launcher and fund it for network fees (`percTradableLaunch`).

- `scripts/verify-programs.sh` and `perc-verify.ts`: read-only check that the deployed programs match their fingerprints and have no upgrade authority.
- `docs/trust.md`: trust assumptions, keys held by the hosted site, and measured leverage.
- pump.fun fee burn: rules (`perc-pump-burn.ts`), the simulate-then-sign pass (`perc-pump-burn.server.ts`) and coin launch checks (`perc-pump.ts`), with tests.
- Markets can be margined in PERC as well as USDC; pool sizes and the accepted coins live in `perp-network.ts`.
- Gold (XAU) joins the priced markets through its Pyth feed.
- Coin markets: prices read from a pump.fun curve or a listed Orca pool (`perc-meme.ts`).
- Coins launched on Meteora pay their fees to the coin's own wallet, burned or used as margin (`perc-meteora.ts`, `perc-fuel.ts`).
- Every coin launch includes the launcher's first buy, limited by `percFirstBuyProblem`.

### Changed
- 500x is no longer an offered leverage: measured on a private chain with the mainnet programs, no order fills on a 500x market.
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
