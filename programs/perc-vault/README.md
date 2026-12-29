# perc-vault

Share accounting for a shared liquidity vault and the allocation rule of a Fair Launch raise, stated and proved in
Lean 4 with no dependencies.

**Status: model only.** These Lean rules are not a program and nothing built from them is on Solana. The vaults on
Solana are the engine author's program, which is not derived from these rules.

The engine author's own `PercolatorVault` program is a separate thing: PERC deployed it on mainnet at
`37e2nhoxrzRPFysHd7F3kTva1k1BHu9u1GUQeUHDSmTp` on 28 Dec 2026, read back byte for byte with no upgrade key. It is
**unused** — no vault has been opened, no deposit screen exists, and it must not take public deposits. Its author
patched it on 22 Dec and removed it from his repository on 23 Dec; PERC's copy is the 18 Dec revision. The
private-chain run of it with the mainnet engine is in `docs/perc-vault-test.md`.

The author's patched revision is deployed separately at `56znbX2QbED7GoPYDRjw7Y8RGPnBGoVTEzYtCKjZ51h7` (replaceable by
PERC's deploy wallet, unreviewed). One vault with a 10 USDC cap is open with it since 29 Dec 2026; see
`docs/perc-vault-test.md`.

| File | What it states |
| --- | --- |
| `PercVault/Shares.lean` | Shares minted and coins paid are rounded against the person acting; a deposit or a withdrawal never lowers the value behind the other holders' shares; depositing and withdrawing at once, or splitting a withdrawal, gains nothing |
| `PercVault/Sequence.lean` | The same over any sequence of deposits and withdrawals, by anyone, in any order: the coins behind each share never fall, and a holder who waits is paid at least as much. The first deposit (no shares yet) is not specified |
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
