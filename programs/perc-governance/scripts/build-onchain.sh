#!/usr/bin/env bash
# Rebuild PERC's governance program for Solana from this folder and print the size and SHA-256 of
# every compiled entry point. Needs curl, tar, python3 and elan (Lean 4.36.0). Uses no keys, sends nothing.
# About 20 minutes on eight cores the first time; the toolkit build is kept in the work folder.
#
#   scripts/build-onchain.sh [work-folder]
#
# The toolkit is fetched as an archive at a fixed revision. At that revision it has no dependencies of its own:
#   lean-svm   dea58dfc7b09bc3f39b1624c7b47a2e7fb626cc5   (the pin in onchain/lakefile.toml)
# The compiled files land in <work-folder>/out/. Compare them with onchain/programs.json.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
W="${1:-$PWD/perc-governance-build}"
export PATH="$HOME/.elan/bin:$PATH"
mkdir -p "$W"; W="$(cd "$W" && pwd)"
get() { [ -d "$W/$1" ] && return 0; mkdir -p "$W/$1.part"; curl -fsSL "https://codeload.github.com/$2/tar.gz/$3" | tar -xz --strip-components=1 -C "$W/$1.part"; mv "$W/$1.part" "$W/$1"; }
get lean-svm aeyakovenko/lean-svm dea58dfc7b09bc3f39b1624c7b47a2e7fb626cc5

# A clean copy of the two packages: the rules (PercGov) and the program (onchain).
rm -rf "$W/gov"; mkdir -p "$W/gov"
cp -R "$HERE/PercGov" "$HERE/PercGov.lean" "$HERE/lakefile.toml" "$HERE/lean-toolchain" "$HERE/scripts" "$W/gov/"
mkdir -p "$W/gov/onchain"
cp -R "$HERE/onchain/PercChain" "$HERE/onchain/PercChain.lean" "$HERE/onchain/lakefile.toml" "$HERE/onchain/lean-toolchain" "$HERE/onchain/programs.json" "$W/gov/onchain/"

# Point each package at the local copies instead of git, and drop the manifests that name git.
W="$W" python3 - <<'PY'
import os, re
w = os.environ["W"]
def patch(path, deps):
    s = open(path).read()
    for name, target in deps:
        t = re.sub(r'\[\[require\]\]\nname = "%s"\n(?:[^\[]*?)(?=\n\[\[|\n#|\Z)' % name,
                   '[[require]]\nname = "%s"\npath = "%s"\n' % (name, target), s, count=1, flags=re.S)
        if t == s: raise SystemExit("dependency %s not found in %s" % (name, path))
        s = t
    open(path, "w").write(s)
patch(f"{w}/gov/onchain/lakefile.toml", [("lean-svm", f"{w}/lean-svm")])
p = f"{w}/lean-svm/lake-manifest.json"
if os.path.exists(p): os.remove(p)
PY

cd "$W/gov"
lean --version
echo "== the rules and their proofs =="
lake build --wfail 2>&1 | tail -1
lake env lean scripts/AxiomAudit.lean | sort -u | tail -5
cd onchain
echo "== the program and its proofs =="
lake build 2>&1 | tail -1
lake build lean-svm:lean-svm 2>&1 | tail -1
BIN="$W/lean-svm/.lake/build/bin/lean-svm"
LIB="$W/lean-svm/.lake/build/lib/lean:$W/gov/.lake/build/lib/lean"
mkdir -p "$W/out"
python3 -c "
import json
for p in json.load(open('programs.json')): print(p['module'], p['entry'], p['file'])
" | while read -r module entry file; do
  echo "== compile $entry =="
  LEAN_PATH="$LIB:.lake/build/lib/lean" "$BIN" build "$module" "$entry" -o "$W/out/$file" --certify > "$W/out/$file.log" 2>&1 \
    || { echo "compile failed: $entry"; tail -20 "$W/out/$file.log"; exit 1; }
  grep -E "ELF .so size|translation|refinement|read-bounds" "$W/out/$file.log" || true
done
echo "== compiled, against onchain/programs.json =="
python3 - "$W/out" <<'PY'
import hashlib, json, pathlib, sys
out = pathlib.Path(sys.argv[1]); bad = 0
for p in json.load(open("programs.json")):
    b = (out / p["file"]).read_bytes(); h = hashlib.sha256(b).hexdigest()
    same = h == p["sha256"] and len(b) == p["size"]
    bad += not same
    print(("MATCH   " if same else "DIFFERS ") + f'{p["file"]}  {len(b)} bytes  {h}' + ("" if same else f'   recorded: {p["size"]} bytes  {p["sha256"]}'))
sys.exit(1 if bad else 0)
PY
