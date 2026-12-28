#!/usr/bin/env bash
# Rebuild the three Percolator programs PERC runs on Solana mainnet from the upstream source
# and print their SHA-256 fingerprints. Needs curl, tar, python3 and elan (Lean 4.36.0).
# Takes roughly ten minutes on eight cores. Uses no keys and sends nothing.
#
# Sources are fetched as archives at fixed revisions, the ones the upstream lake-manifest pins:
#   percolator-lean a0f07682dd3add187260e7fa8e16fa7c1adcffb2
#   lean-svm        d3694c162d7f2921cbada334524c6052174c962c
#   iris-lean       40e6418437a794dcd0429bfbe4d6b60fdafb2ecd
#   batteries       b4b25a3886a16daacaf6615c2eea7170a6e8f458
#   quote4          ff055a2fcc835935e0ae607339b455a5f5896b4b
set -euo pipefail
W="${1:-$PWD/perc-engine-rebuild}"
mkdir -p "$W"; cd "$W"
get() { rm -rf "$1"; mkdir "$1"; curl -fsSL "https://codeload.github.com/$2/tar.gz/$3" | tar -xz --strip-components=1 -C "$1"; }
get src aeyakovenko/percolator-lean a0f07682dd3add187260e7fa8e16fa7c1adcffb2
get lean-svm aeyakovenko/lean-svm d3694c162d7f2921cbada334524c6052174c962c
get iris leanprover-community/iris-lean 40e6418437a794dcd0429bfbe4d6b60fdafb2ecd
get batteries leanprover-community/batteries b4b25a3886a16daacaf6615c2eea7170a6e8f458
get Qq leanprover-community/quote4 ff055a2fcc835935e0ae607339b455a5f5896b4b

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
patch(f"{w}/src/lakefile.toml", [("lean-svm", f"{w}/lean-svm")])
patch(f"{w}/lean-svm/lakefile.toml", [("iris", f"{w}/iris/Iris")])
patch(f"{w}/iris/Iris/lakefile.toml", [("Qq", f"{w}/Qq"), ("batteries", f"{w}/batteries")])
for m in ["src", "lean-svm", "iris/Iris", "batteries", "Qq"]:
    p = f"{w}/{m}/lake-manifest.json"
    if os.path.exists(p): os.remove(p)
PY

cd src
lean --version
lake build Percolator.Core.Dispatch Percolator.OracleAdapter Percolator.OracleAmmMatcher 2>&1 | tail -1
lake build lean-svm:lean-svm 2>&1 | tail -1
BIN="$W/lean-svm/.lake/build/bin/lean-svm"
LIB="$W/lean-svm/.lake/build/lib/lean:$W/iris/Iris/.lake/build/lib/lean:$W/batteries/.lake/build/lib/lean:$W/Qq/.lake/build/lib/lean"
mkdir -p build
for spec in "Percolator.Core.Dispatch Percolator.Core.entrypoint percolator" \
            "Percolator.OracleAdapter Percolator.OracleAdapter.entrypoint oracle_adapter" \
            "Percolator.OracleAmmMatcher Percolator.OracleAmmMatcher.entrypoint oracle_amm_matcher"; do
  set -- $spec
  LEAN_PATH="$LIB:.lake/build/lib/lean" "$BIN" build "$1" "$2" -o "build/$3.so" --certify > "build/$3.log" 2>&1 || { echo "compile failed: $3"; tail -5 "build/$3.log"; exit 1; }
done
sha256sum build/percolator.so build/oracle_adapter.so build/oracle_amm_matcher.so
cat <<'EXPECTED'
expected (PERC mainnet, src/lib/perc-mainnet.ts):
a79323f143268571169ff496118d9e8149e0eb942297a40779e5280d0d947e26  percolator.so          113664 bytes
2b4c1e5a6cffe48634e00213b1ff4a4a5c15350a540b7c4b0dc0b957beba4182  oracle_adapter.so       25152 bytes
763e3465f58fa70bfe94f40ab688420fdfd240a9e89bbb52ea3fa634757990bc  oracle_amm_matcher.so   35472 bytes
EXPECTED
