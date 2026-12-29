## Change

What problem does this solve?

## Verification

Commands run and their results. Keep these apart: unit and fixture tests, proof builds, private-chain runs, mainnet receipts.

- [ ] `bun run check` (type check, lint, link check, tests with coverage)
- [ ] `lake build --wfail` for each Lean package touched
- [ ] Recorded fingerprints updated if compiled bytes changed (`onchain/programs.json`, `src/lib/perc-deployment.ts` and the regenerated `docs/perc-deployment.json`)

## Safety and compatibility

Changed rules or assumptions, upstream compatibility, limitations. State anything that is not proved or not tested.
