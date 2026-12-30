# PERC Farms

> The Farms program ran on Solana mainnet from 28 Dec 2026 at `5D5L4tTaPFKjdQvvg3gc7T3ib2T7f1YLP4kXcTGtYnsT` and is closed for good; it held no stake and no reward. This document describes the source and the offline model, which stay. The bytes that ran were the instruction-set version 3 build (96,232 bytes, SHA-256 `71e1048821eef842d72266d6a78822558711089dc3764feb06c80552395f326d`); the sizes further down describe the older version-0 test build of the same source.

PERC Farms is a separate, prefunded staking round. A sponsor supplies a fixed PERC budget. Holders enroll before a cutoff, then earn a share of that budget over a set number of Solana slots. It has no trading integration, published proof receipt or independent audit.

This is independent of the deployed Percolator trading vault and the conditional-market governance research. It never trades against a market. It has no oracle, keeper, leveraged position, automatic compounding, token emission or advertised annual return. No fee transfer from the existing exchange is assumed.

## Run the offline demo

Use Bun 1.4.5 from the root of this checkout.

```sh
bun install --frozen-lockfile
bun scripts/build-perc-farm.ts perc-farms.html
```

Open the resulting file in a browser. No wallet, RPC, account or external assets are required. Use **Round settings** to change the sponsor budget and simulated other stake. Choose your stake and an exit time. Select **Simulate stake** and **Simulate full exit**. The standalone demo automatically settles the other position at the end and returns the unused balance to the sponsor. The JSON receipt contains simulated amounts only. Reset clears the current round.

To run the optional browser regression tests, install Playwright for Python and Chromium and run `python3 scripts/test-perc-farm-ui.py perc-farms.html`. The test reads the file locally, checks the visible **Simulation · No real funds** label and interactions at eight widths from 320 to 1,360 pixels, and fails if the simulator makes network requests.

The separate website draft uses the same TypeScript model. There the user selects **Simulate round close** to complete the last step. The full hosted application lives in its own project.

### Worked example

With 1,000 PERC prefunded, 9,000 staked by one other participant and 1,000 staked by you, your 10% share is worth 100 PERC at the end. Halfway through, your full exit pays 1,000 principal plus 50 reward. If the other participant waits until the end, that position gets 900 reward and the sponsor gets the 50 left over. No actual PERC changes hands in the example.

## Terms and assumptions

- One classic SPL token, PERC, with six decimals. Amounts are integer millionths. All clocks use slots.
- Every sponsor can initialize a separate round. The budget is transferred into the round's escrow in the same instruction that sets its terms. The budget, start, end and sponsor stay fixed.
- Enrollment closes at the start slot. Before the cutoff, cancel for principal and optionally rejoin. Each wallet may have one active position per round. The share shown before the cutoff can change as others join or cancel.
- At the start, freeze the denominator. Full withdrawals are available before, during or after the round. An exit during the round returns all principal plus the earned reward, and forfeits the rest. No withdrawal deadline applies.
- Full allocation is `floor(budget × stake / totalAtStart)`. Earned reward is `floor(allocation × elapsedSlots / duration)`. Elapsed slots stay in the range from zero to duration. Each division rounds down separately.
- The original sponsor can reclaim the remaining reward reserve after the end when no outstanding principal remains. Rounding residue and unearned rewards are included. No one can force an inactive holder to exit. A dormant position can delay the refund indefinitely.
- The program has no administrative withdrawal or update instruction. A real deployment's loader authority is a separate question. No public deployment was created or checked here.
- The current prototype leaves farm and escrow rent locked after closure. Unsolicited token transfers to escrow cannot be recovered. Use disposable balances on an isolated runtime only. Token price changes, transaction fees, network availability and custody mistakes are outside the model.

## Evidence

| Layer | What to inspect |
| --- | --- |
| Lean definitions and proofs | [Proof map](../programs/perc-farm/README.md) and [named axiom audit](../programs/perc-farm/scripts/AxiomAudit.lean) |
| Client model | [BigInt accounting](../src/lib/perc-farm.ts) and [state tests](../src/test/perc-farm.test.ts) |
| Unsigned instructions | [TypeScript builders](../src/lib/perc-farm-tx.ts) and [account and byte checks](../src/test/perc-farm-tx.test.ts) |
| Solana research program | [Rust crate and instruction layout](../programs/perc-farm-solana/README.md) |
| Compiled behavior | [Local LiteSVM replay](../scripts/replay-perc-farm.py) with disposable signers and a synthetic SPL mint at the configured address |
| CI | The [Lean workflow](../.github/workflows/lean.yml) builds the proofs and runs the axiom audit; the [client workflow](../.github/workflows/client.yml) runs the TypeScript tests |

