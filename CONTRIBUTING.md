# Contributing

Keep changes small, reproducible and specific to the public client or Lean research.

## Client changes

```sh
bun install --frozen-lockfile
bun run check     # type check, lint, link check, tests with coverage
```

CI runs exactly this. `bun run test` alone is the fast loop.

The type check covers `src/` and every script that stands on the published files alone. These scripts are not type-checked here, each for the reason given; they are published so their receipts can be read against them:

| Script | Why it is not type-checked here |
| --- | --- |
| `scripts/perc-mainnet/open-vault.ts` | imports the hosted market registry (src/lib/perp-markets.server), which is not published |
| `scripts/perc-metric/open.ts` | imports the hosted market registry and price poster (src/lib/perp-markets.server, src/lib/perc-meme.server), which are not published |
| `programs/pumpfolio-perps/trading/rehearse-vault.ts` | imports the hosted liquidation runner (src/lib/perp-keeper.server), which is not published |
| `scripts/perc-farm/rehearse.ts` | needs the litesvm package, which is not a dependency of this package |

For a changed financial or eligibility rule, add a regression test with explicit inputs and expected results. Transaction-builder changes should retain parity checks against the vendored upstream client. Never put wallet keys, RPC credentials or real signing services in tests.

## Proof changes

Run `lake build --wfail` from `programs/perc-governance`, from `programs/perc-governance/onchain` and from `programs/perc-vault`. A change to the on-chain program changes its compiled bytes: rebuild with `scripts/build-onchain.sh` and update `onchain/programs.json`; that file records builds, and only [deployments](docs/deployments.md) says what is on Solana. State which definitions or assumptions changed and which theorems cover the change. A proof-model change does not authorize a deployment.

## Pull requests

Include the problem, the change, commands run and their results. Distinguish unit tests, private-chain rehearsals and confirmed mainnet transactions. Do not claim a test you did not run.

Do not submit generated dependency folders, build output, credentials or operational records. Keep upstream code attribution and its Apache-2.0 license intact. PERC-authored code has no additional license grant; contact the repository owner before reuse where permission is required.

## Documentation

State only what the evidence shows and name its kind: a theorem about a model, a fixture test, a private-chain run, a mainnet receipt. Never write that something was audited, reviewed or verified by an outside party unless it was. `bun run docs:check` must pass.

Report sensitive vulnerabilities privately; see [SECURITY.md](SECURITY.md).