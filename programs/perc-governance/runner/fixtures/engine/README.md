# The engine's own bytes

Two compiled programs of Toly's Lean Percolator (`aeyakovenko/percolator-lean`, Apache-2.0), built unchanged from
revision `a0f07682dd3add187260e7fa8e16fa7c1adcffb2` with the toolkit that revision pins
(`aeyakovenko/lean-svm` at `d3694c162d7f2921cbada334524c6052174c962c`). They are not PERC's code. The tests load them
so that PERC's governance program meets real engine accounts and the engine's real consumer, not stand-ins.

| File | Bytes | SHA-256 | What the tests use it for |
|---|---:|---|---|
| `percolator.so` | 113,664 | `a79323f143268571169ff496118d9e8149e0eb942297a40779e5280d0d947e26` | Core. Creates the exchange and the two 464-byte market accounts of a proposal (`InitDex`, `CreateMarket`) and takes their marks (`UpdateOracle`) |
| `incentives_module.so` | 38,760 | `36c38222afeb5c38f306da7b2a212e22a8621beafdab2c2583535d5f9a721cbe` | Incentives. Reads PERC's 144-byte proposal accounts, applies one that passed, cancels the change of one that was vetoed |

Both fingerprints are the ones the engine's own source records at that revision
(`Percolator/Verify/TypedCertifiedIndex.lean`). `percolator.so` is also, byte for byte, the Core program PERC runs
on mainnet (`docs/perc-deployment.json`). `incentives_module.so` is not deployed by PERC anywhere.

Rebuild them and compare:

```sh
programs/perc-governance/scripts/build-engine-fixtures.sh /tmp/perc-engine-fixtures
```

Rebuilt 28 Dec 2026 from the archives of those revisions: both files matched.