The Lean theorems refer to the accounting definitions and assume authenticated actors, a funded budget and a reliable slot. They do not prove that the Rust program, the compiled executable, the TypeScript or Solana implements every detail. The differential check compares reward amounts for concrete inputs. The local replay exercises instructions in LiteSVM. Neither check substitutes for a compiled execution proof or an independent review.

## Reproduce the model and client checks

Requires Python 3, a stable Rust toolchain, Bun 1.4.5 and Lean 4.36.0 via elan or PATH.

```sh
bun install --frozen-lockfile
bun run test
sh scripts/check-perc-farm-lean.sh
cargo test --locked --manifest-path programs/perc-farm-solana/Cargo.toml
bun scripts/check-perc-farm.ts
```

The audit fails if a named result uses an axiom outside Lean's standard propext, Classical.choice and Quot.sound. The comparison runs 4,100 reward cases against Lean, TypeScript and the Rust function used by the program. It includes cutoff slots, end slots, tiny allocations and near-limit values.

## Compile and replay locally

Use [Anza platform-tools v1.59](https://github.com/anza-xyz/platform-tools/releases/tag/v1.59) on Linux x86-64. The release archive SHA-256 is `638ec41a63206a612885bfa8622c75f175f02a39d18f37e765b77b19f3bd7e0a`. Set PLATFORM_TOOLS to the extracted folder containing rust/ and llvm/. This build is not run in CI; check the archive digest yourself before using it.

```sh
export PLATFORM_TOOLS=/path/to/extracted/platform-tools
export CARGO_TARGET_DIR="$PWD/programs/perc-farm-solana/target"
sh scripts/build-perc-farm-sbf.sh
python3 -m venv "$CARGO_TARGET_DIR/replay-env"
"$CARGO_TARGET_DIR/replay-env/bin/python" -m pip install solders==0.29.0
"$CARGO_TARGET_DIR/replay-env/bin/python" scripts/replay-perc-farm.py "$CARGO_TARGET_DIR/replay/perc_farm_solana.so"
```

The current stripped test build is **102,664 bytes** with SHA-256 `1cab07c50a106c86202371a1dd0d05bb72c0e370f57b7073352f33801c7b8c85`. The build script uses Rust's `--remap-path-prefix` to give the checkout, toolchain, Cargo home and target directory stable names. Two clean builds under different paths on the same Linux machine matched byte for byte and passed local replay. The workflow compares two builds with `cmp`. A rebuild on a separate machine is still needed.

The earlier build at `072ff38` embedded the absolute Cargo directory in seven dependency paths, even after stripping. Changing only the embedded Cargo prefix from `/workspace/tooling/rust/cargo` to `/root/.cargo` reproduced the 120-byte difference locally. Both earlier fingerprints are included here for comparison.

| Earlier build | Bytes | SHA-256 |
| --- | ---: | --- |
| Original local artifact | 102,832 | `73147d688cce4b4efc0fad905c537d30d0f0928bafbc3dd8e4647b02c0c743c3` |
| Cargo prefix experiment | 102,712 | `4eb5f479da5b5ba6a0f406ae5fb23108016a5ecffd31de1e32348e2f3a120101` |

The replay funds a synthetic 100 PERC round. Two participants stake 10 and 30 PERC. The first exits at halfway with 22.5 including principal. The second exits at the end with 105 including principal. The sponsor recovers 12.5 and escrow finishes empty. It also checks that an outstanding position blocks reclaim, a different signer cannot reclaim and the sponsor cannot reclaim twice.

## Before any proposed release

Review economics, rounding, rent and stranded balances. Independently review the full program, client, signer and token account checks. Repeat the build and lifecycle on an isolated validator. Test the actual production mint configuration independently. Document monitoring, incident response, loader authority, upgrade and recovery decisions. Any deployment, publication, listing, real funding or irreversible change needs a separate decision. A Lean Farms directory entry would need an actual program address and reviewed deposit and exit adapters. Nothing in this prototype creates a listing.
