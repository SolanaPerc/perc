# What it would take to connect PERC's governance to the engine

This is a contract, not a claim. Nothing here is deployed, and nothing here has been run against the engine's
own bytes.

## 1. What the engine actually accepts

The engine's Incentives program reads a **144-byte account whose first word is `"GVRP"`** and nothing else. It
does not call the governance program, does not retally anything, and does not look at a market price. It checks
that the account is owned by the governance program it was configured with, that its realm matches, that its
size is exactly 144, and that its `passed` and `actionKind` fields say what the instruction expects.

The layout, from `Percolator/GovernanceModule.lean:95–110` in `aeyakovenko/percolator-lean` at the revision
whose bytes are deployed on mainnet (`a0f07682dd3add187260e7fa8e16fa7c1adcffb2`), where the engine's own comment
calls it "the canonical layout that `IncentivesModule` reads directly":

| Offset | Width | Field |
| ---: | ---: | --- |
| 0 | 4 | magic `"GVRP"` |
| 4 | 1 | `passed` — 0 open, 1 passed, 2 vetoed |
| 5 | 1 | `actionKind` — 0 add target, 1 set weight, 2 set rate, 3 veto |
| 6 | 1 | `targetKind` |
| 7 | 1 | padding |
| 8 | 32 | `realm` |
| 40 | 8 | `proposalId` |
| 48 | 32 | `targetKey` |
| 80 | 32 | `receiptProgram` |
| 112 | 8 | `newValue` |
| 120 | 8 | `votingEndSlot` |
| 128 | 8 | `snapshotSupply` |
| 136 | 8 | `yesVotes` |

`src/test/fixtures/perc-gov-proposal.json` carries these offsets with the revision they were read from, and
`src/test/perc-governance-layout.test.ts` checks PERC's own record against them.

The producer's identity is **configured, not hardcoded**: `IncentiveConfig` stores `govProgram` at 40 and
`govRealm` at 72, both supplied when the distributor is initialized. A new governance program can therefore be
accepted without changing Incentives, provided the distributor is initialized for that program and realm.

## 2. What PERC writes

`programs/perc-governance/onchain/PercChain/Layout.lean` declares `Proposal` with the same offsets and the same
144-byte size, and the same `"GVRP"` magic. A test binds it to the vendored engine client
(`src/test/perc-governance-layout.test.ts`).

## 3. Two differences that would break a real consumer

**`passed` uses a value the engine never produces.** PERC's rule writes `1` when the decision passes and `3`
when it fails (`PercGov/Machine.lean`, `if passes64 r q then 1 else 3`). The engine's vocabulary is
`0 open, 1 passed, 2 vetoed`. A consumer that switches on `passed` sees an unknown value for every PERC
proposal that fails.

**`snapshotSupply` and `yesVotes` are left at zero.** PERC's decision comes from two market readings, not from
a coin tally, so those two fields carry nothing. The engine's own Incentives code does not read them for the
rate, weight and target actions — but a future consumer might, and the futarchy experiment already uses them
with different meanings.

Neither difference stops a proposal from being *read*. Both mean PERC's output is not yet a drop-in replacement
for the engine's own governance module.

## 4. What PERC does not have

- No program that creates the `Pair` record the decision reads, so no one can open a decision end to end.
- No settlement or redemption opcodes.
- No replacement for op 3 that takes a real engine market account; the handler still reads the stand-in
  `"PGMK"` record.
- No audit proofs over the reader that matches the deployed engine's 464-byte market layout.
- No test that loads the engine's own compiled bytes.
- The compiled entry point does not reach the pinned reader at all: `PercChain.dispatch` imports `OpenRealm`,
  `Propose`, `Observe` and `Finalize` only, so the 13,312 bytes that run read the stand-in `"PGMK"` market, not the
  464-byte engine record.
- No Incentives distributor initialized for PERC's program and realm — there is no PERC governance program to
  initialize one for.

## 5. How to check any of this

```sh
cd programs/perc-governance && lake build --wfail     # the rules and their proofs
lake env lean scripts/AxiomAudit.lean                 # which axioms the proofs rest on
bunx vitest run src/test/perc-governance-layout.test.ts  # both records, against the engine's own offsets
```

The engine's own gate is `scripts/build-and-test.sh` in `aeyakovenko/percolator-lean`; it builds the programs,
audits axioms, compiles each with `--certify`, checks the emitted bytes against `programs.json`, and runs the
LiteSVM tests.

Reproduced 28 Dec 2026: the recipe in `programs/perc-governance/README.md` produced the 13,312-byte binary with
the fingerprint `programs.json` records (`3ca15c2a…ab57d3`), and its four LiteSVM stories passed against those
bytes. The compiler's read-bounds check gave no certificate, as it does for most programs of percolator-lean.

## 6. Revision pins

| What | Revision |
| --- | --- |
| Engine bytes deployed on mainnet | `a0f07682dd3add187260e7fa8e16fa7c1adcffb2` |
| Toolkit that engine pins | `d3694c162d7f2921cbada334524c6052174c962c` |
| Toolkit `onchain/lakefile.toml` pins | `dea58dfc7b09bc3f39b1624c7b47a2e7fb626cc5` |
| Engine repository's current head | `1ca436a9cfbe688bbb1c8f89a90acb5bc5bb0419`, pinning toolkit `8393f43f591e5caf7a0b4e68725d0d231bc7bc44` |

Three different toolkit revisions. The on-chain governance program is not deployed, so no live byte depends on
any of them, but a build of `onchain/` is not a build of the engine's toolkit.
