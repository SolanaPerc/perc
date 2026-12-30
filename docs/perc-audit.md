# Engineering audit

An inventory of what PERC runs, what is tested, and what is not established. Checked 28 December 2026, 04:52–05:15 UTC, against the running site, its database and this repository. A feature is listed as working only where a check exercised it; a button, a fixture or a clean compile is not counted.

## How it was checked

| Check | Result |
| --- | --- |
| Full test suite of the site | 178 files, 1,388 tests passed, 9 integration tests skipped (they need a private chain) |
| Every public API endpoint called | All documented endpoints answered 200; unknown paths answer 404 with an error body |
| Every PERC page requested | All answered; `/status` and `/mcp` did not exist before this audit |
| Database access rules | Every PERC table has row-level security on. Private tables have no policy, so only server code reads them; `perp_markets` has one public read policy |
| Engine programs read from Solana | Three of three match the published SHA-256 and have no upgrade key |
| Lean packages built from scratch | `PercGov` (26 jobs) and `PercChain` (556 jobs, with the pinned lean-svm) build clean with `lake build --wfail` on Lean 4.36.0 |
| Public repository checks | The client test workflow passed on the last six commits |
| Operational switches read | Liquidation runner, both burn runners, no-wallet launches, X posting and new accounts are on |

## Runs in production, verified on mainnet

- Market launch, trading, margin withdrawal and liquidation in a USDC market (27 Dec 2026 receipts).
- A market margined in PERC: launch, long, close, withdrawal (28 Dec 2026 receipts).
- No-wallet coin launches on pump.fun and Meteora, including a refund of an unlaunched order.
- PERC burns from fees: confirmed burn transactions are listed by the API.
- PERC accounts (username and password, key held by the site): on 28 Dec 2026 one account was funded with 0.05 SOL, swapped SOL to USDC, deposited margin, opened and closed a long, withdrew the margin, swapped back and withdrew 0.046099355 SOL to an outside wallet. Every account signature came from the site's signing code, which rehearses and records it first. Receipts: `scripts/perc-mainnet/account-receipts.json`. The run was driven by a script. A second run later that day clicked the site's own screens in a real browser: sign-up, 0.05 SOL in, swap, deposit, a long with the liquidation estimate shown, a stop and a take-profit placed on the trade screen, the stop filled by the waiting-order runner, margin withdrawn, two-step sign-in switched on (a wrong code was refused), swap back and 0.044699 SOL withdrawn to an outside wallet. Receipts: `scripts/perc-mainnet/ui-click-receipts.json`.
- Public read-only API, OpenAPI file and trade stream.

## Runs in production, verified only on a private chain

Burning PERC with a market's trade fees, a coin's fees opening a position or funding a pool, gold and pool-priced Bitcoin markets, markets on pump.fun coins, trading at 100x, and a liquidation in a PERC-margined market. None has a mainnet transaction.

## Added by this audit

- Read-only MCP server at `/mcp`: 17 tools over the public API. It imports no database client, key or signing code; a test enforces that.
- API: `/programs` (live program check), `/proofs` (registry), `/research` (open problems), `/status` (measurements), `/transactions/{signature}`.
- Proof registry on the Proofs page: every claim by kind of evidence, searchable, with a separate list of what has not been proved.
- Status page with measurements only: Solana reachability, liquidation runner checks, price-feed ages, recorded failed checks. No uptime percentage.
- Account signer: one second look at a refused rehearsal (see findings), and key export after password re-entry, recorded before the key is returned and locked after five wrong passwords in an hour.
- Lean check in CI for both Lean packages; the on-chain Lean sources are now public.

## Findings

