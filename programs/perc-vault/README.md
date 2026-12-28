# perc-vault

Share accounting for a shared liquidity vault and the allocation rule of a Fair Launch raise, stated and proved in
Lean 4 with no dependencies.

**Status: rules only.** No vault or Fair Launch program exists on Solana. Nothing here takes deposits.

| File | What it states |
| --- | --- |
| `PercVault/Shares.lean` | Shares minted and coins paid are rounded against the person acting; a deposit or a withdrawal never lowers the value behind the other holders' shares; depositing and withdrawing at once, or splitting a withdrawal, gains nothing |
| `PercVault/FairLaunch.lean` | Every committed coin is charged or refunded; a missed target refunds everyone in full; allocations never exceed the cap; one ratio for everyone |

The same arithmetic in TypeScript, with tests that also run the proved properties on generated cases:
`src/lib/perc-vault.ts`.

## Check

```sh
lake build --wfail
lake env lean scripts/AxiomAudit.lean   # only propext and Quot.sound
```

## What is not covered

- The vault's value comes from the engine's pool (capital, locked margin, the pool's open result). That reading, and
  what trading does to it, is outside these theorems.
- The withdrawal queue's ordering and waiting period.
- Any program. A proof about arithmetic is not a proof about deployed code.
