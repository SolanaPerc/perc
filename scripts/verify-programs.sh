#!/bin/sh
# Read-only check of every program PERC runs on Solana mainnet, and of every program it closed.
# The list is not written here: it is read from
# docs/perc-deployment.json, the file written from src/lib/perc-deployment.ts, so this script, the site and the
# documents cannot name different programs. Needs curl, jq, base64, od and sha256sum; no keys, no wallet, no fee.
#
# For each program it reads the account that holds the code, hashes the program past the 45-byte loader header, reads
# whether anybody may still change it, and compares all of that with the manifest. For each closed program it checks that
# no code is left at its address.
#
# Exit codes, so a broken fingerprint and a broken connection are never confused:
#   0  every program was read and matches, and every closed program is gone
#   1  at least one program was read and does NOT match, or a closed one still has code (a confirmed mismatch)
#   2  nothing mismatched, but at least one program could not be read (RPC refused, timed out or answered an error)
#
# Usage: sh scripts/verify-programs.sh [rpc-url]      (PERC_MANIFEST=path names another manifest: docs/sol-market.json for the programs of SOL's market)
set -u
RPC="${1:-https://api.mainnet-beta.solana.com}"
HERE=$(cd "$(dirname "$0")" && pwd)
MANIFEST="${PERC_MANIFEST:-$HERE/../docs/perc-deployment.json}"
LOADER="BPFLoaderUpgradeab1e11111111111111111111111"
[ -r "$MANIFEST" ] || { echo "UNREAD: no manifest at $MANIFEST"; exit 2; }
want_genesis=$(jq -r '.network.genesisHash' "$MANIFEST")
count=$(jq -r '.programs | length' "$MANIFEST")
[ "$count" -gt 0 ] 2>/dev/null || { echo "UNREAD: the manifest lists no programs"; exit 2; }
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
# One question to the RPC. Succeeds only when a JSON answer without an error came back; the answer is left in $tmp/answer.json.
ask() {
  curl -sS --max-time 60 --retry 2 --retry-delay 2 "$RPC" -H 'content-type: application/json' \
    -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"$1\",\"params\":$2}" > "$tmp/answer.json" 2> "$tmp/curl.err" || return 1
  jq -e 'type == "object" and has("result") and (has("error") | not)' "$tmp/answer.json" > /dev/null 2>&1
}
if ! ask getGenesisHash '[]'; then echo "UNREAD: $RPC did not answer, so nothing was compared"; exit 2; fi
genesis=$(jq -r .result "$tmp/answer.json")
[ "$genesis" = "$want_genesis" ] || { echo "UNREAD: $RPC is not Solana mainnet (genesis $genesis), so nothing was compared"; exit 2; }
mismatch=0; unread=0; matched=0; fixed=0; gone=0
closed=$(jq -r '.closedPrograms // [] | length' "$MANIFEST")
i=0
while [ "$i" -lt "$count" ]; do
  key=$(jq -r ".programs[$i].key" "$MANIFEST"); address=$(jq -r ".programs[$i].address" "$MANIFEST")
  code=$(jq -r ".programs[$i].codeAccount" "$MANIFEST"); sha=$(jq -r ".programs[$i].sha256" "$MANIFEST")
  bytes=$(jq -r ".programs[$i].bytes" "$MANIFEST"); authority=$(jq -r ".programs[$i].upgradeAuthority // empty" "$MANIFEST")
  i=$((i + 1))
  if ! ask getAccountInfo "[\"$address\",{\"encoding\":\"jsonParsed\",\"commitment\":\"finalized\"}]"; then echo "UNREAD $key  $address  the RPC gave no answer for the program account"; unread=$((unread + 1)); continue; fi
  owner=$(jq -r '.result.value.owner // "missing"' "$tmp/answer.json"); runnable=$(jq -r '.result.value.executable // false' "$tmp/answer.json")
  named=$(jq -r '.result.value.data.parsed.info.programData // empty' "$tmp/answer.json")
  if ! ask getAccountInfo "[\"$code\",{\"encoding\":\"base64\",\"commitment\":\"finalized\"}]"; then echo "UNREAD $key  $address  the RPC gave no answer for the code account"; unread=$((unread + 1)); continue; fi
  jq -r '.result.value.data[0] // empty' "$tmp/answer.json" | base64 -d > "$tmp/code.bin" 2> /dev/null
  flag=$(od -An -tu1 -j12 -N1 "$tmp/code.bin" | tr -d ' ')
  tail -c +46 "$tmp/code.bin" > "$tmp/program.bin"
  # An account can have more room than its program fills. The room is zeroes and is not part of the program: the
  # fingerprint is of the recorded length, and anything but a zero behind it is a mismatch.
  size=$(($(wc -c < "$tmp/program.bin"))); room=0
  if [ "$size" -gt "$bytes" ] && [ "$(tail -c +$((bytes + 1)) "$tmp/program.bin" | tr -d '\000' | wc -c)" -eq 0 ]; then room=$((size - bytes)); size=$bytes; fi
  hash=$(head -c "$size" "$tmp/program.bin" | sha256sum | cut -d' ' -f1)
  want=0; note="no upgrade authority"
  if [ -n "$authority" ]; then
    want=1; note="CAN STILL BE REPLACED by $authority"
    if ! ask getAccountInfo "[\"$code\",{\"encoding\":\"jsonParsed\",\"commitment\":\"finalized\",\"dataSlice\":{\"offset\":0,\"length\":0}}]"; then echo "UNREAD $key  $address  the RPC gave no answer for the upgrade authority"; unread=$((unread + 1)); continue; fi
    holder=$(jq -r '.result.value.data.parsed.info.authority // empty' "$tmp/answer.json")
    [ "$holder" = "$authority" ] || flag="authority=$holder"
  else fixed=$((fixed + 1)); fi
  if [ "$owner" = "$LOADER" ] && [ "$runnable" = "true" ] && [ "$named" = "$code" ] && [ "$flag" = "$want" ] && [ "$hash" = "$sha" ] && [ "$size" = "$bytes" ]; then
    echo "ok     $key  $address  $size bytes  sha256 $hash  $note$([ "$room" -gt 0 ] && echo ", $room bytes of empty room")"; matched=$((matched + 1))
  else
    echo "FAIL   $key  $address  owner=$owner runnable=$runnable code-account=$named authority-flag=$flag sha256=$hash size=$size expected sha256=$sha size=$bytes"; mismatch=$((mismatch + 1))
  fi