| # | Finding | State |
| --- | --- | --- |
| 1 | A rehearsal asked immediately after the account's previous transaction was refused twice in the real-money account test, because the answering node had not yet seen that transaction. Nothing was signed; a retry passed. | Fixed: the signer takes one second look after 1.2 s; a second refusal stands |
| 2 | The status reading mislabelled a fresh feed while this audit was being built (`live` instead of `fresh`). | Fixed before release; covered by a test of the status rules |
| 3 | The account signing record could not note a key export. | Fixed: the record now accepts export and refused-export entries |
| 4 | Several PERC tables grant table privileges to the public role although no policy lets it read. Row-level security denies every request, so nothing is exposed; the grants are unnecessary. | Open, low: remove the unused grants |
| 5 | The database linter reports 20 warnings, all on tables and functions of archived, non-PERC features (definer functions callable by signed-in users, one function without a fixed search path, one extension in the public schema). | Open: outside PERC's scope, listed for completeness |
| 6 | GitHub did not recognise the repository licence (it reported "Other") although the root file is Apache-2.0. | Fixed 30 December 2026: `LICENSE` is the official text byte for byte |
| 7 | ETH's free price account can be minutes old, so an ETH market pauses at times. BTC stayed seconds old when watched. | Open: needs a paid price-update key or another source |
| 8 | Price charts of launched coins come from a third-party data service that intermittently refuses browser requests; the chart then shows nothing. | Open: by design nothing is drawn in its place |

## Security-sensitive services

All of these hold a key on the server. Their rules are code, not locks on Solana.

| Service | What it may sign | Guard |
| --- | --- | --- |
| Liquidation runner | Liquidations the engine itself accepts | Rehearsed, saved before sending, nothing sent while one is unsettled |
| Market fee burn | Claim, swap into PERC, burn | One step per pass, balance movement checked in rehearsal |
| pump.fun fee burn | Collect creator fees, swap, burn | Same |
| Coin price poster | A coin's pool price into its PERC price account | Cannot sign orders, deposits or withdrawals |
| No-wallet launches | One coin's launch, one first buy, hand-over to the saved receiver | One pass at a time, saved before sending |
| PERC accounts | What the signed-in owner asks; withdrawals built on the server | Owner must be a required signer, rehearsed, every signature recorded first |

The hosted services' operational code and configuration are private. This repository holds the rules they run as pure, tested modules.

## Not established

- That anyone outside PERC has repeated the engine rebuild. PERC rebuilt upstream revision `a0f07682` to the three mainnet fingerprints on 28 Dec 2026 (`docs/perc-build-provenance.md`), on one machine.
- That the engine is safe. There has been no outside security review.
- That anyone outside the project trades here. Wallets outside the published test receipts are reported only as "other wallets".
- Liquidation reaction time to a single position. Only finished checks are recorded, since 28 Dec 2026.
- Any yield. Pool results are stated net of the owner's deposits and never annualised.

## Built after the audit (28 Dec 2026, 05:25–06:00 UTC)

- Trading screen: favourite and recent markets, full-screen chart, estimated liquidation price for the order before it is sent.
- PERC coin page: supply and mint and freeze keys read from the coin's mint account, confirmed burns, venues, PERC-margined markets.
- Practice trading: pretend balance on the real markets and real prices, fills simulated at the pool's spread with the market's fee and margin rules. It is a simulation in the browser, not a devnet deployment.
- Alerts: price, stale feed and distance to liquidation, kept on the device and checked only while a PERC page is open.
- Limit, stop and take-profit orders for PERC accounts, sent by a runner that looks every five minutes. Not available to connected wallets (the site cannot sign for them) or on coin markets.
- Two-step sign-in for PERC accounts; with it on, signing, withdrawing, key export and saving a waiting order need the code.
- Shared vault and Fair Launch: share accounting and allocation rules proved in Lean and mirrored in tested TypeScript, with calculator pages. No program, no deposits.
- Unused table privileges removed (finding 4).
- One real call to the live agent endpoint: initialize, tool list and a market listing answered with real data.

## Not built

Cross-margin, the Fair Launch escrow program, server-side alerts that reach a closed browser, an npm release of the SDK, passkeys, and funded bounties.

## Order of work from here

1. Shared vault: done in a limited form on 29 Dec 2026. The author's patched vault is deployed, one vault with a 10 USDC cap is open and the site takes wallet-signed deposits (`deployments.md`, `perc-vault-test.md`). The first, unpatched program stays deployed and unused. Still open: the untested instructions (liquidation takeover, lockup, more than one market per vault) and any outside review. Fair Launch escrow after that.
2. Alerts that reach a closed browser.
3. A paid price-update source for ETH.
