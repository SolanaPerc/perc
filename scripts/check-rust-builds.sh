#!/bin/sh
# Rebuilds the two Rust programs PERC wrote that this recipe covers (metric feeds, Farms) and compares each result
# with the size and SHA-256 that docs/perc-deployment.json records for it. Metric feeds is deployed; Farms is a closed
# program whose source stays, so it is looked up in both lists. Local only: no key, no
# RPC connection, nothing deployed. It shows that source and recipe give the recorded bytes on this machine; reading
# the deployed side is scripts/verify-programs.sh.
# Point PLATFORM_TOOLS at the unpacked Anza platform-tools v1.59 folder.
set -eu
: "${PLATFORM_TOOLS:?Set PLATFORM_TOOLS to the unpacked platform-tools v1.59 directory}"
root=$(cd "$(dirname "$0")/.." && pwd -P)
work=${1:-$(mktemp -d)}
fail=0

expect() { # name -> "sha bytes" from the deployment manifest
  jq -r --arg k "$1" '(.programs + .closedPrograms)[] | select(.key == $k) | "\(.sha256) \(.bytes)"' "$root/docs/perc-deployment.json"
}
compare() { # name file
  want=$(expect "$1")
  [ -n "$want" ] || { echo "FAIL $1: no entry in docs/perc-deployment.json"; fail=1; return; }
  got="$(sha256sum "$2" | cut -d' ' -f1) $(wc -c < "$2" | tr -d ' ')"
  if [ "$got" = "$want" ]; then echo "OK   $1: $got"; else echo "FAIL $1: built $got, recorded $want"; fail=1; fi
}

CARGO_TARGET_DIR="$work/metric" sh "$root/scripts/build-perc-metric-sbf.sh" > /dev/null
compare metric "$root/programs/perc-metric/build/perc_metric.so"
CARGO_TARGET_DIR="$work/farm" sh "$root/scripts/build-perc-farm-sbf.sh" > /dev/null
compare farm "$work/farm/replay/perc_farm_solana.so"
exit $fail
