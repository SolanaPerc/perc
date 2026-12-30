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
| Vault program `37e2…SmTp` | Deployed and byte-matched; **unused**: no vault open on this program and no deposit screen for it. It is the 18 Dec version its author later patched and withdrew. It must not take public deposits. The author's patched version (22 Dec, `5dc01fcb`) was compiled to his pinned fingerprint and passed the vault rehearsal with the mainnet engine on a private chain, including the fixed pause-and-cancel bug; it is on mainnet since 28 Dec 2026 at `56znbX2QbED7GoPYDRjw7Y8RGPnBGoVTEzYtCKjZ51h7`, byte-matched, replaceable by PERC's deploy wallet, unreviewed; one vault is open with it since 29 Dec 2026 with the project's own 2 USDC and a 10 USDC deposit limit; the site takes wallet-signed deposits and withdrawals at `/shared-vault` (`perc-vault-test.md`) |

## Locally tested (private chain or unit tests only)

Fee-funded positions and pools, gold and pool-priced Bitcoin markets, markets on pump.fun coins, 100x trading, liquidation in a PERC-margined market, the vault lifecycle (79 of 79 checks; untested: the vault's own liquidation step, lockups, deposit limits, PERC as its margin coin).

## Research prototype

Lean governance (`programs/perc-governance`): rules and theorems build clean; the on-chain Lean program compiles; its Core variant was deployed on mainnet on 28 Dec 2026 (`EZdZ…5j9n`) and replaced there on 29 Dec 2026 by the pool-priced variant (39,936 bytes, read back equal, upgradeable by PERC's deploy wallet). One USDC realm is open on it since 29 Dec 2026 and shown on /governance; no proposal has been opened. Unreviewed, and it decides nothing about PERC's markets. Fair Launch and shared-vault share accounting in Lean (13 theorems), with calculator pages.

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
| GitHub licence detection | `LICENSE` is the official Apache-2.0 text byte for byte since 30 December 2026 | Fixed |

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
- **The price-account program has a published source.** `programs/perc-feed` (source, lockfile, build recipe) is in the public repository at commit `8f71cdb2`, and `src/lib/perc-deployment.ts` records that revision and the `cargo-build-sbf` recipe. Its test refuses a placeholder commit.
- **The stale-price defect has a migration strategy and a watcher.** `docs/perc-stale-price-migration.md` states why the deployed programs cannot be fixed in place and what a replacement deployment would have to do; `scripts/perc-stale-price/monitor.ts` reads every market account of the core program and exits non-zero if one falls into a band. Run 28 Dec 2026: two markets, both far above the band.
- **The governance program's market record now matches the deployed engine.** `PercolatorReader.lean` describes the 464-byte market the deployed programs actually write, not the 456-byte view of an earlier revision, and `src/test/perc-governance-layout.test.ts` binds every offset to the vendored engine client.
- **The governance program's proposal record is bound to the engine's own.** The 144-byte `GovProposal` offsets were read from `Percolator/GovernanceModule.lean` at the deployed revision and kept in `src/test/fixtures/perc-gov-proposal.json`; the same test checks PERC's record against them.
- **Two differences that would break a real consumer are now recorded** in `docs/perc-governance-integration.md`: PERC's rule writes `passed = 3` for a failed decision where the engine's vocabulary is 0 open / 1 passed / 2 vetoed, and PERC leaves `snapshotSupply` and `yesVotes` at zero.
- **Three different toolkit revisions are in play and now stated**: the deployed engine pins `d3694c16`, `onchain/lakefile.toml` pins `dea58dfc`, and the engine repository's current head pins `8393f43f`. Since this was written the governance program was deployed (28 Dec 2026) and upgraded (29 Dec 2026) from the `dea58dfc` pin; the engine's bytes still come from `d3694c16`.
- **Test counts, kept apart**: 1,517 tests in 193 files in the site's own repository; 311 tests in 37 files in the public repository. Both are written into `docs/perc-built.md`.

## Added 28 December 2026, 16:00–16:12 UTC (the governance binary, reproduced)

- **The governance program's compiled bytes are real and reproducible.** The recipe in `programs/perc-governance/README.md` produced `build/perc_governance.so` at 13,312 bytes with SHA-256 `3ca15c2a2155d8e30ce5e699079460bdc5edb376e9006f0afc22228110ab57d3` — exactly the fingerprint `onchain/programs.json` records. The compiler certified the lowering, the optimisation pass and the refinement (the shipped ELF equals the certified pre-peephole ELF, 0 unverified peephole rewrites); the read-bounds check gave no certificate, as it does for most programs of percolator-lean.
- **Those bytes ran.** `runner/tests/life.rs` executed them in LiteSVM and all four stories passed: a proposal that passes on its readings, one that fails with none, one wild price that moves the reading one step and still fails, and markets that are refused.
- **(Superseded by the next section.) The compiled program does not reach the pinned market reader.** `PercChain.dispatch` imports `OpenRealm`, `Propose`, `Observe` and `Finalize` only, so the 13,312 bytes that run still read the stand-in `PGMK` market, not the 464-byte engine record the reader describes. The reader is correct and tested; it is not yet in the program.
- **The README's two stale 456-byte mentions are corrected** to the deployed engine's 464-byte layout.

## Added 28 December 2026, about 17:00 UTC (governance: real markets, the pair, the engine's consumer)

Everything in this section ran in LiteSVM on one computer, in an unpublished draft. Nothing was deployed, sent to a network, published or pushed. Nobody outside PERC reviewed it.

- **There are now two compiled governance programs, each with its own fingerprint.** The older one (`perc_governance.so`, 13,312 bytes, `3ca15c2a…ab57d3`, 4 handlers, stand-in markets) was rebuilt to the same bytes and is kept for its own four tests. The new one (`perc_governance_core.so`, 20,472 bytes, SHA-256 `1886a46d6e7825e5ba1593045f69a2c614c8c903f3211066dd35c74397c4191c`, 11 handlers) is the one that reads engine markets. Both are in `onchain/programs.json`, and `scripts/build-onchain.sh` rebuilds both and compares.
- **The exported source now carries what a rebuild needs**: the LiteSVM runner with its lockfile, the two build scripts, the two engine programs the tests load, and a CI job that compiles, compares and runs. Before this the public checkout had no runner.
- **The observation instruction reads real engine markets.** Op 4 of the new program reads the 464-byte Core market record. In the test the engine's own Core (113,664 bytes, `a79323f1…947e26`, the program PERC runs on mainnet) creates the exchange and the markets and takes the marks. A counted reading and twenty refusals are shown; eleven of the refusals edit the engine's account bytes by hand, and the test says which.
- **PASS and FAIL prices come from the pair, not from the engine's mark.** Each pair keeps one mark per side, moved only by fills on that side. A reading counts an engine market only when its mark equals the pair's. Stated plainly in `docs/perc-governance-integration.md`: a fill's price is named by its two signers and checked against nothing, no fee is taken, and `moving_costs_volume` is a bound on volume. These marks are not manipulation-resistant.
- **The pair runs from money in to payout**: account, money in, money out, fills, settlement, payout, with lamports as collateral. A passing life and a failing life end with an empty vault and the pair account holding exactly what it held before.
- **Proposal status is reconciled with the engine's real consumer.** The engine's Incentives (38,760 bytes, `36c38222…721cbe`, built unchanged at the deployed revision) applies a PERC decision with `passed = 1`, refuses `0` and `3`, and cancels the pending change after PERC's new veto instruction writes `2`. It never reads `snapshotSupply` or `yesVotes`, which stay 0. `3` remains a value the engine's own vocabulary does not contain.
- **What is proved is the arithmetic, not the handlers.** Eight new theorems (`PercGov/ConditionalMachine.lean`) show the 64-bit mark, money and payout functions equal the rules. The nine new handlers have no proofs about accounts. The compiler's read-bounds check gave no certificate for either program.
- **Test counts at the end of this section**: 1,521 passed and 1 failed of 1,522 in the site's repository (the failing test, `launch-draft-retry`, is outside governance: it tries to start a background run, which an unpublished draft refuses while it is being edited); 316 passed in 37 files in the staged public export; 11 LiteSVM stories passed.
- **Not done**: real price discovery, a fee on fills, the program posting its own mark, token collateral, trading through Core's matching, a bound on who opens proposals, a weighed veto, proofs about the new handlers, any run on a network, any outside review.

## Added 28 December 2026, 17:40–17:46 UTC (the proofs walkthrough)

- The Proofs page now opens with a guided path through the registry: one step per kind of evidence, in the order a reader should meet them — what is on chain now, then what produced those bytes, then what has actually run, then what is proved about a model, then what is only assumed, then what is not built. Each step names what its class of evidence means, what the entry assumes, and what it does not show.
- The two classes PERC has nothing for, compiled execution and independent review, appear as steps that say so rather than being filled from another class.
- The path is derived from the registry itself by pure `percWalkthrough` in `src/lib/perc-registry.ts`, so it cannot list something the registry does not; `src/test/perc-walkthrough.test.ts` holds it to the list.
- Checked in a browser at 1280 and 390 px: all nine steps walk in order, Back and jumping to a step work, and the empty classes read correctly.

## Added 28 December 2026, 16:35–17:00 UTC (Phase 4 product work, unpublished draft only)

None of this is published, pushed to the public repository or deployed. No real-money transaction was sent and no live record, runner, switch or money rule was changed.

- **Home.** Same headline and mountains, a two-sentence message, two actions, fewer sections. The credit line says the engine is Anatoly Yakovenko's and that PERC is independent and not endorsed by him. On phones a fixed bar offers Trade, Launch a market and Portfolio on every PERC page.
- **Order preview** (`src/lib/perc-preview.ts`, `src/test/perc-preview.test.ts`). Reference prices (the engine's stored market price, the feed with its age and freshness, the pool's quoting rule) are shown apart from the order's arithmetic. The pool's quote appears only from a rehearsal and is labelled as one. The page says a confirmed transaction records side, size and the market price the pool was asked at, not the fill price.
- **Waiting orders** (`PERC_TRIGGER_FACTS` in `src/lib/perc-triggers.ts`). Kept in PERC's records, sent by the site's runner with the account key the site holds, looked at every five minutes, no reduce-only setting in the engine. One stop has filled with real money; a limit and a take-profit have not; the delay is not measured.
- **Launch form** (`src/lib/perc-launch-plan.ts`, `src/test/perc-launch-plan.test.ts`). Risk limits at the feed price, total cost with Solana's deposits read from the chain, checks before approval, a rehearsal that stops before signing, a confirmation tick box. It states that the stale-price check and the 20x ceiling are website rules and cannot change the engine.
- **Economics page** `/economics` (`src/lib/perc-economics.ts`, `src/test/perc-economics.test.ts`). Project test wallets apart from other wallets; fees claimed apart from fees waiting; confirmed burns apart from planned ones; working uses of PERC apart from proposed ones. It shows no wallet address.
- **Engineering page** `/engineering` (`src/lib/perc-engineering.ts`, `src/test/perc-engineering.test.ts`, `scripts/perc-engineering/collect.ts`, `docs/perc-engineering.json`). Five claims in five rows; compiled execution and independent audit are empty and say so.

Evidence classes for this work, kept apart:

| Class | What exists |
| --- | --- |
| Local simulation | Unit tests of the new rules; browser checks of the draft at 1280, 440 and 390 pixels without a wallet, reading the two real markets from Solana. |
| Deployed evidence | None new. Nothing in this draft is on the published site. |
| Independent review | None. |

Not checked: any screen with a funded wallet; the launch rehearsal button end to end; the economics figures against the published site's records (the draft has its own example data).

| Where | What | State |
| --- | --- | --- |
| `docs/perc-upstream.json` | Its `reviewedLineByLine` field says 0, while this file says the 54 title-flagged commits were reviewed from their diffs on 28 Dec 2026 | Open: the tracker does not record reviews; the Engineering page shows only the tracker's counts |
| `src/test/launch-draft-retry.test.ts` | Calls the live workflow service instead of a stand-in, so it fails wherever that service refuses a run (409 while a draft is edited) | Open: reported, test unchanged |

## Added 28 December 2026, 17:07–17:50 UTC (product draft: test boundary, accessibility, reconciliation)

Draft only. Nothing published, pushed, deployed or signed; no live record written.

- **Launch retry test.** `src/test/launch-draft-retry.test.ts` now stands in for the workflow service (`startRun`, `getRun`) and the watcher definition, with a fixed run id; `src/lib/launch-private.server.ts` is unchanged. It asserts the watcher input `{ mint }`, the key `shield-launch:<mint>`, the saved run id, no second start while a run is active, a new key `sl:<mint>:<last 12 of the closed run>` after a run ended, and no start for a draft, a missing or failing picture, a finished launch or a wrong recovery code. Any network call fails the test. 17 tests pass alone; the full site suite is 197 files passed / 3 skipped, 1,575 tests passed / 0 failed / 9 skipped (the nine are private-chain integration tests that need a local validator).
- **Accessibility, local browser.** Eight pages at 1280, 440 and 390: one visible heading, no unnamed control, no image without a description, visible focus on every keyboard stop, no sideways scroll, no console or page error. Two defects were found and fixed: the waiting-orders explanation was laid out in a zero-width column (the page was about 13,000px tall), and the closed menu drawer still took keyboard focus off screen. A skip link was added. Not fixed: 81 controls smaller than 24px in one direction; no screen reader was run, only names and roles were read.
- **Stand-in wallet.** A wallet object with a random address and no key, at 1280 and 390: the connect dialog opens and closes by keyboard and returns focus; the order preview shows "Deposit first" for account rows; the launch checks block on SOL and USDC for an empty wallet, and pass the SOL check when the browser is handed a 2 SOL balance for that address; the rehearsal refuses before any signature. Zero signing calls, zero sends. Limits: no funded account, no signed order, launch, deposit or withdrawal, no rehearsal that passes.
- **Economics reconciliation, read-only.** The draft's figures were compared with the live site's public figures and one read-only count of the live records. Equal: 2 markets, 15 orders, 1 liquidation, project tests 9 orders, other wallets 6 orders, 7 signing wallets, volumes per coin, fees waiting (4.000000 PERC, 0.074142 USDC), fees claimed 0. Different because this draft holds no such records: confirmed burns (draft 0; live 1,447,415.520489 PERC in 10 receipts) and coins (draft 0; live 8). The draft's two markets are example data copied from public chain addresses; its 16 activity rows were read from Solana by the draft itself.
- **Not built:** a launcher's dashboard (own markets, pool result, fees earned over time) and realised profit and loss with a trade history. Portfolio shows only an open position's estimate.
- **Hosted preview:** answers 401 without sign-in, so every browser check here is the local server on the draft's working files, not the hosted preview.
