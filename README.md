# PERC

![Client tests](https://github.com/SolanaPerc/perc/actions/workflows/client.yml/badge.svg)

Solana perpetual-market client for Percolator, with conditional-market governance research in Lean 4.

[Website](https://solanapercolator.com) · [Upstream engine](https://github.com/aeyakovenko/percolator-lean)

[Architecture](docs/architecture.md) · [Verification](docs/verification.md) · [Lean research](docs/research.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## Status

The PERC core, oracle adapter and matcher are deployed on Solana mainnet. Markets use USDC collateral and creator-funded pools. The first SOL market has confirmed launch, long, short, withdrawal and liquidation transactions.

- [First SOL market](https://solscan.io/account/KmhgTep2JN4UvtGefrF9gyBHWnQ4fgx2TF5P9EBJNzT)
- [First mainnet liquidation](https://solscan.io/tx/4AyfyT6cyEMJPiMFzS2FSUKfeq182burVuLNKi8nQmY6AtFViUojGoWEzHpE8qLToim7NhQEA2BSavf7NCY489Xp)

The deployed engine is experimental and has not had an independent security review. The completed real-money trading test used 10x; 100x and 500x have not passed a real-money trading test. Governance is research software, not deployed or connected to trading. Resting orders, scheduled funding and automatic fee burns are not implemented.

## Mainnet programs

| Program | Address |
| --- | --- |
| Core | `CD8iXoY6WgHvmmeULEcu1KdecKsEGucxD7YfkGEEnG4H` |
| Oracle adapter | `5iwrujMGjp2v1JvYuAnEmEn29BZaaN16E2qN63zSHLFV` |
| Matcher | `7DeXwEVJwoVtzq2A3ZYBH986NnUhjFX8QaDwoGcAfkrg` |

The program lengths and SHA-256 hashes are in `src/lib/perc-mainnet.ts`. Upstream client constants may name upstream deployments; use PERC's explicit network configuration for PERC markets.

## Source layout

```text
src/lib/                         client rules, account parsers and transaction builders
src/test/                        unit tests and public chain fixtures
programs/pumpfolio-perps/client/  vendored upstream client and its license
programs/perc-governance/         Lean decision rules and proofs
```

`perp-launch-tx.ts` and `perp-trade-tx.ts` build unsigned wallet transactions. `perp-trade.ts` verifies pool, feed and account layouts. `perp-activity.ts` reads market-specific trades and liquidations from successful transactions. `perp-keeper.ts` contains liquidation eligibility rules, not the hosted signing service. `perp-live.ts` reads external reference data, not PERC executions.

This repository is the public client and proof package, not the hosted website or its private operational services. It contains no deployment keys or signing service. Nothing here automatically sends transactions.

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
lake build
```

`PercGov` includes TWAP observations, proposal decisions, conditional-market settlement and machine-word refinements. These proofs do not establish deployment safety or audit the full trading system.

## Fees

Available launches pay all market trade fees to their creator; PERC has no team share. An automatic PERC-buy-and-burn destination is planned for new markets. It remains unavailable until the complete claim, purchase and burn path is implemented and rehearsed. Existing fee recipients are unchanged. A site-managed wallet must not be described as a trustless on-chain lock.

## Verification

Read account ownership and program data on Solana; compare program hashes with `perc-mainnet.ts`. Check each transaction's success, accounts and instructions rather than treating a submitted signature as confirmation. A ticker alone does not verify a market or its execution price.

## Attribution and licensing

The vendored Percolator client retains its upstream Apache-2.0 license at `programs/pumpfolio-perps/client/LICENSE`. PERC is an independent interface, not endorsed by Toly or Solana Labs. No additional license is granted here for PERC-authored code.
