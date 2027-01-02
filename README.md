# PERC

[![Client checks](https://github.com/SolanaPerc/perc/actions/workflows/client.yml/badge.svg)](https://github.com/SolanaPerc/perc/actions/workflows/client.yml)
[![Lean proofs](https://github.com/SolanaPerc/perc/actions/workflows/lean.yml/badge.svg)](https://github.com/SolanaPerc/perc/actions/workflows/lean.yml)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Programs: verify from chain](https://img.shields.io/badge/mainnet%20programs-sh%20scripts%2Fverify--programs.sh-informational)](docs/deployments.md)

PERC is a launchpad and trading client for perpetual markets on Solana mainnet. Markets run on Anatoly Yakovenko's
[Lean Percolator](https://github.com/aeyakovenko/percolator-lean) engine, deployed unchanged. PERC is independent of
the engine's author and of Solana, and is not endorsed by either.

This repository holds what can be checked without trusting the hosted site: the market rules, account parsers and
unsigned transaction builders with their tests; the Lean 4 governance and vault packages with their proofs; the
Rust programs PERC wrote; and the scripts that compare every deployed program with its recorded fingerprint.

**No independent security review has been done on any of it.** See [Security](SECURITY.md) and the
[threat model](docs/threat-model.md).

## SOL is live

SOL's new market is [open to everybody](https://solanapercolator.com/sol-beta) since 2 January 2027: long or short on SOL
with up to 3x, in USDC, from your own wallet. Nobody can change the four programs under it, PERC included, and one
command shows that for yourself:

```sh
PERC_MANIFEST=docs/sol-market.json sh scripts/verify-programs.sh
```

It is a beta with small limits and no outside audit. What it costs, what can go wrong, every address, and how to build the
four programs from their public source: **[SOL's market](docs/sol-market.md)**.

Bitcoin is coming.

[Site](https://solanapercolator.com) · [SOL's market](docs/sol-market.md) · [Deployments](docs/deployments.md) · [Threat model](docs/threat-model.md) · [Reproducible builds](docs/reproducible-builds.md) · [HTTP API](docs/perc-api.md)

## Architecture

```mermaid
flowchart LR
  subgraph repo["This repository"]
    rules["Rules and limits<br/>perp-launch · perp-trade · perp-keeper"]
    build["Unsigned transaction builders<br/>perp-launch-tx · perp-trade-tx · perc-vault-tx"]
    parse["Account parsers and verifiers<br/>perp-trade · perp-activity · perc-governance"]
    lean["Lean 4 packages<br/>perc-governance · perc-vault"]
  end
  wallet(["User wallet"])
  hosted["Hosted services (not in this repository)<br/>liquidation runner · fee burn · price posters"]
  subgraph chain["Solana mainnet"]
    core["Core<br/>holds margin, enforces market rules"]
    link["Price link"]
    pool["Pool (matcher)"]
    vault["Shared vault"]
    feeds["PERC price accounts<br/>coin and metric feeds"]
  end
  pyth(["Pyth price accounts"])

  rules --> build
  build -- "unsigned transaction" --> wallet
  wallet -- "rehearse, sign, send" --> core
  core --> link
  core --> pool
  vault -- "owns a pool" --> pool
  pyth --> link
  feeds --> link
  hosted -- "site-held keys" --> core
  hosted -- "posts prices" --> feeds
  wallet --> vault
  chain -- "account data" --> parse
```

PERC's markets have no order book yet: an order fills against one pool at the price account's price plus the pool's quote.
The groundwork for a book beside the pool is here as tests: [limit orders beside a pool](programs/limit-book-tests/README.md).
Details: [architecture](docs/architecture.md).

## Status

Four classes, kept apart everywhere in this repository:

| Class | What is in it |
| --- | --- |
| **Live, beta** | [SOL's market](docs/sol-market.md) on the new engine: four programs that nobody can change. |
| **Deployed, closing** | The markets on PERC's earlier engine. The site opens nothing new in them; closing and withdrawing work as before. Positions should be closed before 8 January 2027. Real-money receipts: [verification](docs/verification.md). |
| **Deployed and in use** | PERC's coin price accounts; the fee burn. |
| **Deployed, experimental** | The patched shared vault (one vault, 10 USDC cap, no new deposits on the site) and metric feeds (three markets with 1 USDC pools). Both can still be replaced by one PERC key and neither is reviewed. |
| **Research** | Lean theorems about models (`PercGov`, `PercVault`), Fair Launch allocation (no program), the earlier unpatched vault program (deployed, unused). |
| **Closed** | Governance and Farms. Nothing was left in them. Their source, proofs and builds stay here: [closed programs](docs/deployments.md#closed-programs). |

The full record, with what was run where, is [docs/perc-state.md](docs/perc-state.md).

## Mainnet programs

SOL's market, all written in Lean 4:

| Program | Address | Origin | Upgrade authority | Status |
| --- | --- | --- | --- | --- |
| Engine | `G2SfqTdnJdBi5GGP1izhtvcbdX1fJ9Qjyx4xtRpqC1CJ` | Upstream engine, unchanged | none | In use |
| Price link | `9WL8yxfLsh3cNyXn2vA13E9dg63r2p6W2WnhwwT8AYVc` | Upstream engine, unchanged | none | In use |
| Pool | `8zEU38qiGHANWNuZ97K8Aqpj49hsiSEU1nB2JNtwzbsw` | Upstream engine, unchanged | none | In use |
| Price program | `B3XEskzFTtck5w8VcWQpp32VnVRQWr671PK6pDnREFdq` | PERC's own code | none | In use |

Before it:

| Program | Address | Origin | Upgrade authority | Status |
| --- | --- | --- | --- | --- |
| Core | `CD8iXoY6WgHvmmeULEcu1KdecKsEGucxD7YfkGEEnG4H` | Upstream engine, unchanged | none | Markets closing |
| Price link | `5iwrujMGjp2v1JvYuAnEmEn29BZaaN16E2qN63zSHLFV` | Upstream engine, unchanged | none | Markets closing |
| Pool | `7DeXwEVJwoVtzq2A3ZYBH986NnUhjFX8QaDwoGcAfkrg` | Upstream engine, unchanged | none | Markets closing |
| Trading vault | `37e2nhoxrzRPFysHd7F3kTva1k1BHu9u1GUQeUHDSmTp` | Upstream engine, unchanged | none | Unused; superseded by the patched vault |
| Price accounts | `83RJbxVc5AViAdedES6B3njfScLHN9WJzHZeBQLYiYMh` | PERC's own code | none | In use; prices posted by a site-held key |
| Trading vault (patched) | `56znbX2QbED7GoPYDRjw7Y8RGPnBGoVTEzYtCKjZ51h7` | Upstream engine, unchanged | `7N3v…qiZB` (PERC, single key) | Experimental; one vault, 10 USDC cap |
| Metric feeds | `2eeNrUqBaZGMcLQDLDsW9iiNChxEB729XTV9nswtuj7z` | PERC's own code | `7N3v…qiZB` (PERC, single key) | Experimental; three markets |

Addresses, code accounts, the closed programs, receipts for the vault and the metric markets:
[docs/deployments.md](docs/deployments.md). Machine-readable: [docs/perc-deployment.json](docs/perc-deployment.json) and, for
SOL's market, [docs/sol-market.json](docs/sol-market.json).

## Verify

Read every program back from Solana and compare its bytes, length and upgrade authority with the tables above.
Needs `curl`, `jq`, `base64`, `od` and `sha256sum`; no keys and no Solana tools.

```sh
PERC_MANIFEST=docs/sol-market.json sh scripts/verify-programs.sh    # the four programs of SOL's market
sh scripts/verify-programs.sh                                       # all others; add <your RPC URL> to use your own
```

A match identifies bytes. It does not show that the source produces those bytes (see
[reproducible builds](docs/reproducible-builds.md)), that the code is safe, or that anyone reviewed it.

## Quick start

Requires [Bun](https://bun.sh) 1.4.5, the version CI uses.

```sh
bun install --frozen-lockfile
bun run test         # 80 test files: builders against the vendored engine client, parsers against recorded chain data
bun run typecheck    # strict TypeScript over src/ and the self-contained scripts (CONTRIBUTING.md lists the four left out, with reasons)
bun run lint         # oxlint, warnings fail
bun run coverage     # the same tests with a v8 coverage table for src/lib
bun run docs:check   # every relative link in the Markdown files resolves
```

Lean (install [elan](https://github.com/leanprover/elan); the packages pin Lean 4.36.0):

```sh
cd programs/perc-governance && lake build --wfail              # rules and proofs, no dependencies
cd onchain && lake build --wfail                               # the program on lean-svm
cd ../../perc-vault && lake build --wfail && lake env lean scripts/AxiomAudit.lean
```

Compile the governance program to Solana bytes, compare with the recorded fingerprints and run it in LiteSVM
(local virtual machine, nothing is sent):

```sh
bash programs/perc-governance/scripts/build-onchain.sh /tmp/perc-gov
cd programs/perc-governance/runner
PERC_SO=/tmp/perc-gov/out/perc_governance.so PERC_CORE_SO=/tmp/perc-gov/out/perc_governance_core.so \
PERC_POOLS_SO=/tmp/perc-gov/out/perc_governance_pools.so cargo test --locked
```

## Proofs and checks in their own repositories

| Repository | What it shows |
| --- | --- |
| [perc-pool](https://github.com/SolanaPerc/perc-pool) | PERC's coming shared pool, a program in Lean 4 that puts one treasury behind many markets. Fifteen promises about its money, limits and waiting times, proved for every history of transactions in lean-svm's model of Solana. In development, not deployed |
| [perc-pool-oracle](https://github.com/SolanaPerc/perc-pool-oracle) | Price programs in Lean 4 that read a trading pool and need no key, with their proofs and the conditions they rest on. The one in [`many-coin`](https://github.com/SolanaPerc/perc-pool-oracle/tree/684183175bd505c13d73b6cddc5eaa1d88e4512d/many-coin) is the price program of [SOL's market](docs/sol-market.md) |
| [tx-reader-lean](https://github.com/SolanaPerc/tx-reader-lean) | Reads a whole Solana transaction before it is signed. Written in Lean 4, with proofs that what is read is exactly what gets signed and that no instruction is left out. The site's [/reader](https://solanapercolator.com/reader) runs it in the browser |
| [issue-478-check](https://github.com/SolanaPerc/issue-478-check) | The attack of [issue 478](https://github.com/aeyakovenko/percolator-lean/issues/478) of the engine, inside one transaction, run on the compiled engine before and after its author's fix. Tests, not a proof |

Each one says in its README what is proved or tested, what is not, and how to run it.

## Tests and coverage

| Check | Where it runs | What it covers |
| --- | --- | --- |
| Client tests | `client.yml`, every push and pull request | Transaction construction byte for byte against the vendored engine client; account parsing against recorded mainnet and private-chain accounts; liquidation eligibility; launch guards; the checks before a wallet signs a swap, on recorded swaps; charts; governance account layout and live-record decoding; fee and burn rules |
| Type check, lint, link check, coverage | `client.yml` | Coverage is printed in each run's summary and uploaded as an artifact; no threshold is claimed |
| Metric feeds and Farms rebuilt from source and compared with the recorded size and SHA-256 | `rust.yml` | Covers two of PERC's three Rust programs; the coin price-account program is not rebuilt in CI |
| Lean rules and proofs | `lean.yml`, `verify.yml` | `lake build --wfail` for `PercGov`, `PercChain` and `PercVault`, with axiom audits (that of `PercGov` runs in `verify.yml`) |
| Compiled program | `lean.yml` | Every entry of `onchain/programs.json` recompiled and compared by size and SHA-256, then run in LiteSVM beside the engine's own bytes |

A passing fixture test is not a mainnet transaction, and a theorem about a model is not a statement about deployed
bytes. [docs/perc-audit.md](docs/perc-audit.md) lists what is tested and what is not.

## Repository layout

```text
src/lib/                          rules, account parsers, unsigned transaction builders, HTTP SDK
src/test/                         unit tests and recorded chain fixtures
programs/pumpfolio-perps/client/  vendored upstream engine client (Apache-2.0)
programs/perc-governance/         Lean rules and proofs of a closed program; onchain/ is its source; runner/ is LiteSVM
programs/perc-vault/              shared-vault share accounting and Fair Launch allocation in Lean (model only)
programs/perc-feed/               PERC's coin price-account program (Rust)
programs/perc-metric/             PERC's metric-feed program (Rust) with its LiteSVM runner
programs/perc-farm-solana/        PERC's Farms program (Rust), closed on mainnet
programs/sol-market/               the four programs of SOL's market: where their source is, how to build them, fingerprints
programs/limit-book-tests/        the engine's own limit order book beside a pool, built from public source and run in LiteSVM (tests)
scripts/verify-programs.sh        read-only comparison of deployed programs with recorded fingerprints
scripts/verify-all.sh             every proof, audit, differential test and fingerprint check in one command
programs/perc-oracle              Lean models of the two price programs, their theorems and test vectors
scripts/rebuild-engine.sh         rebuilds the three engine programs from upstream source
scripts/perc-mainnet/             the scripts that opened governance and the vault, with their receipts
docs/                             deployments, threat model, reproducible builds, API, state and audit records
```

The hosted website, its database and its signing services are not here, and no key is. One hosted pass is published
so its guards can be read: `src/lib/perc-pump-burn.server.ts`.

## Documentation

| Topic | Document |
| --- | --- |
| Where PERC stands, in plain words | [status](docs/status.md) |
| SOL's market: limits, costs, addresses, and how to check it on Solana | [SOL's market](docs/sol-market.md) |
| What is deployed, with addresses and receipts | [deployments](docs/deployments.md) |
| Who can do what, and what is assumed | [threat model](docs/threat-model.md) · [trust assumptions](docs/trust.md) |
| Rebuilding deployed programs yourself | [reproducible builds](docs/reproducible-builds.md) · [build provenance](docs/perc-build-provenance.md) |
| Checking a market or a transaction | [verification](docs/verification.md) · [a swap before the wallet is asked](docs/perc-swap-check.md) · [the transaction reader](docs/perc-reader.md) |
| How the site's charts work | [charts](docs/perc-charts.md) |
| Governance design and its limits | [pools](docs/perc-governance-pools.md) · [engine integration](docs/perc-governance-integration.md) · [Lean research](docs/research.md) |
| Shared vault | [design](docs/perc-shared-vault-design.md) · [test record](docs/perc-vault-test.md) |
| Known engine defect and migration | [stale-price migration](docs/perc-stale-price-migration.md) · [upstream tracking](docs/perc-upstream.md) |
| Public data | [HTTP API](docs/perc-api.md) · [TypeScript SDK](docs/perc-sdk.md) · [MCP server](docs/perc-mcp.md) |
| What PERC wrote and what it runs unchanged | [built](docs/perc-built.md) |

## Fees and margin

A market's trade fee (0%, 0.1%, 0.3% or 1%) and the one key that may claim it are fixed at creation; PERC takes no
share. The recipient is either the launching wallet or the burn wallet
`AiuArpbT8trMWLguuK6oY2MdrGYFZRgHqRNmeCFTKiv9`, whose hosted runner swaps USDC fees for PERC and burns it. The
destination is fixed on chain; the swap and burn are the site's conduct, shown by receipts, not an on-chain lock
(`perp-fees.ts`, `perp-burn-tx.ts`).

A market is margined in one coin fixed at launch: USDC, or PERC
(`2egvfkeDNvEShcRkRCyWitcm7eR5pRxJaarHyyXRperc`, 6 decimals, no mint or freeze authority). Coin-market, Meteora
and pump.fun fee rules are in `perc-meme.ts`, `perc-meteora.ts`, `perc-fuel.ts` and `perc-pump-burn.ts`.

## Contributing and security

[Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · report vulnerabilities privately through
[Security](SECURITY.md).

## License

Apache-2.0: [LICENSE](LICENSE), [NOTICE](NOTICE). The vendored Percolator client keeps its upstream Apache-2.0
license at `programs/pumpfolio-perps/client/LICENSE`.
