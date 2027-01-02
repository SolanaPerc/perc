#!/bin/sh
# Requires cargo-build-sbf 4.3.0 and the verified v1.57 platform-tools cache.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd -P)
cd "$root/programs/perc-feed"
case "$(cargo-build-sbf --version)" in
  "cargo-build-sbf 4.3.0"*) ;;
  *) echo "Expected cargo-build-sbf 4.3.0" >&2; exit 1 ;;
esac
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export CARGO_TARGET_DIR="$work/target"
cargo-build-sbf --tools-version v1.57 --skip-tools-install --arch v3 \
    --sbf-out-dir "$work/out" -- --locked
python3 - "$root/docs/perc-deployment.json" "$work/out/perc_feed.so" <<'PY'
import hashlib
import json
from pathlib import Path
import sys

manifest, binary = map(Path, sys.argv[1:])
feed, = (p for p in json.loads(manifest.read_text())["programs"] if p["key"] == "feed")
data = binary.read_bytes()
actual = (len(data), hashlib.sha256(data).hexdigest())
expected = (feed["bytes"], feed["sha256"])
if actual != expected:
    sys.exit(f"FAIL feed: built {actual}, recorded {expected}")
print(f"OK feed: {actual[0]} bytes, sha256 {actual[1]}")
PY