done
# A closed program: the account that held its code is gone. The program's own address stays on Solana as an empty name.
i=0
while [ "$i" -lt "$closed" ]; do
  key=$(jq -r ".closedPrograms[$i].key" "$MANIFEST"); address=$(jq -r ".closedPrograms[$i].address" "$MANIFEST"); code=$(jq -r ".closedPrograms[$i].codeAccount" "$MANIFEST")
  i=$((i + 1))
  if ! ask getAccountInfo "[\"$code\",{\"encoding\":\"base64\",\"commitment\":\"finalized\",\"dataSlice\":{\"offset\":0,\"length\":0}}]"; then echo "UNREAD $key  $address  the RPC gave no answer for the closed program's code account"; unread=$((unread + 1)); continue; fi
  if [ "$(jq -r '.result.value.owner // "missing"' "$tmp/answer.json")" = "$LOADER" ]; then echo "FAIL   $key  $address  listed as closed, but its code account $code still exists"; mismatch=$((mismatch + 1))
  else echo "closed $key  $address  no code left"; gone=$((gone + 1)); fi
done
total=$((count + closed))
if [ "$mismatch" -gt 0 ]; then echo "MISMATCH: $mismatch of $total programs differ from the manifest ($((matched + gone)) match, $unread unread)."; exit 1; fi
if [ "$unread" -gt 0 ]; then echo "UNREAD: $unread of $total programs could not be read; the $((matched + gone)) that were read match. This is a connection problem, not a mismatch."; exit 2; fi
echo "All $count programs match the manifest's fingerprints and byte lengths. $fixed cannot be changed$([ "$fixed" -lt "$count" ] && echo "; the other $((count - fixed)) can still be replaced by the wallet named above").$([ "$closed" -gt 0 ] && echo " $gone closed for good.")"
