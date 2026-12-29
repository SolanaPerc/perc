# Verification

## Public evidence

| Evidence | Solana reference |
| --- | --- |
| First SOL market | [Market account](https://solscan.io/account/KmhgTep2JN4UvtGefrF9gyBHWnQ4fgx2TF5P9EBJNzT) |
| First mainnet liquidation | [Confirmed transaction](https://solscan.io/tx/4AyfyT6cyEMJPiMFzS2FSUKfeq182burVuLNKi8nQmY6AtFViUojGoWEzHpE8qLToim7NhQEA2BSavf7NCY489Xp) |

These are project-funded test receipts, not evidence of outside trading volume or adoption. The completed real-money trading test used 10x. A 100x choice does not prove real-money safety at 100x. Measured on a private chain with the mainnet programs, a 100 USDC pool and a 0.1% fee, the most a trader could open was 9.7x, 18.9x and 78.5x on 10x, 20x and 100x markets; no order filled on a 500x market, so 500x is not offered.

## Verify the programs

The short way, with no keys and no Solana tools:

```sh
sh scripts/verify-programs.sh
```

By hand:

1. Use a Solana mainnet RPC and check its genesis hash against `PERC_MAINNET_GENESIS` in `src/lib/perc-mainnet.ts`.
2. Read the program accounts listed in [deployments](deployments.md). Check that they are executable and inspect their loader and program-data accounts.
3. Inspect upgrade authority on chain rather than relying on repository text.
4. With the Solana CLI, dump each deployed program and compare its byte length and SHA-256 digest with `PERC_MAINNET_PROGRAMS`.

```sh
solana program dump --url mainnet-beta CD8iXoY6WgHvmmeULEcu1KdecKsEGucxD7YfkGEEnG4H core.so
wc -c core.so
sha256sum core.so
```

Repeat for every address in [deployments](deployments.md). A matching hash identifies bytes; it is not an independent security audit. To go from source to those bytes, see [reproducible builds](reproducible-builds.md).

## Verify governance, the vault and the metric markets

The realm, vault and market addresses and the transactions that opened them are in [deployments](deployments.md), copied from the receipt files under `scripts/`. Read each account on Solana and check its owner is the program listed; `src/lib/perc-governance.ts` decodes the governance accounts.

## Verify a transaction

- Check that the transaction is confirmed or finalized and its execution error is null.
- Check the invoked program addresses and market accounts, not only the memo or ticker.
- Inspect instructions, token balance changes and inner instructions.
- For a liquidation, check the affected account and resulting position. A submitted signature alone does not prove closure.
- For a withdrawal, check the actual recipient and token balance change.

## Tests and their limits

```sh
bun install --frozen-lockfile
bun run check     # type check, lint, link check, tests with coverage
```

Tests exercise account fixtures, transaction-builder parity, activity parsing, margin checks and safety gates. They do not broadcast transactions or require wallet credentials. Some fixtures come from a private chain; passing them is not a new mainnet receipt.

CI runs the same command for pushes and pull requests. Read the job result on the exact commit; the existence of a workflow does not mean it passed.