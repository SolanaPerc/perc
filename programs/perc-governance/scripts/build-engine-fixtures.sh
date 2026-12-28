#!/usr/bin/env bash
# Rebuild the two programs of Toly's Lean Percolator that the tests in runner/ load, from the upstream source,
# and compare them with runner/fixtures/engine/SHA256SUMS. Needs curl, tar, python3 and elan (Lean 4.36.0).
# About 15 minutes on eight cores. Uses no keys, sends nothing.
#
#   scripts/build-engine-fixtures.sh [work-folder]
#
# Sources are fetched as archives at fixed revisions, the ones the upstream lake-manifest pins:
#   percolator-lean a0f07682dd3add187260e7fa8e16fa7c1adcffb2   (the revision whose Core runs on mainnet for PERC)
#   lean-svm        d3694c162d7f2921cbada334524c6052174c962c
#   iris-lean       40e6418437a794dcd0429bfbe4d6b60fdafb2ecd
#   batteries       b4b25a3886a16daacaf6615c2eea7170a6e8f458
#   quote4          ff055a2fcc835935e0ae607339b455a5f5896b4b
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
W="${1:-$PWD/perc-engine-fixtures}"
export PATH="$HOME/.elan/bin:$PATH"
mkdir -p "$W"; W="$(cd "$W" && pwd)"; cd "$W"
get() { rm -rf "$1"; mkdir "$1"; curl -fsSL "https://codeload.github.com/$2/tar.gz/$3" | tar -xz --strip-components=1 -C "$1"; }
get src aeyakovenko/percolator-lean a0f07682dd3add187260e7fa8e16fa7c1adcffb2
get lean-svm aeyakovenko/lean-svm d3694c162d7f2921cbada334524c6052174c962c
get iris leanprover-community/iris-lean 40e6418437a794dcd0429bfbe4d6b60fdafb2ecd
get batteries leanprover-community/batteries b4b25a3886a16daacaf6615c2eea7170a6e8f458
get Qq leanprover-community/quote4 ff055a2fcc835935e0ae607339b455a5f5896b4b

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
lake build Percolator.Core.Dispatch Percolator.IncentivesModule 2>&1 | tail -1
lake build lean-svm:lean-svm 2>&1 | tail -1
BIN="$W/lean-svm/.lake/build/bin/lean-svm"
LIB="$W/lean-svm/.lake/build/lib/lean:$W/iris/Iris/.lake/build/lib/lean:$W/batteries/.lake/build/lib/lean:$W/Qq/.lake/build/lib/lean"
mkdir -p build
for spec in "Percolator.Core.Dispatch Percolator.Core.entrypoint percolator" \
            "Percolator.IncentivesModule Percolator.IncentivesModule.entrypoint incentives_module"; do
  set -- $spec
  LEAN_PATH="$LIB:.lake/build/lib/lean" "$BIN" build "$1" "$2" -o "build/$3.so" --certify > "build/$3.log" 2>&1 || { echo "compile failed: $3"; tail -5 "build/$3.log"; exit 1; }
done
cd build
sha256sum percolator.so incentives_module.so
echo "== compare with runner/fixtures/engine/SHA256SUMS =="
sha256sum -c "$HERE/runner/fixtures/engine/SHA256SUMS"
