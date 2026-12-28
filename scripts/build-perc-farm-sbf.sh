#!/bin/sh
# Local, offline-chain build. No program ID, keys, RPC connection or deployment.
# Point PLATFORM_TOOLS at the unpacked Anza platform-tools v1.59 folder.
set -eu
: "${PLATFORM_TOOLS:?Set PLATFORM_TOOLS to the unpacked platform-tools v1.59 directory}"
platform=$(cd "$PLATFORM_TOOLS" && pwd -P)
root=$(cd "$(dirname "$0")/.." && pwd -P)
cd "$root/programs/perc-farm-solana"
export PATH="$platform/rust/bin:$platform/llvm/bin:$PATH"
export RUSTC="$platform/rust/bin/rustc"
# Rust embeds file names in panic locations even after llvm-objcopy --strip-all.
# Give each machine-local root a stable virtual name during code generation.
export CARGO_HOME="${CARGO_HOME:-$HOME/.cargo}"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/target}"
mkdir -p "$CARGO_HOME" "$CARGO_TARGET_DIR"
CARGO_HOME=$(cd "$CARGO_HOME" && pwd -P)
CARGO_TARGET_DIR=$(cd "$CARGO_TARGET_DIR" && pwd -P)
# Encoded flags keep paths containing spaces as a single argument. Last match wins.
CARGO_ENCODED_RUSTFLAGS=$(printf '%s\037%s\037%s\037%s' \
    "--remap-path-prefix=$root=/src/perc" \
    "--remap-path-prefix=$platform=/platform-tools" \
    "--remap-path-prefix=$CARGO_HOME=/cargo" \
    "--remap-path-prefix=$CARGO_TARGET_DIR=/build")
export CARGO_ENCODED_RUSTFLAGS
# Solana mainnet refuses new programs of the oldest instruction set (measured 28 Dec 2026: "sbpf_version required by
# the executable which are not enabled"), so the deployed build targets version 3, like the engine. Set
# PERC_FARM_SBPF=sbpf-solana-solana for the older local test build.
target="${PERC_FARM_SBPF:-sbpfv3-solana-solana}"
"$platform/rust/bin/cargo" build --release --target "$target" --lib --locked
out="$CARGO_TARGET_DIR/$target/release/perc_farm_solana.so"
mkdir -p "$CARGO_TARGET_DIR/replay"
binary="$CARGO_TARGET_DIR/replay/perc_farm_solana.so"
"$platform/llvm/bin/llvm-objcopy" --strip-all "$out" "$binary"
sha256sum "$binary"
