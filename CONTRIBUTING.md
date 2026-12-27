# Contributing

Keep changes small, reproducible and specific to the public client or Lean research.

## Client changes

```sh
bun install --frozen-lockfile
bun run test
```

For a changed financial or eligibility rule, add a regression test with explicit inputs and expected results. Transaction-builder changes should retain parity checks against the vendored upstream client. Never put wallet keys, RPC credentials or real signing services in tests.

## Proof changes

Run `lake build` from `programs/perc-governance`. State which definitions or assumptions changed and which theorems cover the change. A proof-model change does not authorize a deployment.

## Pull requests

Include the problem, the change, commands run and their results. Distinguish unit tests, private-chain rehearsals and confirmed mainnet transactions. Do not claim a test you did not run.

Do not submit generated dependency folders, build output, credentials or operational records. Keep upstream code attribution and its Apache-2.0 license intact. PERC-authored code has no additional license grant; contact the repository owner before reuse where permission is required.

Report sensitive vulnerabilities privately; see [SECURITY.md](SECURITY.md).