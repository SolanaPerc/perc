# Deployments

Everything PERC has on Solana mainnet, by class. Generated from `scripts/verify-programs.sh` and the receipt files
in this repository when the public copy is built, so the table and the script cannot disagree.

Check all of it yourself: `sh scripts/verify-programs.sh`. Genesis hash of the network:
`5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d`.

## Programs

| Program | Address | Code account | Bytes | SHA-256 | Upgrade authority | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Core | `CD8iXoY6WgHvmmeULEcu1KdecKsEGucxD7YfkGEEnG4H` | `Eb36Xtr8mUff22s5jfXfhHoiHkj66LkCYKogeeKaSpvP` | 113,664 | `a79323f143268571169ff496118d9e8149e0eb942297a40779e5280d0d947e26` | none | In use |
| Price link | `5iwrujMGjp2v1JvYuAnEmEn29BZaaN16E2qN63zSHLFV` | `2xv3jKu7TCAHrgpYGS31HZ3JMAVQUkQCis2xGjNJGrB3` | 25,152 | `2b4c1e5a6cffe48634e00213b1ff4a4a5c15350a540b7c4b0dc0b957beba4182` | none | In use |
| Pool | `7DeXwEVJwoVtzq2A3ZYBH986NnUhjFX8QaDwoGcAfkrg` | `5dvAUUMjxs5RtfwexN8kYpExofJpWQoCtkh4de1ndbR4` | 35,472 | `763e3465f58fa70bfe94f40ab688420fdfd240a9e89bbb52ea3fa634757990bc` | none | In use |
| Trading vault | `37e2nhoxrzRPFysHd7F3kTva1k1BHu9u1GUQeUHDSmTp` | `Cb8ZA6FAg7472wtS4XtXhyCSDaiN5cDY2JbLgs8VjPqb` | 69,120 | `abffc0196a2bdc86a626a7eb5907c8e02cafad9fe3747482a328303d870ec4e2` | none | Unused; superseded by the patched vault |
| Price accounts | `83RJbxVc5AViAdedES6B3njfScLHN9WJzHZeBQLYiYMh` | `4W3A8fSJVM7tC8A1m6ywrQoimM1WFw76gzqWA2YXvFjv` | 67,432 | `1c8e2864e8392515a980c9983b3e0dc90878017aea2bd2ecb8b2fe112f843d6f` | none | In use; prices posted by a site-held key |
| Governance (Lean) | `EZdZk9MtAW4PtfYQPoBRZYsgvmBSTN6Bkrs2AhQH5j9n` | `9JA4u5yEULZyrvK7gMGMFhzwHZkik62qR3J3MzJX8dJf` | 39,936 | `2dbfe7cf93d063b13012b29ab265518b6ce22a7a7f243bbb7b93d018d502a1a1` | `7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB` — replaceable | Experimental; one USDC realm open, no proposal yet |
| Farms | `5D5L4tTaPFKjdQvvg3gc7T3ib2T7f1YLP4kXcTGtYnsT` | `GRXpTkhh3yYrjWC1hDq4e5aknNhJdRorKqa2NBMPM66m` | 96,232 | `71e1048821eef842d72266d6a78822558711089dc3764feb06c80552395f326d` | `7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB` — replaceable | Experimental |
| Trading vault (patched) | `56znbX2QbED7GoPYDRjw7Y8RGPnBGoVTEzYtCKjZ51h7` | `46EF8pHQBt4ZragGG7zTbXVEGKFAuADKZk8Zap5JGwmE` | 74,192 | `18aaa6b5efe8f7898950f5e7e006977842bf1ed4549540017b70e8952fe4af86` | `7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB` — replaceable | Experimental; one vault, 10 USDC cap |
| Metric feeds | `2eeNrUqBaZGMcLQDLDsW9iiNChxEB729XTV9nswtuj7z` | `43eepXPnFZ7Z52VjFjFR3t4Q9mTeXfPtjoNZDiQCb6D9` | 77,560 | `e17bfcac88745fcc727c2ff7ef5d94abb2bf305270e3e513a6675d64cb330881` | `7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB` — replaceable | Experimental; three markets |

The one remaining upgrade authority is `7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB`, a single key held by PERC
(not a multisig, no timelock). It can replace the code of every program marked replaceable above. See the
[threat model](threat-model.md).

## Deployed and in use

