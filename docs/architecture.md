# Architecture

PERC is a client for Percolator perpetual markets on Solana. This repository contains unsigned transaction builders, account readers, eligibility rules, the Lean governance and vault packages, and the Rust programs PERC wrote. It does not contain the hosted signing or indexing services. The component diagram is in the [README](../README.md#architecture); deployed addresses are in [deployments](deployments.md).

## Execution path

```text
wallet + market accounts + oracle reading
                   |
           validate pool and order
                   |
         build unsigned transaction
                   |
       simulate, inspect, wallet signs
                   |
        Solana executes transaction
                   |
      confirm and read account changes
```

The caller must supply verified accounts, simulate the complete transaction before signing and confirm success afterwards. Building a transaction does not send it or prove that it will succeed.

## Modules

| Module | Responsibility |
| --- | --- |
| `perp-network.ts` | Network, program and collateral configuration |
| `perp-launch.ts` / `perp-launch-tx.ts` | Market parameters and launch transaction construction |
| `perp-trade.ts` / `perp-trade-tx.ts` | Account layouts, pool validation, margin and trade builders |
| `perp-keeper.ts` | Liquidation target selection and post-simulation safety checks |
| `perp-activity.ts` | Successful market transaction parsing and chart points |
| `perp-live.ts` / `perp-majors.ts` | External reference data; never PERC execution receipts |
| `perp-fees.ts` | Fee destination rules and unavailable burn gate |
| `perc-mainnet.ts` / `perc-deployment.ts` | Deployed program addresses, byte lengths and hashes |
| `perc-governance.ts` | Decoding of the governance program's realm, proposal and pool accounts (closed program) |
| `perc-vault-tx.ts` / `perc-vault.ts` | Shared-vault transaction builders and share arithmetic |
| `perc-metric.ts` | Metric-feed terms, bounds and account decoding |
| `perc-reader.ts` / `perc-reader-net.ts` / `perc-reader-load.ts` | The page around the Lean transaction reader |
| `perc-swap.ts` / `perc-swap-check.ts` / `perc-swap-run.ts` | Swap rules, the two checks before signing (tests, no Lean proof), and one swap from the button to Solana's answer |
| `perc-sizes.ts` / `perc-past.ts` / `perc-live-chart.ts` / `perc-chart-motion.ts` | Chart sizes and ranges, older candles, live trades, movement |
| `perc-farm-tx.ts` / `perc-farm-chain.ts` | Farms transaction builders and account decoding (closed program) |

## Trust boundaries

- A ticker or a submitted signature is not verification. Check program ownership, market, collateral, pool, oracle and transaction success.
- Market trades fill against a creator-funded pool. This is not a resting-order exchange.
- A market's collateral is USDC or PERC, both six decimals, fixed at launch. Paying with SOL is a separate swap, not SOL margin.
- Feed freshness is checked separately from chart freshness. The current age threshold is 120 seconds.
- Activity prices are the market prices requested by the pool, not a claim about the exact execution price.
- The public keeper module is not an operational liquidation service and has no signing key.
- Governance was a separate program compiled from Lean and is closed on mainnet, like Farms. Neither ever controlled the trading programs or any market's parameters. Their source, proofs and tests stay in this repository.
- Programs with an upgrade authority (patched vault, metric feeds) can be replaced by one PERC key. See the [threat model](threat-model.md).

See [verification](verification.md) for receipt and program checks, [research](research.md) for the scope of the proofs and the [threat model](threat-model.md) for roles and trust boundaries.