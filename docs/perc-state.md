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

That anyone outside PERC has repeated the engine rebuild. That the engine is safe: no independent audit. Whether any of upstream's later changes fixes something present in PERC's programs: upstream is 2,106 commits ahead and none of the 54 flagged commits has been reviewed line by line (`docs/perc-upstream.md`).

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
