#!/usr/bin/env bash
# Builds the three programs that these tests run, from the public source of percolator-lean at one fixed commit,
# and compares them with SHA256SUMS and with the engine's own programs.json.
# Needs git, sha256sum and elan (https://github.com/leanprover/elan), which fetches the right Lean by itself.
# Uses no keys and sends nothing. LEAN_NUM_THREADS limits how much runs at once.
set -euo pipefail
COMMIT=180dce3ece8ade85313d5607bf4f3f2172688afe
here=$(cd "$(dirname "$0")" && pwd)
engine="$here/engine" built="$here/built"

if [ ! -d "$engine/.git" ]; then
  git init -q "$engine"
  git -C "$engine" remote add origin https://github.com/aeyakovenko/percolator-lean.git
fi
git -C "$engine" fetch -q --depth 1 origin "$COMMIT"
git -C "$engine" checkout -q --force "$COMMIT"

cd "$engine"
echo "1. Lean: the programs and the compiler"
lake build Percolator.Core.Program Percolator.PropAmm Percolator.LimitBook lean-svm:lean-svm

echo "2. Solana programs"
svm=.lake/packages/lean-svm/.lake/build
export LEAN_PATH="$svm/lib/lean:.lake/build/lib/lean"
mkdir -p "$built"
compile() {
  "$svm/bin/lean-svm" build "$1" "$2" -o "$built/$3" --certify > "$built/$3.log" 2>&1 ||
    { tail -20 "$built/$3.log"; echo "compile failed: $3"; exit 1; }
}
compile Percolator.Core.Program Percolator.Core.program percolator.so
compile Percolator.PropAmm Percolator.PropAmm.entry propamm.so
compile Percolator.LimitBook Percolator.LimitBook.entry limit_book.so

echo "3. Fingerprints"
(cd "$built" && sha256sum -c "$here/SHA256SUMS")
while read -r sum file; do
  grep -A1 "\"$file\"" programs.json | grep -q "$sum" || { echo "$file is not the one in the engine's programs.json"; exit 1; }
done < "$here/SHA256SUMS"
echo "All three are also the ones in the engine's own programs.json."
