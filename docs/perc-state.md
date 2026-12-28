# Current state of PERC

Checked 28 December 2026, 07:00–07:20 UTC, for the Phase 3 brief. Every row names the evidence it rests on. A row is in a class only as far as that evidence goes; where a feature has parts in two classes, it is listed in the lower one.

These five claims are different and are kept apart everywhere in this repository:

1. Source matches the compiled binary.
2. The binary matches the deployed program.
3. A theorem proves a property of a Lean program.
4. A theorem establishes a property of compiled execution.
5. An independent security audit has been completed.

PERC has evidence for 1 and 2 for its three engine programs (built by PERC itself, not yet repeated by anyone outside), and for 3 for its governance model. It has no evidence of its own for 4, and 5 has not happened. The whole system is not formally verified.

## Production and verified (real mainnet transactions, read back)

| Component | Evidence |
| --- | --- |
| Three engine programs on mainnet, no upgrade key | Bytes read from Solana match the recorded SHA-256; rebuilt twice from upstream `a0f07682` to the same bytes (`docs/perc-build-provenance.md`) |
| Market launch, order, margin withdrawal, liquidation in a USDC market | 27 Dec 2026 receipts |
| PERC-margined market: launch, long, close, withdrawal | 28 Dec 2026 receipts |
| PERC accounts: fund, swap, deposit, trade, withdraw | Two real-money runs, 28 Dec 2026 (`scripts/perc-mainnet/account-receipts.json`, `ui-click-receipts.json`) |
| Stop order sent by the runner | One fill, 28 Dec 2026 (`PERC_TRIGGER_RECEIPT`) |
| No-wallet coin launches on pump.fun and Meteora, refund of an unlaunched order | Confirmed launches listed by the API |
| PERC burns from fees | Confirmed burn transactions listed by the API |
| Read-only HTTP API and MCP endpoint | Every endpoint called on the live site; one MCP session with real answers |

## Production with limited testing

| Component | What is missing |
| --- | --- |
| Limit and take-profit orders | Only a stop has filled on mainnet. Rules are unit-tested. Delays are not measured |
| Liquidation runner | One mainnet liquidation; reaction time not measured; one provider, no failover |
| Second sign-in step, key export | Exercised once each by hand |
| Price feeds | BTC seconds old when watched; ETH minutes old at times, which pauses its market. One source per market, no redundancy |
| Vault program `37e2…SmTp` | Deployed and byte-matched; **unused**: no vault open, no deposit screen. It is the 18 Dec version its author later patched and withdrew. It must not take public deposits |

## Locally tested (private chain or unit tests only)

