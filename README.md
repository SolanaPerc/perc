# PERC

![Client tests](https://github.com/SolanaPerc/perc/actions/workflows/client.yml/badge.svg)
![Lean proofs](https://github.com/SolanaPerc/perc/actions/workflows/lean.yml/badge.svg)

PERC is a launchpad for perpetual markets on Solana mainnet, built on Anatoly Yakovenko's Percolator engine.
This repository holds its client: the rules, account readers and unsigned transaction builders the site uses, their tests, and conditional-market governance research in Lean 4.

**[Trade](https://solanapercolator.com/markets)** · **[Launch a market](https://solanapercolator.com/new-market)** · [Docs](https://solanapercolator.com/perc-docs) · [Whitepaper](https://solanapercolator.com/perc-whitepaper) · [Upstream engine](https://github.com/aeyakovenko/percolator-lean)

## Start here

| Goal | Start here |
| --- | --- |
| Understand how a market is built | [Architecture](docs/architecture.md) |
| Check the live programs in one command | `sh scripts/verify-programs.sh` · [Proofs page](https://solanapercolator.com/proofs) |
| Know what you rely on | [Trust assumptions](docs/trust.md) |
| Check a market or a transaction on Solana | [Verification](docs/verification.md) · `src/lib/perc-mainnet.ts` |
| Build a launch or an order | `src/lib/perp-launch-tx.ts` · `src/lib/perp-trade-tx.ts` |
| Read accounts and a market's own trades | `src/lib/perp-trade.ts` · `src/lib/perp-activity.ts` |
| Read public markets, pools and histories | [HTTP API](docs/perc-api.md) · [TypeScript SDK](docs/perc-sdk.md) |
| Review Phase 2 engineering and limits | [Phase 2](docs/perc-phase-2-engineering.md) · [Security review scope](docs/perc-security-review.md) |
| Review liquidation and fee-burn rules | `src/lib/perp-keeper.ts` · `src/lib/perp-fees.ts` · `src/lib/perp-burn-tx.ts` |
| Review the pump.fun fee burn | `src/lib/perc-pump-burn.ts` · `src/lib/perc-pump-burn.server.ts` |
| Let an AI agent read PERC | [MCP server](docs/perc-mcp.md) |
| See what is tested and what is not | [Engineering audit](docs/perc-audit.md) · [Proof registry](https://solanapercolator.com/proofs#registry) · `src/lib/perc-registry.ts` |
| Read the governance proofs | [Lean research](docs/research.md) · `programs/perc-governance` |
| Report a vulnerability | [Security](SECURITY.md) |
| Contribute | [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) |

## Status

The PERC core, oracle adapter and matcher are deployed on Solana mainnet. Markets use USDC or PERC collateral, fixed per market, and creator-funded pools. The first SOL market (USDC) has confirmed launch, long, short, withdrawal and liquidation transactions. On 28 Dec 2026 a SOL market counted in PERC was launched and traded (deposit, long, close, withdrawal), and coins were launched from the site on pump.fun and Meteora, including through the no-wallet flow. These were the project's own tests, not outside trading.

- [First SOL market](https://solscan.io/account/KmhgTep2JN4UvtGefrF9gyBHWnQ4fgx2TF5P9EBJNzT)
- [First market counted in PERC](https://solscan.io/account/3PAK7dqyJwfuVSHXFpEcbyqrGFmAqCGh3J5qpbkgZsF7)
- [First mainnet liquidation](https://solscan.io/tx/4AyfyT6cyEMJPiMFzS2FSUKfeq182burVuLNKi8nQmY6AtFViUojGoWEzHpE8qLToim7NhQEA2BSavf7NCY489Xp)

The deployed engine is experimental and has not had an independent security review. Normal mainnet launch and sizing controls offer up to 20x; 100x is disabled as research-only in the UI, and 500x was withdrawn after a private-chain measurement in which no order filled. Existing engine settings are unchanged. Governance is research software, not deployed or connected to trading. Resting orders and scheduled funding are not implemented. Confirmed fee burns, if any, are reported by the public API; an enabled runner is not evidence of a burn.

## Mainnet programs

| Program | Address |
| --- | --- |
| Core | `CD8iXoY6WgHvmmeULEcu1KdecKsEGucxD7YfkGEEnG4H` |
| Oracle adapter | `5iwrujMGjp2v1JvYuAnEmEn29BZaaN16E2qN63zSHLFV` |
| Matcher | `7DeXwEVJwoVtzq2A3ZYBH986NnUhjFX8QaDwoGcAfkrg` |

None of the three has an upgrade authority. The program lengths and SHA-256 hashes are in `src/lib/perc-mainnet.ts`; `sh scripts/verify-programs.sh` reads them back from Solana without keys or Solana tools. `bash scripts/rebuild-engine.sh` rebuilds the three programs from upstream revision `a0f07682` to the same hashes (run by PERC on 28 Dec 2026, not yet repeated by an outside party); see [Trust assumptions](docs/trust.md). Upstream client constants may name upstream deployments; use PERC's explicit network configuration for PERC markets.

## Source layout

```text
scripts/verify-programs.sh       read-only check of the deployed programs
scripts/rebuild-engine.sh        rebuild the engine programs from upstream source and print their fingerprints
src/lib/                         client rules, account parsers and transaction builders
src/test/                        unit tests and public chain fixtures
programs/pumpfolio-perps/client/  vendored upstream client and its license
programs/perc-governance/         Lean decision rules and proofs
programs/perc-governance/onchain/ the governance program in Lean on lean-svm, with its proofs (not deployed)
programs/perc-vault/              shared-vault share accounting and Fair Launch allocation, proved in Lean (rules only)
```

`perp-launch-tx.ts` and `perp-trade-tx.ts` build unsigned wallet transactions. `perp-trade.ts` verifies pool, feed and account layouts. `perp-activity.ts` reads market-specific trades and liquidations from successful transactions. `perp-keeper.ts` contains liquidation eligibility rules, not the hosted signing service. `perp-live.ts` reads external reference data, not PERC executions.

This repository is the public client and proof package, not the hosted website or its private operational services. It contains no keys. One piece of the hosted services is published so its guards can be read: `perc-pump-burn.server.ts`, the pass of the pump.fun fee burn, which sends only when handed a signer and a chain connection.

## Test the client

Requires Bun 1.3 or newer.

```sh
bun install --frozen-lockfile
bun run test
```

Tests compare transaction builders and parsers with the vendored engine client and parse public mainnet transactions. Fixtures also include private-chain account examples; passing a fixture test is not a new mainnet transaction.

## Check the Lean proofs

Install Lean through elan. The package pins Lean 4.36.0.

```sh
cd programs/perc-governance
lake build --wfail            # the rules and their proofs, no dependencies
cd onchain && lake build --wfail   # the program on lean-svm, at the revision onchain/lakefile.toml pins (dea58dfc); the deployed engine pins a different one (d3694c16)
```

Compile the governance program to Solana bytes and run it, about 20 minutes the first time:

```sh
programs/perc-governance/scripts/build-onchain.sh /tmp/perc-gov        # compiles every entry of onchain/programs.json with --certify and compares size and SHA-256
cd programs/perc-governance/runner
PERC_SO=/tmp/perc-gov/out/perc_governance.so PERC_CORE_SO=/tmp/perc-gov/out/perc_governance_core.so cargo test
```

The runner is LiteSVM, a local virtual machine: nothing is sent to a network. Its tests load two programs of the upstream engine unchanged (`runner/fixtures/engine`, with their fingerprints and the script that rebuilds them). The governance program is not deployed anywhere.

All of this runs in CI on every change (`.github/workflows/lean.yml`).

`PercGov` includes TWAP observations, proposal decisions, conditional-market settlement and machine-word refinements. These proofs do not establish deployment safety or audit the full trading system.

## Fees

A market's trade fee (0%, 0.1%, 0.3% or 1%) and the one key that may claim it are fixed when the market is created. PERC takes no share.

| Destination | Fee recipient in the market account | What happens to the fees |
| --- | --- | --- |
| Dev | The launching wallet | The launcher claims them. |
| Burn | `AiuArpbT8trMWLguuK6oY2MdrGYFZRgHqRNmeCFTKiv9` | The burn wallet claims them, swaps the USDC for PERC and burns it. |

`perp-fees.ts` holds the rules of the burn: what the runner does next, which swap quote it accepts and how its balances may move in a rehearsed transaction. `perp-burn-tx.ts` builds the claim and the burn. The runner that signs them is a hosted service and is not in this repository; the burn wallet's key is held by the site, so the fee destination is fixed on chain while the purchase and burn are not an on-chain lock. The path has passed end to end on a private copy of Solana with the mainnet engine builds; it has not run on mainnet.

### Margin coin

A market is margined in one coin, fixed at launch: USDC, or PERC (`2egvfkeDNvEShcRkRCyWitcm7eR5pRxJaarHyyXRperc`, 6 decimals, no mint or freeze authority). `perp-network.ts` lists the accepted coins and pool sizes; `perp-trade.ts` refuses a pool in any other coin. Fees of a PERC-margined burn market are burned as they are, with no swap.

### Coin markets

`perc-meme.ts` holds the rules for markets on coins without a Pyth feed: the price read from a pump.fun curve or, for listed pool coins, from an Orca pool against USDC (`percWhirlpoolPrice`), and the lot size per unit.

### Coins launched on Meteora

A coin launched from the site on a Meteora curve trades against PERC. Its curve names the coin's own wallet as fee claimer, with the creator's share at zero and the migrated liquidity locked; `percMeteoraProblem` in `perc-meteora.ts` checks this from chain accounts before a coin is listed. The fees arrive as PERC and are never swapped: `percFuelPercNext` in `perc-fuel.ts` chooses the single next step, either a burn or margin for a position on a PERC-margined market. Every launch includes the launcher's own first buy, delivered to the launcher's wallet; `percFirstBuyProblem` in `perc-pump.ts` limits what that transaction may contain.

### pump.fun coins

Coins launched from the site on pump.fun name `FRSMefEiyVicsqrnh2JMGDf2soivjknXgr9YQQCivaTh` as their creator, so pump.fun pays their creator fees to that wallet. Its runner does three things: collects the fees into the wallet itself, swaps the SOL above a 0.02 SOL reserve for PERC, and burns the PERC.

`perc-pump-burn.ts` holds the rules as pure functions: which step comes next, which swap quote is accepted, and how the wallet's balances may move. `perc-pump-burn.server.ts` is the pass: it builds one transaction, simulates it, and signs only if the simulated balances satisfy `percPumpMoveProblem` and the wallet and its token account keep their owner; the signature is recorded before the send, and nothing new is sent while an earlier send is unsettled. The whole path passed on a private copy of Solana. Coins have since launched on mainnet; current confirmed burns and receipts are available at `/api/public/v1/burns`. This shared wallet's receipts cannot automatically be attributed to a single coin. No new claim, purchase or burn is authorized by this source revision.

## Verification

Read account ownership and program data on Solana; compare program hashes with `perc-mainnet.ts`. Check each transaction's success, accounts and instructions rather than treating a submitted signature as confirmation. A ticker alone does not verify a market or its execution price.

## Attribution and licensing

The vendored Percolator client retains its upstream Apache-2.0 license at `programs/pumpfolio-perps/client/LICENSE`. PERC is an independent interface, not endorsed by Toly or Solana Labs. PERC's own code is licensed under Apache-2.0; see [LICENSE](LICENSE) and [NOTICE](NOTICE).
