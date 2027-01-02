# Changelog

Notable changes to the public client. Dates are UTC.

## 2 January 2027

- **SOL is live.** SOL's new market is open to everybody: up to 3x, in USDC, with small limits, as a beta without an outside audit. Nobody can change the four programs under it. [SOL's market](docs/sol-market.md) has the limits, the costs, every address and the commands that check it on Solana; [`programs/sol-market`](programs/sol-market/README.md) builds the four programs from their public source. Here too: everything the page does in the browser, from reading the market over two connections to the practice run and the check of what comes back from the wallet (`perc-beta*.ts`, `perc-engine-*.ts`, `perc-two.ts`).
- **An empty trading account can be closed.** Solana refuses a practice run that asks for more accounts than the transaction names, and closing an empty account names only four. The page now asks for those and takes the rest from its reading just before.
- **The markets on the earlier engine are closing.** The site opens nothing new in them. Closing, reducing and withdrawing work as before; positions should be closed before 8 January 2027.
- **Coin launches.** Before the wallet is asked, every step of a prepared launch on pump.fun or Meteora is compared with what was asked for: the coin, its name and ticker, who pays, where its fees go and what it costs. A name that pump.fun would refuse as too long is caught before anything is paid.
- **Launches without a wallet.** An order that was cancelled only ever goes back. Steps that do not land are tried five times in all, then everything left is returned. What arrives late is sent on, and a receiver has to be a wallet.
- **Liquidation runner.** A position larger than one order of the pool is taken over and closed in several orders of one transaction, which lands only if the runner ends without a position.
- **Order review.** The worst price of an order counts from the price that the pool will quote inside the same transaction (`perc-fill.ts`), checked against recorded runs of the deployed programs.
- **Status, alerts and the public API.** The status says why it is not "Operating". A price alert follows the feed's own price. The API names a shared vault's pool as one and gives no result for it.
- `scripts/verify-programs.sh` takes empty room behind a program for what it is, and nothing else.
- **Limit orders beside a pool.** [`programs/limit-book-tests`](programs/limit-book-tests/README.md) builds the engine's own order book program from its public source and runs it beside a pool: limit orders filled in part and in full, cancelling, a stop and a take-profit that end each other, two books and the pool in one transaction, and a second, larger market. Six tests with made-up round terms, in LiteSVM, a Solana machine in memory; anybody can build and run them without a key. They are the groundwork for an order book on PERC. They are tests, not a proof, and the site has no order book yet.
- **Charts move as one steady picture while they are dragged.** The price scale stands still as long as what is in view fits it well, and otherwise goes to the exact fit in one step. It no longer glides, so the glide and its tests are gone from `perc-chart-motion.ts`. See [the charts](docs/perc-charts.md#how-it-moves).
- The README links [perc-pool](https://github.com/SolanaPerc/perc-pool), PERC's coming shared pool with fifteen proved promises, and [perc-pool-oracle](https://github.com/SolanaPerc/perc-pool-oracle).

First fixes from the [bug bounty](SECURITY.md). Thank you to everybody who sent a report.

- **Swap page.** A coin that its maker can pause gets a clear warning before the swap, and one that is paused now says so. New warnings also for coins that arrive frozen, for a share of every transfer that the maker may still raise, and for a maker who may still name a program that decides about sales.
- **Live chart.** A price without a trade no longer takes away the volume of a trade in the same instant, and a long visit no longer changes the close of an older candle. A price exactly 8% above the market's own counts as within 8%, as one exactly 8% below did already.
- **Listing a pool.** A market that is not open, or that charges more than 1%, is not listed as tradable.
- **Documents.** The threat model said that every posted price has a bounded move. A coin's price account has no such limit, which the repository's own proof states, so the text now says that. The theorem count of op 29 says what it counts: 14 written out, 43 with those that Lean adds itself.
- The link check of the documents runs on Windows and in a folder with a space in its name.

## 1 January 2027

- **Transaction reader.** The site's [/reader](https://solanapercolator.com/reader) shows in plain lines what a Solana transaction does. The reading is done by Lean 4 code with proofs, in [tx-reader-lean](https://github.com/SolanaPerc/tx-reader-lean), which the page runs in the visitor's browser. New here: the code around it, which refuses a fetched transaction unless its signature is the one asked for and valid for its bytes. See [the transaction reader](docs/perc-reader.md).
- **Swap page.** The rules of [/swap](https://solanapercolator.com/swap) and the run around the two checks of the [swap check](docs/perc-swap-check.md), which are TypeScript with tests, not Lean proofs: both coins are read from Solana first, a signed swap is kept on the device before it is sent, and only Solana says what became of it. Two short sounds at the end, which can be switched off.
- **Charts go back to the first day for which there is a price to show,** for most of the large coins to 2020 or 2021. A button says "All" only where that is the coin's first day of trading; otherwise it says "Max" and names the day. Two causes of flicker while a chart is dragged are gone. The days and the limits are in [the charts](docs/perc-charts.md).
- **Governance and Farms:** the two transactions that closed them on 31 December 2026 are in [closed programs](docs/deployments.md#closed-programs), with a command that reads them from Solana.
- **Smaller changes.** The chart colours are now white, grey and orange beside green and red. The coin page links to one outside site less. `PERC_COIN_SOURCE` and `PERC_MAJORS_SOURCE` are gone, and `percVenues` takes the coin's address only.
- The tests grew from 570 in 61 files to 722 in 73.

Not here, as before: the pages themselves, the server, the candle files and every key. Nobody outside PERC has audited this work.

## Unreleased

- Governance and Farms are closed on Solana mainnet. Nobody had money, a stake or a proposal in them. They move from the program list to `closedPrograms` in `docs/perc-deployment.json`, `scripts/verify-programs.sh` checks that no code is left at their addresses, and their source, proofs and builds stay here as closed programs. See [closed programs](docs/deployments.md#closed-programs).
- Swap check (`perc-swap-check.ts`): what a swap transaction built by a service may do before a wallet is asked to sign it. Every instruction is read and unknown ones are refused; then every account that the transaction can change is compared before and after Solana's practice run. Tested on nine recorded swaps, each also changed in one way at a time. See `docs/perc-swap-check.md`.

### Phase 6: formal models of the price programs

- `programs/perc-oracle`: Lean 4 models of `perc-metric`, `perc-feed` and the posting code, with 54 audited
  theorems (price bounds, the exact step with its integer rounding, the wait, refreshes, unchanged terms, poster
  only, no word wraps) and the stated exceptions (first post free, a refresh is always allowed and may replace the
  stored hash, coin prices have no movement limit). Models, not proofs about the deployed programs.
- Differential tests: the Lean definitions print 16,745 vectors; the program files with the mainnet fingerprints
  agree on 1,600 posts, 45 openings and 300 coin-price posts in LiteSVM; the Rust `step` on 10,300 inputs; the
  TypeScript on 4,500 more.
- `scripts/perc-metric/recompute.mjs`: a dependency-free, read-only tool that recomputes a published reading and
  compares its hash and value with the feed on Solana; six real example readings in `docs/perc-metric-examples`.
- `docs/perc-oracle-trust.md` (formulas, data sources, missing-data behaviour, trust) and
  `docs/perc-proof-coverage.md` (every statement with its label, theorem, function, assumptions, unproven part).
- `programs/perc-vault/PercVault/Sequence.lean`: share value never falls over any sequence of deposits and
  withdrawals (model only).
- `scripts/verify-all.sh` and the `Verify everything` workflow: one command, PASS / FAIL / NOT RUN per step.
- Found and stated, not changed: a 2% feed cannot move below a value of 50; the first post of a feed is unbounded;
  a feed can lag the real figure (986 on Solana against 909 read on 29 Dec 2026).

- Pool ownership (`perc-pool-owner.ts`): a pool is called launcher-funded or shared-vault only from the listed vault record and the owner written in the pool account; when the two disagree nothing is said and no deposit is offered. A ticker or a name never decides it. The earlier wording that every pool belongs to its launcher is gone from the site and from `docs/perc-shared-vault-design.md`, which now states that one small vault is open and was deployed without an outside review.
- Order ticket rules (`perc-ticket.ts`): the single reason an order cannot be sent, connection status from the age of the last reading, the distance of a rehearsed fill from the market price (unknown without a rehearsal, never zero), the steps of a transaction, and the typed order kept for the visit.
- Practice (`perc-practice-guide.ts`): markets that share a pair are told apart by the market's own name and shortened address; a guided first trade driven by what the practice account shows; a worked example of leverage, margin, fees and liquidation at the market's real price and rules. Saved practice accounts load unchanged.
- Portfolio totals per margin coin (`perc-portfolio.ts`): deposited, locked, withdrawable at most and unrealized result, with USDC and PERC never added together and an unread account reported as missing instead of as zero.
- What a visitor is told before funding (`perc-onboarding.ts`): a market deposit, a PERC account (custody by the site) against a connected wallet, and a shared-vault deposit. No sentence promises an exit, a fill or a return.
- Fee runner tested offline (`perc-pump-burn-pass.test.ts`): the pump.fun fee collection, purchase and burn pass run against a stand-in for Solana and for the swap service. Covers the switch being off, every refusal before sending (fee limit, failed rehearsal, wrong amounts, a changed account owner or delegate, a foreign payer, an unusable quote), the save-before-send order, and every outcome after sending (node refusal, dropped connection left unsettled, rejected, expired, unreadable status). `perc-pump-burn.server.ts` had no test in this package before.
- Deployment verification: the manifest (`docs/perc-deployment.json`) lists all nine programs including Farms, `scripts/verify-programs.sh` reads it instead of its own list and exits 0 for a match, 1 for a confirmed mismatch and 2 when Solana could not be read; CI fails on a mismatch in one job and reports an unreadable network in another. The parity test covers every program instead of a hardcoded eight and runs the script against a local stand-in for each exit code.

- Documentation brought in line with mainnet (29 Dec 2026): new [deployments](docs/deployments.md) page generated from the verify script and the receipt files (nine programs, the governance realm and its opening transaction, the open vault, the three metric markets), a [threat model](docs/threat-model.md) with every privileged role and a proved/not-proved table, and [reproducible builds](docs/reproducible-builds.md) with toolchain versions. README rewritten with an architecture diagram. Statements that governance, the patched vault or metric feeds were undeployed or unused are corrected; entries below this one describe the state at their own date.
- CI: the client workflow now type-checks `src/` (strict), lints with oxlint, checks every relative documentation link, runs the tests with v8 coverage and prints the table in the run summary, and reads the deployed programs back from Solana (non-blocking, because it depends on a public RPC). `bun run check` runs the blocking steps locally.
- Issue templates for change requests and reproducible-build reports; blank issues point vulnerability reports to private reporting.
- Governance: upgraded on mainnet to the pool-priced program (39,936 bytes, `2dbfe7cf…a1a1`) and opened with one USDC realm on 29 Dec 2026. Shared vault: the author's patched program is deployed and one vault with a 10 USDC cap is open. Metric feeds: deployed, three markets open with 1 USDC pools. All unreviewed and replaceable by PERC's deploy key.

- Governance: the Lean Core governance program is deployed on Solana mainnet at `EZdZk9MtAW4PtfYQPoBRZYsgvmBSTN6Bkrs2AhQH5j9n` (20,472 bytes, read back equal to `1886a46d…191c`). It is unused, unreviewed and still replaceable by PERC's deploy wallet; nine handlers have no account proofs, fill prices are unchecked and there is no read-bounds certificate. `sh scripts/verify-programs.sh` now checks six programs.
- Shared vault: the engine author's vault program, compiled from the engine's own revision, passed a full private-chain run with the unchanged mainnet engine (79 checks; `docs/perc-vault-test.md`, builders in `perc-vault-tx.ts`). Deployed to mainnet at `37e2nhoxrzRPFysHd7F3kTva1k1BHu9u1GUQeUHDSmTp` with no upgrade key; its author later patched and withdrew that version, no vault is open and no deposits are taken.
- Waiting orders for PERC accounts (`perc-triggers.ts`): limit, stop and take-profit rules. The level is compared with the fresh feed price; a stop or take-profit only reduces a position and ends when the position is gone; a limit never accepts a price past its own. A stop placed on the trade screen was filled on mainnet on 28 Dec 2026 (`scripts/perc-mainnet/ui-click-receipts.json`).
- Shared vault and Fair Launch rules proved in Lean (`programs/perc-vault`, 13 theorems, no dependencies) with the same arithmetic in `perc-vault.ts`. Rules only: no program is deployed and no deposits are taken.
- Practice trading (`perc-practice.ts`): simulated fills on real market prices with the market's own fee and margin rules; never touches Solana.
- Alerts (`perc-alerts.ts`), favourite and recent markets and an estimated liquidation price before an order is sent (`perc-desk.ts`); all device-side.
- The PERC coin read from its mint account (`perc-asset.ts`): supply and whether a mint or freeze key remains.
- Real-money click-through of the site's own screens, with receipts.
- Build provenance: upstream revision `a0f07682` rebuilds to the three mainnet fingerprints byte for byte. `scripts/rebuild-engine.sh` repeats it; see `docs/perc-build-provenance.md`.
- Engineering audit (`docs/perc-audit.md`): what runs on mainnet, what ran only on a private chain, findings and what is not established.
- Proof registry (`perc-registry.ts`): every claim by kind of evidence (deployed bytes, Lean theorems, tested behaviour, assumptions, in development), with a separate list of what has not been proved. Served at `/proofs` and on the Proofs page.
- API: `/programs` reads the engine programs back from Solana and compares them with the published fingerprints; `/research`, `/status` and `/transactions/{signature}` are new. Status rules (`perc-status.ts`) never report a part that was not read as healthy.
- Read-only MCP server for AI agents at `/mcp` over the public API (`docs/perc-mcp.md`, tool list in `perc-mcp.ts`).
- The governance program in Lean (`programs/perc-governance/onchain`, on lean-svm) is now in this repository with its proofs and axiom audit; CI builds both Lean packages with `--wfail`.
- A PERC account ran a full round trip with real money on mainnet (fund, swap, long, close, withdraw); receipts in `scripts/perc-mainnet/account-receipts.json`. The account signer now takes one second look at a refused rehearsal, and account holders can export their key after re-entering their password.

- Account workspace rebuilt around asset balances, real token logos and dedicated swap/deposit/withdraw controls. Held SPL and Token-2022 token enumeration and withdrawals extend the former three-token scope; arbitrary swap pairs require a real route and a rehearsed minimum. Perpetuals still require an existing launched market.

- In-site market and Analytics reads retain same-origin host sessions; the public SDK still omits credentials by default. Failed home-card refreshes now offer an explicit retry and label retained data as non-live.

- Fixed home shortcut text collapsing into icon-sized columns after navigation icons were removed; text and arrows now use a two-column layout on desktop and mobile.

- Home presentation replaces the pixel sea with realistic blue mountain artwork. The small home attribution reads “Inspired by Toly’s Percolator. Built on Lean.” PERC’s core message, live trading card and financial rules are unchanged.

- Exchange workspace documentation updated for text-only mobile navigation, compact markets, chart-led trading, separate launch configuration/summary panels and owner-only Earn disclosures. PERC/USDC collateral choices and Lean identity are unchanged.
- Documented site-held username/password accounts alongside external wallets; private signing infrastructure remains outside this curated client package. Account funding/trading has not yet been exercised with real funds.

- BTC and ETH markets now use the price accounts of Pyth's second price program (Core Compatible), which are refreshed without a paid key. The engine checks an account's address and contents, not its owner program; launch, long, short, close and withdraw passed on a private chain with the mainnet engine builds. SOL and the other feeds are unchanged, and a live market's price account is never repointed.
- `percCashRead` reads deposits, withdrawals and fee claims from an exchange account's confirmed transactions, tested against real mainnet transactions.
- `/pools` states each pool's owner deposits, owner withdrawals, result since launch and unclaimed fees; `/stats` adds `flows`, splitting the record between the published test wallets and all other wallets. Sums are `null` until the history was read to its end.
- `/stats`, `/markets/{market}/pool-history` and the resumable `/stream` are documented with the SDK at 0.2.0.

### Added
- Dependency-free read-only TypeScript HTTP SDK 0.2.0 (pool history, totals, stream address), typed API response schemas, exact decimal handling, cancellation and bounded pagination.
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
