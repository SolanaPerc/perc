# Changelog

Notable changes to the public client. Dates are UTC.

## Unreleased

### Added
- Dependency-free read-only TypeScript HTTP SDK 0.1.0, typed API response schemas, exact decimal handling, cancellation and bounded pagination.
- Phase 2 engineering and independent security-review scope, with explicit currency, custody, coverage and research boundaries.
- Tested currency-separated pool inventory accounting, production UI leverage policy and verified launch-date/ticker discovery ordering.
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
- Coin launches paid from a one-time address instead of a wallet, on pump.fun and Meteora: the order's steps, what its key may sign and what the first-buy swap may cost (`perc-walletless.ts`). The pump.fun flow ran on mainnet on 2026-12-28.
- Search for markets and coins, price-feed status and a position's entry and profit from the wallet's own confirmed orders (`perc-discover.ts`).
- Orders can be sized by the amount put behind them and a chosen leverage (`percSizeFor`, `percLeverageChoices`).
- A 10,000 PERC pool is the smallest PERC pool size. A SOL market counted in PERC was launched and traded on mainnet on 2026-12-28 (deposit, long, close, withdrawal), and the Meteora no-wallet launch ran on mainnet the same day.
- Markets can be ordered by confirmed trades in the last day, by pool size within one margin coin, or by ticker (`percSortMarkets`).

### Changed
- The first buy inside a Meteora coin's creation pays the coin's normal fee instead of the opening anti-sniper fee.
- A hand-over from a one-time address asks the chain for its exact fee, so the address ends empty; a refund before the coin exists no longer fails.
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
