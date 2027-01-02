#!/usr/bin/env bash
# Builds the four programs of SOL's market from their public source, each at one fixed commit, and compares them
# with SHA256SUMS. PERC_MANIFEST=docs/sol-market.json sh scripts/verify-programs.sh, run from the top folder, compares
# the same fingerprints with what Solana runs.
# Needs git, sha256sum and elan (https://github.com/leanprover/elan), which fetches the right Lean by itself.
# Uses no keys and sends nothing. LEAN_NUM_THREADS limits how much runs at once.
set -euo pipefail
export PATH=$HOME/.elan/bin:$PATH
ENGINE=180dce3ece8ade85313d5607bf4f3f2172688afe
PRICE=684183175bd505c13d73b6cddc5eaa1d88e4512d
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$here/built"

# fetch FOLDER ADDRESS COMMIT
fetch() {
  if [ ! -d "$here/$1/.git" ]; then
    git init -q "$here/$1"
    git -C "$here/$1" remote add origin "$2"
  fi
  git -C "$here/$1" fetch -q --depth 1 origin "$3"
  git -C "$here/$1" checkout -q --force "$3"
}

echo "1. Engine, price link and pool: percolator-lean at ${ENGINE:0:8}"
fetch engine https://github.com/aeyakovenko/percolator-lean.git "$ENGINE"
cd "$here/engine"
lake build Percolator.Core.Program Percolator.OracleAdapter Percolator.PropAmm lean-svm:lean-svm
svm=.lake/packages/lean-svm/.lake/build
compile() {
  LEAN_PATH="$svm/lib/lean:.lake/build/lib/lean" "$svm/bin/lean-svm" build "$1" "$2" -o "$here/built/$3" --certify \
    > "$here/built/$3.log" 2>&1 || { tail -20 "$here/built/$3.log"; echo "compile failed: $3"; exit 1; }
}
compile Percolator.Core.Program Percolator.Core.program percolator.so
compile Percolator.OracleAdapter Percolator.Oracle.Adapter.dispatch oracle_adapter.so
compile Percolator.PropAmm Percolator.PropAmm.entry propamm.so

echo "2. Price program: perc-pool-oracle at ${PRICE:0:8}, folder many-coin"
fetch price https://github.com/SolanaPerc/perc-pool-oracle.git "$PRICE"
cd "$here/price"
bash scripts/build-programs.sh any_oracle
cp build/any_oracle.so "$here/built/"

echo "3. Fingerprints"
cd "$here/built"
sha256sum -c ../SHA256SUMS
echo "All four programs were built from public source and have the recorded fingerprints."
