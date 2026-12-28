#!/bin/sh
# Read-only check of the three engine programs on Solana mainnet. Needs curl, jq, base64, od and sha256sum; no keys,
# no wallet and no Solana tools. For each program it reads the account that holds the code, hashes the code and reads
# whether anybody may still change it, then compares with the fingerprints in src/lib/perc-mainnet.ts.
# Usage: sh scripts/verify-programs.sh [rpc-url]
set -eu
RPC="${1:-https://api.mainnet-beta.solana.com}"
LOADER="BPFLoaderUpgradeab1e11111111111111111111111"
rpc() { curl -sS --max-time 60 "$RPC" -H 'content-type: application/json' -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"$1\",\"params\":$2}"; }
genesis=$(rpc getGenesisHash '[]' | jq -r .result)
[ "$genesis" = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d" ] || { echo "FAIL: $RPC is not Solana mainnet"; exit 1; }
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
fail=0
check() { # name, program address, account holding its code, expected sha256
  rpc getAccountInfo "[\"$2\",{\"encoding\":\"jsonParsed\",\"commitment\":\"finalized\"}]" > "$tmp/program.json"
  owner=$(jq -r .result.value.owner "$tmp/program.json"); runnable=$(jq -r .result.value.executable "$tmp/program.json")
  named=$(jq -r '.result.value.data.parsed.info.programData // empty' "$tmp/program.json")
  rpc getAccountInfo "[\"$3\",{\"encoding\":\"base64\",\"commitment\":\"finalized\"}]" | jq -r '.result.value.data[0]' | base64 -d > "$tmp/code.bin"
  flag=$(od -An -tu1 -j12 -N1 "$tmp/code.bin" | tr -d ' ')
  hash=$(tail -c +46 "$tmp/code.bin" | sha256sum | cut -d' ' -f1)
  size=$(($(wc -c < "$tmp/code.bin") - 45))
  if [ "$owner" = "$LOADER" ] && [ "$runnable" = "true" ] && [ "$named" = "$3" ] && [ "$flag" = "0" ] && [ "$hash" = "$4" ]; then
    echo "ok    $1  $2  $size bytes  sha256 $hash  no upgrade authority"
  else
    echo "FAIL  $1  $2  owner=$owner runnable=$runnable code-account=$named authority-flag=$flag sha256=$hash"; fail=1
  fi
}
check core    CD8iXoY6WgHvmmeULEcu1KdecKsEGucxD7YfkGEEnG4H Eb36Xtr8mUff22s5jfXfhHoiHkj66LkCYKogeeKaSpvP a79323f143268571169ff496118d9e8149e0eb942297a40779e5280d0d947e26
check adapter 5iwrujMGjp2v1JvYuAnEmEn29BZaaN16E2qN63zSHLFV 2xv3jKu7TCAHrgpYGS31HZ3JMAVQUkQCis2xGjNJGrB3 2b4c1e5a6cffe48634e00213b1ff4a4a5c15350a540b7c4b0dc0b957beba4182
check matcher 7DeXwEVJwoVtzq2A3ZYBH986NnUhjFX8QaDwoGcAfkrg 5dvAUUMjxs5RtfwexN8kYpExofJpWQoCtkh4de1ndbR4 763e3465f58fa70bfe94f40ab688420fdfd240a9e89bbb52ea3fa634757990bc
[ "$fail" = 0 ] && echo "All three programs match their published fingerprints and cannot be changed." || exit 1
