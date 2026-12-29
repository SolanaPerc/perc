#!/bin/sh
# Read-only check of every program PERC runs on Solana mainnet: the three engine programs, the trading vault,
# PERC's own price-account program and PERC's Lean governance program and PERC's farm program (the two that can still be replaced). Needs curl, jq, base64, od and sha256sum; no keys, no wallet and no Solana tools.
# For each program it reads the account that holds the code, hashes the code past the 45-byte loader header, reads
# whether anybody may still change it, and compares all three with the fingerprints in src/lib/perc-deployment.ts
# (the same values are published in docs/perc-deployment.json).
# Usage: sh scripts/verify-programs.sh [rpc-url]
set -eu
RPC="${1:-https://api.mainnet-beta.solana.com}"
LOADER="BPFLoaderUpgradeab1e11111111111111111111111"
rpc() { curl -sS --max-time 60 "$RPC" -H 'content-type: application/json' -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"$1\",\"params\":$2}"; }
genesis=$(rpc getGenesisHash '[]' | jq -r .result)
[ "$genesis" = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d" ] || { echo "FAIL: $RPC is not Solana mainnet"; exit 1; }
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
fail=0
check() { # name, program address, account holding its code, expected sha256, expected byte length, [wallet that may still replace it]
  rpc getAccountInfo "[\"$2\",{\"encoding\":\"jsonParsed\",\"commitment\":\"finalized\"}]" > "$tmp/program.json"
  owner=$(jq -r .result.value.owner "$tmp/program.json"); runnable=$(jq -r .result.value.executable "$tmp/program.json")
  named=$(jq -r '.result.value.data.parsed.info.programData // empty' "$tmp/program.json")
  rpc getAccountInfo "[\"$3\",{\"encoding\":\"base64\",\"commitment\":\"finalized\"}]" | jq -r '.result.value.data[0]' | base64 -d > "$tmp/code.bin"
  flag=$(od -An -tu1 -j12 -N1 "$tmp/code.bin" | tr -d ' ')
  hash=$(tail -c +46 "$tmp/code.bin" | sha256sum | cut -d' ' -f1)
  size=$(($(wc -c < "$tmp/code.bin") - 45))
  want=0; note="no upgrade authority"
  if [ -n "${6:-}" ]; then
    want=1; note="CAN STILL BE REPLACED by $6"
    holder=$(rpc getAccountInfo "[\"$3\",{\"encoding\":\"jsonParsed\",\"commitment\":\"finalized\",\"dataSlice\":{\"offset\":0,\"length\":0}}]" | jq -r '.result.value.data.parsed.info.authority // empty')
    [ "$holder" = "$6" ] || flag="authority=$holder"
  fi
  if [ "$owner" = "$LOADER" ] && [ "$runnable" = "true" ] && [ "$named" = "$3" ] && [ "$flag" = "$want" ] && [ "$hash" = "$4" ] && [ "$size" = "$5" ]; then
    echo "ok    $1  $2  $size bytes  sha256 $hash  $note"
  else
    echo "FAIL  $1  $2  owner=$owner runnable=$runnable code-account=$named authority-flag=$flag sha256=$hash size=$size expected=$5"; fail=1
  fi
}
check core    CD8iXoY6WgHvmmeULEcu1KdecKsEGucxD7YfkGEEnG4H Eb36Xtr8mUff22s5jfXfhHoiHkj66LkCYKogeeKaSpvP a79323f143268571169ff496118d9e8149e0eb942297a40779e5280d0d947e26 113664
check adapter 5iwrujMGjp2v1JvYuAnEmEn29BZaaN16E2qN63zSHLFV 2xv3jKu7TCAHrgpYGS31HZ3JMAVQUkQCis2xGjNJGrB3 2b4c1e5a6cffe48634e00213b1ff4a4a5c15350a540b7c4b0dc0b957beba4182 25152
check matcher 7DeXwEVJwoVtzq2A3ZYBH986NnUhjFX8QaDwoGcAfkrg 5dvAUUMjxs5RtfwexN8kYpExofJpWQoCtkh4de1ndbR4 763e3465f58fa70bfe94f40ab688420fdfd240a9e89bbb52ea3fa634757990bc 35472
check vault   37e2nhoxrzRPFysHd7F3kTva1k1BHu9u1GUQeUHDSmTp Cb8ZA6FAg7472wtS4XtXhyCSDaiN5cDY2JbLgs8VjPqb abffc0196a2bdc86a626a7eb5907c8e02cafad9fe3747482a328303d870ec4e2 69120
check feed    83RJbxVc5AViAdedES6B3njfScLHN9WJzHZeBQLYiYMh 4W3A8fSJVM7tC8A1m6ywrQoimM1WFw76gzqWA2YXvFjv 1c8e2864e8392515a980c9983b3e0dc90878017aea2bd2ecb8b2fe112f843d6f 67432
check governance EZdZk9MtAW4PtfYQPoBRZYsgvmBSTN6Bkrs2AhQH5j9n 9JA4u5yEULZyrvK7gMGMFhzwHZkik62qR3J3MzJX8dJf 2dbfe7cf93d063b13012b29ab265518b6ce22a7a7f243bbb7b93d018d502a1a1 39936 7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB
check farm 5D5L4tTaPFKjdQvvg3gc7T3ib2T7f1YLP4kXcTGtYnsT GRXpTkhh3yYrjWC1hDq4e5aknNhJdRorKqa2NBMPM66m 71e1048821eef842d72266d6a78822558711089dc3764feb06c80552395f326d 96232 7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB
check vault-patched 56znbX2QbED7GoPYDRjw7Y8RGPnBGoVTEzYtCKjZ51h7 46EF8pHQBt4ZragGG7zTbXVEGKFAuADKZk8Zap5JGwmE 18aaa6b5efe8f7898950f5e7e006977842bf1ed4549540017b70e8952fe4af86 74192 7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB
check metric 2eeNrUqBaZGMcLQDLDsW9iiNChxEB729XTV9nswtuj7z 43eepXPnFZ7Z52VjFjFR3t4Q9mTeXfPtjoNZDiQCb6D9 e17bfcac88745fcc727c2ff7ef5d94abb2bf305270e3e513a6675d64cb330881 77560 7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB
[ "$fail" = 0 ] && echo "All nine programs match their published fingerprints and byte lengths. Five cannot be changed; governance, the farm, the patched vault and the metric feeds can still be replaced by PERC's deploy wallet." || exit 1
