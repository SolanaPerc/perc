# perc-oracle

Lean 4 models of PERC's two price programs and of the code that picks what to post, with theorems about them.
Lean 4.36.0, no dependencies.

**These are models.** They were written by reading `programs/perc-metric/src/lib.rs`,
`programs/perc-feed/src/lib.rs` and `src/lib/perc-metric.ts`. No theorem here is a statement about the compiled
programs on Solana, and the deployed programs are not formally verified. The models are compared with the Rust
source and with the deployed program files on generated inputs (below): that is testing, not proof.

One key PERC's server holds writes every price. Nothing here makes these feeds decentralised or trustless.

| File | Models | States |
| --- | --- | --- |
| `PercOracle/Words.lean` | `u64`, `u128`, `saturating_add` | The widened product and the saturating sum cannot wrap |
| `PercOracle/Metric.lean` | `step`, `open`, `post` of `perc-metric` | Definitions only, checks in the source's order |
| `PercOracle/MetricProofs.lean` | the same | Price bounds, the exact step with its rounding, the wait, refreshes keep the movement slot, terms never change, poster only, refusals change nothing, no word wraps; and the exceptions: first post free, refresh always allowed, refresh may replace the stored hash |
| `PercOracle/Feed.lean` | `post` of `perc-feed` | Price and confidence bounds, poster only, and that there is no movement limit at all |
| `PercOracle/Formulas.lean` | `percHoldersValue`, `percVolumeValue`, `percProfitValue` | Floors, rounding direction, order independence, where a number is pinned |
| `PercOracle/Poster.lean` | `percMetricStep`, `percMetricNextValue`, `percMetricPostValue` | The site's choice is never refused by the program's rules, never overshoots, and exactly when it can and cannot move |

What the model leaves out is written at the top of `Metric.lean`: accounts and derived addresses, signatures,
atomicity, the compiled bytes.

## Check

```sh
lake build --wfail                       # every theorem, warnings as errors
lake env lean scripts/AxiomAudit.lean    # 54 theorems; only propext, Classical.choice, Quot.sound
sh scripts/vectors.sh                    # vectors/oracle.txt is what the definitions print
```

## Model against implementation

`scripts/Vectors.lean` prints what the definitions compute on fixed boundary cases and inputs from a fixed-seed
generator (`vectors/oracle.txt`, 16,745 lines). Three tests read that file:

| Test | Runs | Lines |
| --- | --- | --- |
| `programs/perc-metric/runner/tests/lean_model.rs` | The program files with the mainnet fingerprints, in LiteSVM (signature checking off, so the poster's account is marked as signer without its key) | 45 openings, 1,600 posts, 300 coin-price posts |
| `programs/perc-metric/tests/lean_step.rs` | The Rust `step`, host build with overflow checks | 10,300, of which 659 are panics the model predicts |
| `src/test/perc-oracle-vectors.test.ts` | The TypeScript | 3,000 next values, 1,500 formula inputs, every reachable step line |

Known difference, tested and stated: outside what the program can reach (a last price of zero, a step above 25%)
the TypeScript computes on unbounded integers while the Rust truncates, saturates or panics.

Everything at once, from the repository root: `sh scripts/verify-all.sh`.

Trust assumptions and the formulas of the three numbers: `docs/perc-oracle-trust.md`. Every statement with its
label: `docs/perc-proof-coverage.md`.