Fee-funded positions and pools, gold and pool-priced Bitcoin markets, markets on pump.fun coins, 100x trading, liquidation in a PERC-margined market, the vault lifecycle (79 of 79 checks; untested: the vault's own liquidation step, lockups, deposit limits, PERC as its margin coin).

## Research prototype

Lean governance (`programs/perc-governance`): rules and theorems build clean; the on-chain Lean program compiles. Not deployed, no signed integration test against the engine yet, not connected to markets. Fair Launch and shared-vault share accounting in Lean (13 theorems), with calculator pages.

## Frontend demonstration

Practice trading (simulated in the browser on real prices; no chain). Alerts (this device only, while a PERC page is open). Fair Launch and shared-vault calculator pages.

## Incomplete

Fair Launch escrow program (not written). Alerts that reach a closed browser. Installable phone app. Published SDK package (needs package ownership). CI for reproducible engine builds. Measured execution delays. Failover chain provider.

## Unverified

That anyone outside PERC has repeated the engine rebuild. That the engine is safe: no independent audit. Whether upstream's later changes fix more than the one defect below: upstream is 2,106 commits ahead; the 54 commits flagged by title were reviewed from their diffs on 28 Dec 2026, and about 40 commits of 18 to 23 Dec that changed the deployed-era files directly are still unread (`docs/perc-upstream.md`).

## Known defect in the deployed engine: a cheap market's price can stand still while counting as fresh

Upstream issue #405, fixed upstream by `ce7c2e34` (24 Dec 2026), after the revision PERC deployed. PERC's programs cannot be upgraded, so they keep the defect.

- **What it is.** One price update may move the market price by at most `floor(price x step / 10000)` units of a millionth of a dollar, with the step halved one slot after the previous update. When that rounds to 0 in a market with open positions, the update still succeeds, the price does not move and its age is reset. Gains are not paid, losing positions are not liquidated, and the stale-price wind-down is refused.
- **Bands** (`step = liquidation margin / 10`): the price never moves below 10000 / step units, and can be held still by one update per slot below 20000 / step units. At 10x that is below $0.0002 and below $0.0004; at 100x below $0.002 and below $0.005.
- **Reproduced privately, 28 Dec 2026** on copies of the three mainnet programs (SHA-256 `a79323f1…`, `2b4c1e5a…`, `763e3465…`): `programs/pumpfolio-perps/trading/rehearse-stale-price.ts`, result in `rehearse-stale-price-result.json`. At 150 units with the feed 30% higher, 12 of 12 updates succeeded, the price stayed at 150, the last-update slot advanced and wind-down was refused (105); the trader's long then closed at the unmoved price. The control at 15,000 units moved. At 300 units, updates 2+ slots apart moved the price one unit each; the run landed only one update one slot after another, and that one moved nothing.
- **Mainnet markets, read 28 Dec 2026 07:35 UTC** (every market account of the core program, slot 486913773): two exist, both SOL at 10x, prices 59,060,195 and 59,563,157 units, about 148,000 times above the upper band, with no open positions. Neither is affected.
- **Still open.** The site now refuses a launch whose starting price falls inside a band (`percStalePriceProblem`, called by the launch builder, warned in the form before approval, tested in `src/test/perp-launch-guard.test.ts`). That is a website rule, not a lock on Solana: the deployed programs are immutable and still carry the defect, so anyone who builds the instruction themselves can still create a market inside a band, and a market launched above a band can fall into it. The long-term migration strategy and the ongoing market check are in `docs/perc-stale-price-migration.md`.
- **To repeat:** `PERC_FEED_SETTER_SO=<feed_setter.so> sh programs/pumpfolio-perps/trading/start-private-chain.sh`, then `bun programs/pumpfolio-perps/trading/rehearse-stale-price.ts`.

## Inconsistencies found in this pass

| Where | What | State |
| --- | --- | --- |
| Account sign-up dialog and the Account page description | Said actions happen "instantly"; orders and withdrawals take Solana's confirmation time | Fixed in the site source, not yet published |
| Proofs page, "not established" list | Did not say how far the engine is behind upstream | Added, not yet published |
| `docs/perc-audit.md` | Test counts are from 04:52 UTC (1,388); the suite now has more | Left as a dated record; this file is the current one |
| GitHub licence detection | Reports "Other" though the root file is Apache-2.0 | Open |

## Waiting orders: what the code guarantees and what it does not

- A stop or take-profit is cut to the size of the position read from Solana and ends if that position is gone or on the other side (`percTriggerPlan`, tested).
- One order per account is in flight at a time; each is rehearsed and saved with its signature before it is sent.
- Not guaranteed: the position can change in the seconds between the reading and the transaction landing, for example a manual close. The engine's order has no reduce-only flag, so in that window an exit could open a small opposite position. The practice run narrows the window; it does not close it.
- These are triggers held by the site and checked every five minutes. They are not orders resting on Solana and they are not instant.

## Added 28 December 2026, 15:36–15:45 UTC (Phase 4 start)

- **A market cannot be launched inside the engine's stale-price band.** `percStalePriceProblem` refuses it, the launch builder calls it, the launch form shows it before approval, and the rule is tested. This is a website rule: anyone building the instruction themselves can still create such a market.
- **A machine-readable deployment manifest** at `docs/perc-deployment.json` and `/api/public/v1/deployment`: five programs with address, code account, SHA-256, byte length and upgrade authority; the upstream revision and toolchain pins; and the split between what the deployed programs enforce and what only the website applies.
- **The price-account program's fingerprint is now recorded**: `83RJbxVc5AViAdedES6B3njfScLHN9WJzHZeBQLYiYMh`, 67,432 bytes, SHA-256 `1c8e2864e8392515a980c9983b3e0dc90878017aea2bd2ecb8b2fe112f843d6f`, no upgrade key, read back from mainnet with the same method as `scripts/verify-programs.sh`.
- **The proof registry now separates nine kinds of evidence** — mathematical model, Lean source, compiled execution, reproducible build, mainnet program identity, transaction receipt, independent review, assumption, in development. PERC has nothing in the compiled-execution and independent-review classes, and the page says so rather than filling them with something weaker.
- **`docs/perc-built.md`** splits PERC's own engineering from upstream components, third-party services, deployed programs, research software and what is still missing.
- **Contradictions fixed**: `programs/perc-vault/README.md` and `docs/perc-phase-2-engineering.md` said no vault program exists on Solana while one is deployed and unused; the engineering note said "reduce-only exits" while the engine has no reduce-only flag.
- **`scripts/rebuild-engine.sh` and `scripts/verify-programs.sh` were missing from the working project** while the docs, the API and the public repository all referenced them. Both are back.

## Added 28 December 2026, 15:50–16:00 UTC (Phase 4 continued)

- **All five deployed programs verify together.** `scripts/verify-programs.sh` now checks each program's address, code account, SHA-256 and byte length against mainnet in one run; all five matched, none has an upgrade authority.
- **The price-account program has a published source.** `programs/perc-feed` (source, lockfile, build recipe) is in the public repository at commit `049b1a2e`, and `src/lib/perc-deployment.ts` records that revision and the `cargo-build-sbf` recipe. Its test refuses a placeholder commit.
- **The stale-price defect has a migration strategy and a watcher.** `docs/perc-stale-price-migration.md` states why the deployed programs cannot be fixed in place and what a replacement deployment would have to do; `scripts/perc-stale-price/monitor.ts` reads every market account of the core program and exits non-zero if one falls into a band. Run 28 Dec 2026: two markets, both far above the band.
- **The governance program's market record now matches the deployed engine.** `PercolatorReader.lean` describes the 464-byte market the deployed programs actually write, not the 456-byte view of an earlier revision, and `src/test/perc-governance-layout.test.ts` binds every offset to the vendored engine client.
- **The governance program's proposal record is bound to the engine's own.** The 144-byte `GovProposal` offsets were read from `Percolator/GovernanceModule.lean` at the deployed revision and kept in `src/test/fixtures/perc-gov-proposal.json`; the same test checks PERC's record against them.
- **Two differences that would break a real consumer are now recorded** in `docs/perc-governance-integration.md`: PERC's rule writes `passed = 3` for a failed decision where the engine's vocabulary is 0 open / 1 passed / 2 vetoed, and PERC leaves `snapshotSupply` and `yesVotes` at zero.
- **Three different toolkit revisions are in play and now stated**: the deployed engine pins `d3694c16`, `onchain/lakefile.toml` pins `dea58dfc`, and the engine repository's current head pins `8393f43f`. The governance program is not deployed, so no live byte depends on any of them.
- **Test counts, kept apart**: 1,517 tests in 193 files in the site's own repository; 311 tests in 37 files in the public repository. Both are written into `docs/perc-built.md`.

## Added 28 December 2026, 16:00–16:12 UTC (the governance binary, reproduced)

- **The governance program's compiled bytes are real and reproducible.** The recipe in `programs/perc-governance/README.md` produced `build/perc_governance.so` at 13,312 bytes with SHA-256 `3ca15c2a2155d8e30ce5e699079460bdc5edb376e9006f0afc22228110ab57d3` — exactly the fingerprint `onchain/programs.json` records. The compiler certified the lowering, the optimisation pass and the refinement (the shipped ELF equals the certified pre-peephole ELF, 0 unverified peephole rewrites); the read-bounds check gave no certificate, as it does for most programs of percolator-lean.
- **Those bytes ran.** `runner/tests/life.rs` executed them in LiteSVM and all four stories passed: a proposal that passes on its readings, one that fails with none, one wild price that moves the reading one step and still fails, and markets that are refused.
- **The compiled program does not reach the pinned market reader.** `PercChain.dispatch` imports `OpenRealm`, `Propose`, `Observe` and `Finalize` only, so the 13,312 bytes that run still read the stand-in `PGMK` market, not the 464-byte engine record the reader describes. The reader is correct and tested; it is not yet in the program.
- **The README's two stale 456-byte mentions are corrected** to the deployed engine's 464-byte layout.

## Added 28 December 2026, 17:40–17:46 UTC (the proofs walkthrough)

- The Proofs page now opens with a guided path through the registry: one step per kind of evidence, in the order a reader should meet them — what is on chain now, then what produced those bytes, then what has actually run, then what is proved about a model, then what is only assumed, then what is not built. Each step names what its class of evidence means, what the entry assumes, and what it does not show.
- The two classes PERC has nothing for, compiled execution and independent review, appear as steps that say so rather than being filled from another class.
- The path is derived from the registry itself by pure `percWalkthrough` in `src/lib/perc-registry.ts`, so it cannot list something the registry does not; `src/test/perc-walkthrough.test.ts` holds it to the list.
- Checked in a browser at 1280 and 390 px: all nine steps walk in order, Back and jumping to a step work, and the empty classes read correctly.
