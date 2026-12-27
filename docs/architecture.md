# Architecture

PERC is a client for Percolator perpetual markets on Solana. This repository contains unsigned transaction builders, account readers, eligibility rules and separate Lean governance research. It does not contain the hosted signing or indexing services.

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
| `perc-mainnet.ts` | Deployed program addresses, byte lengths and hashes |

## Trust boundaries

- A ticker or a submitted signature is not verification. Check program ownership, market, collateral, pool, oracle and transaction success.
- Market trades fill against a creator-funded pool. This is not a resting-order exchange.
- Mainnet collateral is six-decimal USDC. Paying with SOL is a separate swap, not SOL margin.
- Feed freshness is checked separately from chart freshness. The current age threshold is 120 seconds.
- Activity prices are the market prices requested by the pool, not a claim about the exact execution price.
- The public keeper module is not an operational liquidation service and has no signing key.
- Lean governance is a separate model. It is not deployed or connected to the trading programs.

See [verification](verification.md) for receipt and program checks and [research](research.md) for the scope of the proofs.