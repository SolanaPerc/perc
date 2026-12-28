#!/usr/bin/env bash
# Report, handler by handler, whether the toolkit's read-bounds VC certifies the program that reads
# real Lean Percolator markets. Uses the work folder that scripts/build-onchain.sh produced; builds
# nothing itself.
#
#   scripts/read-bounds.sh [work-folder]
#
# Reads no keys and sends nothing.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
W="${1:-$PWD/perc-governance-build}"
export PATH="$HOME/.elan/bin:$PATH"
[ -d "$W" ] || { echo "no work folder at $W; run scripts/build-onchain.sh $W first"; exit 1; }
W="$(cd "$W" && pwd)"
[ -d "$W/gov/onchain/.lake/build/lib/lean" ] || { echo "the onchain package is not built in $W; run scripts/build-onchain.sh $W"; exit 1; }
cd "$W/gov/onchain"
lake env lean "$HERE/scripts/ReadBounds.lean"
# What the checker accepts and refuses, as pairs of tiny programs; a changed verdict is an error.
lake env lean "$HERE/scripts/ReadBoundsRegression.lean"
