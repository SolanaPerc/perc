# What PERC built

A plain split between what PERC wrote, what PERC runs unchanged from someone else, what PERC calls over the network,
and what is still only research. Read this before reading any marketing copy.

Checked 28 December 2026. Every claim here names the file or the address that shows it.

## 1. Original PERC engineering

Everything in this list was written for PERC. Every file named here is in the public repository except the ones
marked *hosted*.

| What | Where | State |
| --- | --- | --- |
| The rules of a market launch: leverages offered, fees offered, the engine's own parameter checks restated, and the stale-price band a launch must start above | `src/lib/perp-launch.ts` | Pure and tested. The band refusal is enforced in the launch builder. |
| The launch transaction, built instruction by instruction and checked byte for byte against the engine's own client | `src/lib/perp-launch-tx.ts`, `src/test/perp-launch-guard.test.ts` | Pure builders; byte equality is a test, not a claim. |
| Order building: deposit, long, short, close, withdraw, liquidate, take over and close | `src/lib/perp-trade.ts`, `src/lib/perp-trade-tx.ts` | Pure builders, byte-checked against the vendored client. |
| The liquidation runner's rules: which accounts to act on, when a takeover is refused because it would leave the runner with a position or a loss | `src/lib/perp-keeper.ts` | Pure and tested. The pass that signs and sends (`perp-keeper.server.ts`) is a hosted service and is not in the public repository. |
| Fee destination rules and the burn builders | `src/lib/perp-fees.ts`, `src/lib/perp-burn-tx.ts` | Destination is fixed on chain at launch; the burn itself is a site runner. |
| PERC's own price-account program, so a coin with no oracle can still have a market | `programs/perc-feed` (source, lockfile and build recipe), `src/lib/perc-meme.ts` | Deployed on mainnet at `83RJ…Yh`, no upgrade key. Rebuild it with `cargo-build-sbf 4.3.0 --tools-version v1.57 --arch v3` and compare the fingerprint. The price comes from a key the site holds. |
| Shared-vault share accounting and Fair Launch allocation arithmetic, with 13 Lean theorems behind it | `src/lib/perc-vault.ts`, `programs/perc-vault` | Rules and theorems only. No program built from them. |
| Lean governance: a decision-market model, its theorems, and two on-chain Lean programs | `programs/perc-governance` | Both compile to recorded bytes and run in LiteSVM, a local virtual machine. The second was deployed on mainnet on 28 Dec 2026 (`EZdZ…5j9n`, upgradeable by PERC's deploy wallet) and replaced at that address on 29 Dec 2026 by the pool-priced program, which has one USDC realm open and no proposal so far; unreviewed. The first is not deployed. In the tests the second reads engine market accounts that the engine's own Core creates. |
| What PERC's governance program does next to the engine: the accounts it reads, where its two prices come from, what the engine's Incentives does with its decisions, and what is missing | `docs/perc-governance-integration.md` | Local simulation only: LiteSVM with the engine's own Core and Incentives bytes. Nothing in it is deployed or independently reviewed, and the handlers that do it have no proofs about accounts. |
| The deployment manifest: every program, its fingerprint, its source revision, and which rules the programs enforce versus which only the website applies | `src/lib/perc-deployment.ts`, `docs/perc-deployment.json` | Generated from the same constants the site uses. |
| The upstream tracker: how far the deployed engine sits behind the engine's repository, and which of those commits touch the deployed files | `src/lib/perc-upstream.ts`, `scripts/perc-upstream/track.ts`, `docs/perc-upstream.md` | Title-based classification; the diff review is in `docs/perc-state.md`. |
| The stale-price monitor: reads every market account of the core program and says whether its price has fallen into the engine's frozen or held band | `scripts/perc-stale-price/monitor.ts` (writes its reading to `docs/perc-stale-price-monitor.json` when run), `docs/perc-stale-price-migration.md` | Read-only, no keys. Exits non-zero when a market is inside a band. |
| The read-only HTTP API, the dependency-free SDK, the MCP server for agents | `src/lib/perc-api.ts`, `src/lib/perc-sdk.ts`, `src/lib/perc-mcp.ts` | Public, no key, no writes. |
| The whole consumer experience: launch factory, terminal, accounts, waiting orders, alerts, practice, proofs, status | `src/components/perc` — *hosted, not in the public repository* | Live on solanapercolator.com. The public repository holds the client rules these pages call, not the pages. |

## 2. Upstream Percolator components, used unchanged

PERC did not write any of this and does not claim to.

- **Core, Adapter and Matcher** — Anatoly Yakovenko's Lean Percolator, built from upstream revision
  `a0f07682dd3add187260e7fa8e16fa7c1adcffb2` (18 Dec 2026) and deployed to PERC's own mainnet addresses with no
  upgrade key. PERC rebuilt that revision to the same bytes; nobody outside has repeated it.
- **PercolatorVault** — the engine author's own vault program, compiled from the same revision and deployed at
  `37e2…SmTp`. Unused: no vault opened, no deposits, and it must not take public deposits. The author's patched
  revision (`5dc01fcb`) is deployed separately at `56zn…51h7`, replaceable by PERC's deploy wallet, with one vault
  open under a 10 USDC cap since 29 Dec 2026.
- **The vendored Lean client** in `programs/pumpfolio-perps/client/lean`, copied unchanged, used to check PERC's
  builders byte for byte.

## 3. Third-party services PERC calls

| Service | What it is used for | What it is not |
| --- | --- | --- |
| Pyth | Price feeds for SOL, BTC, ETH, JUP, JTO, PYTH | Not a PERC-controlled oracle; a stale feed pauses a market. |
| Jupiter | Swapping SOL into the margin coin | Not a PERC price source. |
| Hyperliquid | Reference prices and the live chart on the terminal | Not PERC executions. The terminal says "reference market". |
| Raydium, Meteora, pump.fun, StonkFun | Launching coins | Not perpetual markets. |
| GeckoTerminal | Coin candle history and totals | Lags by minutes; not a PERC reading. |

## 4. Deployed on Solana mainnet

| Program | Address | Upgrade key |
| --- | --- | --- |
| Core | `CD8iXoY6WgHvmmeULEcu1KdecKsEGucxD7YfkGEEnG4H` | none |
| Price link (Adapter) | `5iwrujMGjp2v1JvYuAnEmEn29BZaaN16E2qN63zSHLFV` | none |
| Pool (Matcher) | `7DeXwEVJwoVtzq2A3ZYBH986NnUhjFX8QaDwoGcAfkrg` | none |
| Trading vault (upstream, unused) | `37e2nhoxrzRPFysHd7F3kTva1k1BHu9u1GUQeUHDSmTp` | none |
| Price accounts (PERC's own) | `83RJbxVc5AViAdedES6B3njfScLHN9WJzHZeBQLYiYMh` | none |
| Trading vault (upstream, patched) | `56znbX2QbED7GoPYDRjw7Y8RGPnBGoVTEzYtCKjZ51h7` | PERC's deploy wallet |
| Governance (PERC, from Lean) | `EZdZk9MtAW4PtfYQPoBRZYsgvmBSTN6Bkrs2AhQH5j9n` | PERC's deploy wallet |
| Metric feeds (PERC's own) | `2eeNrUqBaZGMcLQDLDsW9iiNChxEB729XTV9nswtuj7z` | PERC's deploy wallet |
| Farms (PERC's own) | `5D5L4tTaPFKjdQvvg3gc7T3ib2T7f1YLP4kXcTGtYnsT` | PERC's deploy wallet |

Check them with `sh scripts/verify-programs.sh`, or read `docs/deployments.md`.

## 5. Research software, not a product

- **Lean governance** — theorems about a model, and an on-chain Lean program. Its pool-priced version is on
  mainnet since 29 Dec 2026 with one realm open (`docs/deployments.md`); it is unreviewed, mostly unproved at the
  handler level and replaceable by PERC's deploy wallet, so it remains research software.
- **Shared vault and Fair Launch share accounting** — 13 theorems and tested arithmetic. The deployed vaults are
  upstream's programs, not derived from these rules. No Fair Launch escrow program exists.
- **Practice trading and alerts** — device-side. Practice sends nothing to Solana; alerts only fire while a PERC
  page is open.

## 6. What is still missing

- No independent security or economic review of anything.
- No proof about compiled execution: the theorems are about models, not about the running bytes.
- The governance work is not connected to any live market. It reads real engine market accounts only inside a local virtual machine.
- No Fair Launch escrow program.
- The deployed engine carries the stale-price defect and cannot be patched in place.
- The SDK is not published to a package registry.
- There is no mobile app; the site says a mobile app is planned.
- Reaction times for the liquidation runner and the waiting-order runner are not measured.
- There is no second chain provider.

## 7. How much is tested, and which number you are looking at

Two different counts, and they answer different questions.

| Count | What it covers | How to repeat it |
| --- | --- | --- |
| **1,522 tests in 193 files** (28 Dec 2026, 17:00 UTC: 1,521 passed and 1 failed; the failing one, `launch-draft-retry`, tries to start a background run, which an unpublished draft refuses while it is being edited) | the whole site: the client rules, the hosted passes, the pages, the archived projects | `bunx vitest run` in the site's own repository |
| **316 tests in 37 files** | only what this public repository carries: the client rules, the account readers, the transaction builders, their fixtures | `bun install && bun run test` here |
| **11 stories in 3 files** | PERC's two compiled governance programs in LiteSVM, a local virtual machine, beside the engine's own Core and Incentives bytes | `cargo test --locked` in `programs/perc-governance/runner`, after `scripts/build-onchain.sh` |

The public number is the one an outsider can reproduce. The larger number includes code that is not published —
the hosted passes that hold keys, the pages, and the earlier projects the site still serves. Neither number is a
security review, and neither says anything about the Lean proofs, which are checked by `lake build --wfail` and
`programs/perc-governance/scripts/AxiomAudit.lean` instead.

## 8. What PERC does not claim

- That the whole system is formally verified.
- That any deployment's proofs, certification, bounty or review apply to PERC.
- That the engine's author has reviewed or endorsed PERC.
- That any activity shown is outside trading unless it is labelled as such.
- That a mobile app is available on any store.
