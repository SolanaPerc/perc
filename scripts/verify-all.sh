#!/bin/sh
# One command for everything that can be checked here: Lean proofs, axiom audits, placeholder scan, test vectors,
# the differential tests against the Rust source and the compiled program files, the recomputation tool, and the
# program fingerprints. Read-only: no key, no wallet, no transaction.
#
#   sh scripts/verify-all.sh [solana-rpc-url]
#
# Every step prints PASS, FAIL or NOT RUN with the reason. Nothing is skipped silently.
# Exit codes: 0 every step ran and passed; 1 at least one step failed; 2 nothing failed but at least one step did
# not run (a missing tool or no network). A NOT RUN step proves nothing: read its reason.
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd); cd "$ROOT"
RPC="${1:-https://api.mainnet-beta.solana.com}"
LOG=$(mktemp -d); trap 'rm -rf "$LOG"' EXIT
pass=0; fail=0; skipped=0; summary=""
note() { summary="$summary
$1"; printf '%s\n' "$1"; }
ok() { pass=$((pass + 1)); note "PASS     $1"; }
bad() { fail=$((fail + 1)); note "FAIL     $1"; [ -r "$LOG/out" ] && tail -n 25 "$LOG/out" | sed 's/^/         | /'; }
skip() { skipped=$((skipped + 1)); note "NOT RUN  $1 — $2"; }
# run <label> <command...>: PASS when the command exits 0.
run() { label=$1; shift; if "$@" > "$LOG/out" 2>&1; then ok "$label"; else bad "$label"; fi; }
have() { command -v "$1" > /dev/null 2>&1; }

echo "== Lean: builds with warnings as errors, and what each theorem depends on"
PACKAGES="perc-oracle perc-vault perc-farm perc-governance"
if have lake; then
  for p in $PACKAGES; do
    echo "   toolchain for $p: $(cat "programs/$p/lean-toolchain")"
    run "lake build --wfail in programs/$p" sh -c "cd programs/$p && lake build --wfail"
    # Every audited theorem must print, and may rest only on Lean's three standard axioms. `sorryAx` fails here.
    run "axiom audit of programs/$p" sh -c "cd programs/$p && lake env lean -DwarningAsError=true scripts/AxiomAudit.lean > '$LOG/audit' && python3 - '$LOG/audit' scripts/AxiomAudit.lean <<'PY'
import re, sys
out = open(sys.argv[1]).read().replace('\n  ', ' ').strip().split('\n')
asked = re.findall(r'^#print axioms (\S+)', open(sys.argv[2]).read(), re.M)
seen = 0
for line in out:
    m = re.fullmatch(r\"'(\S+)' (?:does not depend on any axioms|depends on axioms: \[(.*?)\])\", line.strip())
    if not m: sys.exit('unrecognised audit line: ' + line)
    extra = set(filter(None, (m[2] or '').split(', '))) - {'propext', 'Quot.sound', 'Classical.choice'}
    if extra: sys.exit(m[1] + ' rests on ' + ', '.join(sorted(extra)))
    seen += 1
if seen != len(asked) or not asked: sys.exit(f'{seen} of {len(asked)} audited theorems printed')
print(seen, 'theorems, standard axioms only')
PY"
    [ -r "$LOG/out" ] && tail -n 1 "$LOG/out" | sed 's/^/         /'
  done
else
  for p in $PACKAGES; do skip "Lean build and axiom audit of programs/$p" "lake is not installed (https://lean-lang.org/install); its theorems were NOT compiled in this run"; done
fi

echo "== Lean: no placeholder proofs, no declared axioms"
# Comments are removed first, so prose may use the words and a proof may not.
if python3 - programs/perc-oracle/PercOracle programs/perc-vault/PercVault programs/perc-farm/PercFarm programs/perc-governance/PercGov programs/perc-governance/onchain/PercChain > "$LOG/out" 2>&1 <<'PY'
import pathlib, re, sys
hits, files = [], 0
for root in sys.argv[1:]:
    for path in sorted(pathlib.Path(root).rglob('*.lean')):
        files += 1
        text = path.read_text()
        code = re.sub(r'/-.*?-/', lambda m: '\n' * m.group(0).count('\n'), text, flags=re.S)
        for n, line in enumerate(code.split('\n'), 1):
            line = re.sub(r'--.*', '', line)
            if re.search(r'\b(sorry|admit|native_decide)\b', line) or re.match(r'\s*(axiom|unsafe)\s', line):
                hits.append(f'{path}:{n}: {line.strip()}')
print('\n'.join(hits) if hits else f'{files} Lean files, none uses sorry, admit, native_decide or declares an axiom')
sys.exit(1 if hits or not files else 0)
PY
then ok "placeholder scan: $(tail -n 1 "$LOG/out")"; else bad "placeholder scan: the lines above use sorry, admit, native_decide or declare an axiom"; fi
skip "Lean build of programs/perc-governance/onchain (the governance program's own source and account proofs)" "it needs the lean-svm toolkit and about an hour; run: bash programs/perc-governance/scripts/build-onchain.sh. Its files were scanned for placeholders above, not compiled"

echo "== Vectors: the committed test vectors are what the Lean definitions print"
if have lake; then run "vectors regenerate identically" sh programs/perc-oracle/scripts/vectors.sh; else skip "vectors regenerate identically" "lake is not installed; the committed vectors were used as they are"; fi

echo "== Differential tests: Rust source and compiled program files against the Lean vectors"
if have cargo; then
  run "Rust step() agrees with the model (host build, overflow checks on)" sh -c "cd programs/perc-metric && cargo test --locked --test lean_step"
  run "compiled perc_metric.so and perc_feed.so agree with the model in LiteSVM" sh -c "cd programs/perc-metric/runner && cargo test --locked --test lean_model"
else
  skip "Rust step() agrees with the model" "cargo is not installed"
  skip "compiled programs agree with the model in LiteSVM" "cargo is not installed"
fi
if have bunx && [ -d node_modules ]; then
  run "TypeScript agrees with the model, and the guarantee list matches the Lean files" bunx vitest run src/test/perc-oracle-vectors.test.ts src/test/perc-proof-center.test.ts
else skip "TypeScript agrees with the model" "bun or node_modules is missing (run: bun install)"; fi

echo "== Recomputation: the published example readings recompute to their stated values"
if have node; then
  for f in docs/perc-metric-examples/*.json; do run "recompute $f" node scripts/perc-metric/recompute.mjs "$f"; done
else skip "recompute the example readings" "node is not installed"; fi

echo "== Binaries: the program files the tests ran are the bytes on Solana"
run "local program files have the recorded SHA-256" sh -c "
  echo 'e17bfcac88745fcc727c2ff7ef5d94abb2bf305270e3e513a6675d64cb330881  programs/perc-metric/build/perc_metric.so' | sha256sum -c - &&
  echo '1c8e2864e8392515a980c9983b3e0dc90878017aea2bd2ecb8b2fe112f843d6f  programs/perc-feed/build/perc_feed.so' | sha256sum -c - &&
  grep -q e17bfcac88745fcc727c2ff7ef5d94abb2bf305270e3e513a6675d64cb330881 docs/perc-deployment.json &&
  grep -q 1c8e2864e8392515a980c9983b3e0dc90878017aea2bd2ecb8b2fe112f843d6f docs/perc-deployment.json"
if have curl && have jq; then
  sh scripts/verify-programs.sh "$RPC" > "$LOG/out" 2>&1; code=$?
  if [ "$code" = 0 ]; then ok "every deployed program read from Solana matches the manifest"
  elif [ "$code" = 2 ]; then skip "deployed programs read from Solana" "the RPC did not answer for every program ($(tail -n 1 "$LOG/out")); pass an RPC address as the first argument"
  else bad "deployed programs read from Solana: a confirmed mismatch"; fi
else skip "deployed programs read from Solana" "curl or jq is not installed"; fi
if have cargo-build-sbf || [ -n "${PLATFORM_TOOLS:-}" ]; then
  if [ -r scripts/check-rust-builds.sh ]; then run "programs rebuild from source to the recorded bytes" sh scripts/check-rust-builds.sh "$LOG/build"; else skip "programs rebuild from source" "scripts/check-rust-builds.sh is part of the public repository only"; fi
else skip "programs rebuild from source to the recorded bytes" "the Solana program builder is not installed (set PLATFORM_TOOLS to platform-tools v1.59); the files' hashes were compared, the build was not repeated"; fi

echo
echo "== Summary"
printf '%s\n' "$summary" | sed '/^$/d'
echo "$pass passed, $fail failed, $skipped not run."
echo "A passing run shows: the theorems compile; the model, the Rust and the TypeScript agree on the listed inputs; the program files are the bytes on Solana."
echo "It does not show that the compiled programs are correct for all inputs, that a number's inputs are true, or that one key PERC holds posts honestly."
[ "$fail" -gt 0 ] && exit 1
[ "$skipped" -gt 0 ] && exit 2
exit 0
