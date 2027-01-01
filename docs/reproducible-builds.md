# Reproducible builds

How to rebuild each deployed program from source and compare it with Solana. Expected fingerprints are in
[deployments](deployments.md) and `docs/perc-deployment.json`; `sh scripts/verify-programs.sh` reads the deployed
side. None of these steps needs a key or sends anything.

PERC has run every build below. **Nobody outside PERC has reported repeating one.** If you do, an issue with your
machine, toolchain versions and resulting hashes is welcome, whether they match or not.

## Toolchains

| Tool | Version | Used for |
| --- | --- | --- |
| Lean | 4.36.0 (`lean-toolchain` files; install through elan) | Engine, governance, vault models |
| lean-svm | `d3694c162d7f2921cbada334524c6052174c962c` | Engine programs (upstream's own pin) |
| lean-svm | `dea58dfc7b09bc3f39b1624c7b47a2e7fb626cc5` | Governance program (`onchain/lakefile.toml`) |
| percolator-lean | `a0f07682dd3add187260e7fa8e16fa7c1adcffb2` | Core, Price link, Pool, first vault |
| percolator-lean | `5dc01fcbe5c19e0016ae529cfa8b33c9ddaf4706` | Patched vault |
| iris-lean / batteries / quote4 | `40e64184…` / `b4b25a38…` / `ff055a2f…` (full values in `scripts/rebuild-engine.sh`) | Engine dependencies |
| Anza platform-tools | v1.59, target `sbpfv3-solana-solana` | Metric feeds, Farms |
| cargo-build-sbf | 4.3.0, `--tools-version v1.57 --arch v3` | Coin price accounts |
| Bun | 1.3 or newer (CI pins 1.4.5) | Client tests |
| Rust | stable | LiteSVM runners |

Lockfiles are committed: `bun.lock`, each program's `Cargo.lock`, and the Lake pins named above.

## Engine: Core, Price link, Pool

```sh
bash scripts/rebuild-engine.sh /tmp/perc-engine     # about ten minutes on eight cores
sh scripts/verify-programs.sh
```

The script fetches the five source archives at the revisions above, builds, and prints three SHA-256 values. They
must equal the `core`, `adapter` and `matcher` rows. Record of PERC's own runs: [build provenance](perc-build-provenance.md).

## Governance

```sh
bash programs/perc-governance/scripts/build-onchain.sh /tmp/perc-gov   # about twenty minutes the first time
```

It compiles every entry of `programs/perc-governance/onchain/programs.json` with `--certify` and fails unless size
and SHA-256 match the file. The program that ran on mainnet, now closed, is the `perc_governance_pools.so` entry. CI repeats this on every
change under `programs/perc-governance` (job "Compiled program in LiteSVM").

## Rust programs

```sh
PLATFORM_TOOLS=/path/to/platform-tools-v1.59 sh scripts/build-perc-metric-sbf.sh
PLATFORM_TOOLS=/path/to/platform-tools-v1.59 sh scripts/build-perc-farm-sbf.sh
```

Both remap local paths so the output does not depend on where the repository sits. Compare the printed hash with
the `metric` entry and, for Farms, with the closed programs in `docs/perc-deployment.json`. The coin price-account program's recipe and expected hash are in
`programs/perc-feed/README.md`.

`PLATFORM_TOOLS=… sh scripts/check-rust-builds.sh` runs both builds and compares size and SHA-256 with the rows of
`scripts/verify-programs.sh`; the `rust.yml` workflow does the same after checking the tools archive against a
pinned SHA-256 (`638ec41a…7e0a` for `platform-tools-linux-x86_64.tar.bz2`, v1.59). On 29 Dec 2026 PERC ran it from
a fresh copy of this repository on a second machine and both programs matched. That is a deterministic rebuild by
PERC, not a reproduction by an outside party. The coin price-account program needs a different toolchain
(`cargo-build-sbf 4.3.0`, tools v1.57) and is not covered by the script or by CI.

## Vault programs

Both are upstream's `PercolatorVault`, built from the percolator-lean revisions above with upstream's own build.
The steps, the resulting fingerprints and the private-chain runs are recorded in [perc-vault-test.md](perc-vault-test.md).
Run `bash scripts/check-vault-builds.sh` on Linux with Bash, Git, Python 3, sha256sum and Lean 4.36.0
(including Lake) on PATH. The [vault workflow](../.github/workflows/vault-builds.yml) shows the pinned
Linux x86_64 toolchain setup.

Each vault gets a clean temporary checkout at the revision in `docs/perc-deployment.json`. Lake fetches
that revision's locked dependencies. The script compiles each entrypoint with `--certify` and checks the
resulting byte count and SHA-256 against the corresponding manifest entry. A failure stops the run.
Look for one `OK` line per vault. This needs internet access for source downloads, but no wallet or RPC.
Use `sh scripts/verify-programs.sh` separately to check the deployed accounts.

An `OK` line confirms the binary fingerprint. Read the compiler diagnostics separately for proof coverage.
For example, the patched revision `5dc01fcb` reports `read-bounds: NOT CERTIFIED` even when its binary matches.

## Local simulation

| What | Command | Needs |
| --- | --- | --- |
| Governance, three programs beside the engine's own bytes | `cargo test --locked` in `programs/perc-governance/runner` with `PERC_SO`, `PERC_CORE_SO`, `PERC_POOLS_SO` set | Rust stable; the compiled files from the step above |
| Metric feeds | `cargo test --locked` in `programs/perc-metric/runner` | Rust stable; uses the committed `build/perc_metric.so` |
| Farms replay | `python3 scripts/replay-perc-farm.py` | Python 3 |
| Client against recorded accounts | `bun run test` | Bun |

Fixtures: `src/test/fixtures/` (recorded mainnet and private-chain accounts and transactions) and
`programs/perc-governance/runner/fixtures/engine/` (two upstream engine programs with `SHA256SUMS`).

The private-chain rehearsals with the full engine (`programs/pumpfolio-perps/trading/rehearse-vault.ts` and its
result files) are published as records. Running them needs a local validator loaded with the engine programs and
parts of the hosted source, so they are not reproducible from this repository alone.

## What a match does and does not show

A matching hash shows that this source, with these tools, produces the deployed bytes. It does not show the source
is correct, and it trusts the compilers. See the [threat model](threat-model.md).