| What | Address | Evidence |
| --- | --- | --- |
| First SOL market (USDC) | `KmhgTep2JN4UvtGefrF9gyBHWnQ4fgx2TF5P9EBJNzT` | [account](https://solscan.io/account/KmhgTep2JN4UvtGefrF9gyBHWnQ4fgx2TF5P9EBJNzT) |
| First market margined in PERC | `3PAK7dqyJwfuVSHXFpEcbyqrGFmAqCGh3J5qpbkgZsF7` | [account](https://solscan.io/account/3PAK7dqyJwfuVSHXFpEcbyqrGFmAqCGh3J5qpbkgZsF7) |
| First mainnet liquidation | | [transaction](https://solscan.io/tx/4AyfyT6cyEMJPiMFzS2FSUKfeq182burVuLNKi8nQmY6AtFViUojGoWEzHpE8qLToim7NhQEA2BSavf7NCY489Xp) |
| Account round trip and screen click-through | | `scripts/perc-mainnet/account-receipts.json`, `scripts/perc-mainnet/ui-click-receipts.json` |

These are project-funded tests. They show the path works; they are not evidence of outside volume.

## Deployed, experimental

### Governance (compiled from Lean)

| Field | Value |
| --- | --- |
| Program | `EZdZk9MtAW4PtfYQPoBRZYsgvmBSTN6Bkrs2AhQH5j9n` |
| Realm | `9FzNMBnpfJ5whdxnj4LxNqRJRtvzKMrZKk5u39DwATtJ` |
| Depth record | `Evs5Zp5pAyuaPu3ej8n4vCwpeDuCvCwtrrBiNwmCnQx1` |
| Opening transaction | [`3h2F1jXQ12fAnYPie3PokSscCVfbtSd7upbcuw9LRPBDbccFo8e6rmLaAjJE74WBWyxGVXS44XYduy3hnSVPg7GE`](https://solscan.io/tx/3h2F1jXQ12fAnYPie3PokSscCVfbtSd7upbcuw9LRPBDbccFo8e6rmLaAjJE74WBWyxGVXS44XYduy3hnSVPg7GE) |
| Money | USDC (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`) |
| Reference market | `KmhgTep2JN4UvtGefrF9gyBHWnQ4fgx2TF5P9EBJNzT` on Core `CD8iXoY6WgHvmmeULEcu1KdecKsEGucxD7YfkGEEnG4H` |
| Opened | 2026-12-29 00:45 UTC |

Source: `programs/perc-governance/onchain`; the deployed bytes are the `perc_governance_pools.so` entry of
`onchain/programs.json`. Opening script and receipt: `scripts/perc-mainnet/open-governance.ts`,
`scripts/perc-mainnet/governance-receipts.json`. Proved: account proofs for ops 0 and 29; ops 21, 24, 25, 26 and 30
each pass the toolkit's read-bounds check alone. Not proved: the other handlers, and no whole-program read-bounds
certificate exists at this toolkit revision. Design and known limits: [perc-governance-pools.md](perc-governance-pools.md).

### Shared vault (patched upstream program)

| Field | Value |
| --- | --- |
| Program | `56znbX2QbED7GoPYDRjw7Y8RGPnBGoVTEzYtCKjZ51h7` |
| Vault | `9euC1pbQ4iHmyv3KYqfvDQ2Loj93HAsToPbxZgSQKcrK` |
| Market it backs | `4hEopW7M3V1czUtAHQHL5rQL5o89ntCbNtZdMUKbBJ1Y` (SOL, 10x) |
| Deposit cap | 10.00 USDC |
| Opened | 2026-12-29 00:13 UTC |

Receipts for each opening step: `scripts/perc-mainnet/vault-receipts.json`. Private-chain record:
[perc-vault-test.md](perc-vault-test.md). The engine's stale-price defect is not fixed by the vault.

### Metric feeds

Program `2eeNrUqBaZGMcLQDLDsW9iiNChxEB729XTV9nswtuj7z`. Three feeds, each pricing one market with a 1 USDC pool:

| Feed | Market |
| --- | --- |
| holders | `8uj4upvoM7a32iKEHcMjsqp5HHYhKhS8rbmyEisj2Xyn` |
| volume | `2Hf5fCACSCtuq98zrsLS2HK7MnBwRe1QujyjvoQpByZa` |
| profit | `2JdUiQmxiqBe3CGy97FrTKqz7vqm729cyRUvrjVpkqPr` |

Receipts: `scripts/perc-metric/open-receipts.json`. One site-held key decides every number inside each feed's
bounds; the program cannot check a number. This is not an independent oracle.

### Farms

Program in `programs/perc-farm-solana`; address and fingerprint in the table above. Stakes, exits and new rounds
are wallet-signed; the site holds no farm key.

## Deployed, unused

The first vault program (`37e2nhoxrzRPFysHd7F3kTva1k1BHu9u1GUQeUHDSmTp`) has no upgrade authority and is superseded
by its author's later patch. PERC has opened no vault with it and builds no transaction for it.

## Research only

`PercGov` and `PercVault` theorems are about models. Fair Launch has no program. Nothing here is on devnet or
mainnet beyond what this page lists.
