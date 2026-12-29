#!/bin/sh
# Prints the test vectors from the Lean definitions and fails when they differ from the committed copy.
#   sh scripts/vectors.sh           compare
#   sh scripts/vectors.sh --write   replace the committed copy
set -eu
cd "$(dirname "$0")/.."
lake build --wfail > /dev/null
tmp=$(mktemp); trap 'rm -f "$tmp"' EXIT
lake env lean --run scripts/Vectors.lean > "$tmp"
if [ "${1:-}" = "--write" ]; then cp "$tmp" vectors/oracle.txt; echo "wrote vectors/oracle.txt ($(wc -l < "$tmp") lines)"; exit 0; fi
if cmp -s "$tmp" vectors/oracle.txt; then echo "vectors/oracle.txt is what the Lean definitions print ($(wc -l < "$tmp") lines, sha256 $(sha256sum "$tmp" | cut -d' ' -f1))"; else echo "vectors/oracle.txt differs from what the Lean definitions print"; diff "$tmp" vectors/oracle.txt | head -n 10; exit 1; fi
