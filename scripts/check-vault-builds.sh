#!/usr/bin/env bash
# Rebuild both upstream vaults with their own locked Lake dependencies.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd -P)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
for key in vault vault-patched; do
  row=$(python3 - "$root/docs/perc-deployment.json" "$key" <<'PY'
import json, re, sys
with open(sys.argv[1]) as f:
    entry, = (p for p in json.load(f)["programs"] if p["key"] == sys.argv[2])
source = entry["source"]
if (source["repository"] != "https://github.com/aeyakovenko/percolator-lean"
        or source["target"] != "Percolator.PercolatorVault"
        or not re.fullmatch("[0-9a-f]{40}", source["revision"])):
    sys.exit("Unexpected vault source")
print(source["revision"], entry["bytes"], entry["sha256"])
PY
)
  read -r rev size digest <<< "$row"
  echo "Building $key from $rev"
  mkdir "$work/$key"
  cd "$work/$key"
  git init -q
  git fetch -q --depth=1 https://github.com/aeyakovenko/percolator-lean.git "$rev"
  git checkout -q --detach "$rev"
  lean --version
  lake build Percolator.PercolatorVault lean-svm:lean-svm
  git diff --exit-code HEAD -- lake-manifest.json lean-toolchain
  output="$work/$key.so"
  lake env .lake/packages/lean-svm/.lake/build/bin/lean-svm build \
    Percolator.PercolatorVault Percolator.PercolatorVault.entrypoint -o "$output" --certify
  actual=$(sha256sum "$output" | cut -d' ' -f1)
  bytes=$(wc -c < "$output")
  if [[ "$actual" != "$digest" || "$bytes" != "$size" ]]; then
    echo "FAIL $key: built $bytes $actual, expected $size $digest" >&2
    exit 1
  fi
  echo "OK $key: $bytes bytes, sha256 $actual"
done
