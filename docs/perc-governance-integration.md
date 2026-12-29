# PERC's governance program next to the engine: what runs, what it reads, what is missing

**Nothing here is deployed.** Every result below comes from LiteSVM, a virtual machine on one computer. No
network saw any of these transactions. Nobody outside PERC has reviewed any of it. The program is PERC's, not
Toly's.

Five kinds of claim are kept apart on this page:

| Kind | What exists for the governance program |
| --- | --- |
| (a) Source matches binary | Yes, for both compiled programs: the build script compiles the source to the recorded size and SHA-256 (section 6). |
| (b) Binary matches a deployed program | Not any more. `perc_governance_core.so` (sha256 `1886a46d…191c`) was at `EZdZk9MtAW4PtfYQPoBRZYsgvmBSTN6Bkrs2AhQH5j9n` on mainnet from 28 Dec 2026 and was never used there; on 29 Dec 2026 PERC's deploy wallet replaced it at that address with the pool-priced program (`docs/perc-governance-pools.md`), which is what `sh scripts/verify-programs.sh` now checks. The engine's Core, used as a test fixture, is also the program PERC runs on mainnet. |
| (c) Theorem about a Lean model | The rules and their 64-bit forms (`PercGov/`), checked by `lake build --wfail`. |
| (d) Theorem about compiled execution | None of ours. `lean-svm --certify` certifies its own lowering, optimisation and refinement steps for these bytes; its read-bounds check gave **no certificate** for either program. |
| (e) Independent audit | None. |

## 1. What the engine's consumer accepts

The engine's Incentives program reads a **144-byte account whose first word is `"GVRP"`** and nothing else. It
does not call the governance program, does not retally anything, and does not look at a market price. It checks
that the account is owned by the governance program it was configured with, that its realm matches, that its
size is exactly 144, and that its `passed` and `actionKind` fields say what the instruction expects.

The layout, from `Percolator/GovernanceModule.lean:95–110` in `aeyakovenko/percolator-lean` at the revision
whose bytes are deployed on mainnet (`a0f07682dd3add187260e7fa8e16fa7c1adcffb2`), where the engine's own comment
calls it "the canonical layout that `IncentivesModule` reads directly":

| Offset | Width | Field |
| ---: | ---: | --- |
| 0 | 4 | magic `"GVRP"` (`0x50525647`) |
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

`IncentiveConfig` (208 bytes) stores `govProgram` at 40 and `govRealm` at 72, both supplied when the distributor
is initialized. The producer's identity is therefore **configured, not hardcoded**.

What Incentives does with the record, read from `Percolator/IncentivesModule.lean` at the same revision:

- `ApplyGovProposal` (op 4) requires `passed == 1`. Any other value is refused with `notPassed` (813).
- `VetoPendingActivation` (op 8) requires `passed == 2` on the original proposal, and cancels only the pending
  change that names that proposal's number, and only while it has not taken effect.
- Neither instruction reads `snapshotSupply` or `yesVotes`. In the engine those two are read only by the test
  governance module's own vote counting.

## 2. Status, `snapshotSupply` and `yesVotes`, reconciled with that consumer

| Field | PERC writes | What the real consumer does with it | Result |
| --- | --- | --- | --- |
| `passed = 1` | when the two readings pass the rule (`PercGov.M64.decided`) | applies the proposal | Compatible. Shown with the consumer's bytes. |
| `passed = 3` | when they do not | refuses to apply (`notPassed`), refuses to cancel (`notPassed`) | Compatible with Incentives: 3 is neither 1 nor 2. It is still **not a value the engine's vocabulary contains**. The engine's own module has no terminal "failed": a proposal that does not win stays 0 until it is closed. PERC needs a terminal value so a pair can be settled. A consumer that treats every non-zero value as decided would misread it. |
| `passed = 2` | by op 13 only: a veto proposal (kind 3, `targetKey` = the original) that itself passed takes a passed proposal back | cancels the pending change | Compatible. Shown with the consumer's bytes. |
| `snapshotSupply`, `yesVotes` | 0, always | never read | Compatible with Incentives. They carry nothing, because a PERC decision comes from two readings, not from a count of coins. `percolator-futarchy` reuses them with other meanings; PERC does not, so a consumer that expects a tally finds zeros. |

One difference from the engine's own veto: there, a veto needs a coin majority larger than the original's. In
PERC a veto is an ordinary proposal decided by its own two markets. Nothing compares it with the strength of the
original decision.

`runner/tests/incentives.rs` loads `incentives_module.so`, the engine's Incentives program built unchanged at
`a0f07682` (38,760 bytes, SHA-256 `36c38222…721cbe`, the fingerprint the engine's own source records), opens it
with PERC's program and realm as its governance, and shows:

- an open proposal is refused (813), a failed one (`passed = 3`) is refused by both instructions (813);
- a proposal of another realm is refused (812), and so is a passed proposal when Incentives was opened with
  another governance program (812);
- a passed set-rate proposal is applied: the pending rate, its epoch and the proposal's number are written, and
  the rate in force does not change; a second application is refused (814);
- a veto that has not passed, a veto against another proposal, and a non-veto are refused by PERC's op 13 (817);
- after a passed veto, the original reads `passed = 2`, and Incentives cancels the pending change.

## 3. The market accounts the program reads

`PercChain.Core.dispatch` (`onchain/PercChain/CoreProgram.lean`, compiled as `perc_governance_core.so`) reads the
engine's **464-byte Core market record** at the deployed revision. The offsets are in
`onchain/PercChain/PercolatorReader.lean` and are bound to the vendored engine client by
`src/test/perc-governance-layout.test.ts`.

A reading (op 4) is counted only when, for each of the two markets:

- the account is the one the proposal's pair names for that side;
- it is owned by the pair's market program, which is the realm's market program;
- it is exactly 464 bytes and its first word is `"MKTP"`;
- its exchange and its price key are the pair's;
- `PercGov.Mark64.admits` accepts its words: active, a mark above 0 and at most 2^24, set not after the current
  slot, not older than the market's own limit and not older than the pair's limit;
- **its mark equals the pair's own mark for that side** (section 4).

`runner/tests/core.rs` loads `percolator.so`, the engine's Core built unchanged at `a0f07682` (113,664 bytes,
SHA-256 `a79323f1…947e26`, also the Core program PERC runs on mainnet). The test sends it `InitDex`,
`CreateMarket` and `UpdateOracle`; the two market accounts of every proposal are written by the engine, not by
the test. It shows a counted reading, and refusals for: the two markets swapped, another market of the same
exchange, the pair of another proposal, one market for both sides, markets of two exchanges, of two price keys,
of another program, a 48-byte stand-in account, and marks that are too old. For eleven further refusals the test
edits the bytes of the engine's market account by hand and says so in a comment: another owner, another first
word, 465 bytes, another exchange, another price key, an inactive market, a mark of 0, a mark over 2^24, a mark
set in a later slot, a mark older than the market's own limit, and a mark the pair's fills do not give.

The older program `PercChain.dispatch` (`perc_governance.so`) still reads 48-byte `"PGMK"` stand-in accounts. It
is kept for its own four tests (`runner/tests/life.rs`) and nothing else uses it.

## 4. Where a PASS price and a FAIL price come from

A Core market's `markPrice` is an **oracle mark**: whatever the market's price key last posted. It is not a
last-trade price, and one underlying price cannot say what a coin is worth *if a proposal passes* and what it is
worth *if it fails*. Two ordinary Core markets with the same underlying would show the same number twice.

So the two prices do not come from Core. They come from the pair:

1. Each proposal has one pair record, written in the same instruction that opens the proposal. It keeps one mark
   for the pass side and one for the fail side. Both start at the proposal's opening price.
2. Only a **fill on that side** moves that side's mark (op 10): a transfer of that side's claims from one
   account to another, signed by both owners, with the price they name. A fill counts from the pair's least size
   on, and moves the mark toward the named price by one step at most (`PercGov.mark64`, proved equal to
   `ConditionalMark.markAfter`).
3. The price key posts the pair's mark to the engine's market for that side. Core accepts it within its own
   limits (a bounded move per update, one update per slot).
4. A reading counts a Core market only when its mark **is** the pair's mark for that side. A price key that
   posts anything else gets no reading at all.
5. The reading then moves by one step at most toward that mark, and the decision compares the two averages over
   the whole period (`PercGov.M64.observe`, `decided`).

What this does **not** give:

- **The named price is not checked against anything.** Two accounts that agree, or one person with two accounts,
  can name any price up to 2^24. Nothing is charged for a fill: no fee is modelled or taken.
- `moving_costs_volume` says how much has to change hands for a mark to move: a move of `d` needs
  `d × minSize / step` of volume. It is a **volume bound**. The same claims can be passed back and forth.
- The fills are transfers inside the pair. They are **not** trades on Core's own order matching, and Core's
  bookkeeping of positions, margin and liquidation is not connected to the pair in any way.
- The price key is an ordinary key held by whoever opened the markets. If it stops posting, readings stop and the
  proposal fails for lack of readings. The program does not post to Core itself.
- The least size and the age limit of a pair are chosen by whoever opens the proposal.

## 5. The pair, from money in to payout

| Op | What it does | Rule it computes |
| ---: | --- | --- |
| 3 | opens a proposal, its decision record and its pair, on two engine markets | — |
| 7 | opens an account in a pair | `Conditional.Step.join` |
| 8 | money in: lamports sent to the pair account in the same transaction become the same claim on each side | `splitFits`, `Conditional.Step.split` |
| 9 | money out while open: a whole set is money | `mergeHas`, `Conditional.Step.merge` |
| 10 | a fill on one side, and that side's mark | `moveHas`, `Conditional.Step.move`, `mark64` |
| 4 | reads the two markets | `Mark64.admits`, `M64.observe` |
| 5 | decides | `M64.decided` |
| 11 | the pair takes the outcome of its decided proposal, once | `outcome64`, `Conditional.Pair.settle` |
| 12 | an account is paid its claim on the side that happened; the other side is void | `payout64`, `Conditional.Step.redeem` |
| 13 | a passed veto takes a passed proposal back | — |

The collateral is lamports held by the pair account. `runner/tests/core.rs` runs a whole life that passes and one
that fails, and checks that the vault ends at zero and the pair account holds exactly what it held before any
money came in.

What is proved, and about what:

- The arithmetic the handlers call is proved equal to the rules, in natural numbers and without wrapping
  (`PercGov/ConditionalMachine.lean`: `mark64_spec`, `mark64_le_cap`, `mark64_pos`, `split64_spec`,
  `merge64_spec`, `move64_spec`, `outcome64_spec`, `payout64_spec`; `ConnectedMachine.lean`: `admits_spec`,
  `observeMarkets_rep`). These are theorems about Lean functions.
- Ops 0 and 5 are the handlers of the older program, with their existing proofs about accounts.
- **Ops 3, 4 and 7 to 13 have no proofs about what they do to accounts.** That each one checks what it should and
  writes only what it should rests on reading the source and on the LiteSVM tests. In particular it is not
  proved that the records of a pair, taken together, are a `Conditional.Pair`, so `good_step` (the vault always
  holds every claim) is a theorem about the model, not about this program.

## 6. Every compiled file

| File | Bytes | SHA-256 | Built | What it is |
| --- | ---: | --- | --- | --- |
| `perc_governance.so` | 13,312 | `3ca15c2a2155d8e30ce5e699079460bdc5edb376e9006f0afc22228110ab57d3` | 27 Dec 2026; rebuilt to the same bytes on 28 Dec 2026, twice | the older program, 4 handlers, stand-in markets |
| `perc_governance_core.so` | 20,472 | `1886a46d6e7825e5ba1593045f69a2c614c8c903f3211066dd35c74397c4191c` | 28 Dec 2026 | the program of this page, 11 handlers, engine markets |
| `fixtures/engine/percolator.so` | 113,664 | `a79323f143268571169ff496118d9e8149e0eb942297a40779e5280d0d947e26` | 28 Dec 2026, from the engine's source | the engine's Core, not PERC's code |
| `fixtures/engine/incentives_module.so` | 38,760 | `36c38222afeb5c38f306da7b2a212e22a8621beafdab2c2583535d5f9a721cbe` | 28 Dec 2026, from the engine's source | the engine's Incentives, not PERC's code |

For both of PERC's files the compiler reported: translation certified, lowering certified, optimisation
certified, refinement certified with 0 unverified peephole rewrites, and **read-bounds not certified**
(`checkDataLenBounds found no certificate`).

```sh
programs/perc-governance/scripts/build-onchain.sh /tmp/perc-gov          # both programs, compared with onchain/programs.json
programs/perc-governance/scripts/build-engine-fixtures.sh /tmp/perc-eng  # the two engine programs, compared with SHA256SUMS
cd programs/perc-governance/runner
PERC_SO=/tmp/perc-gov/out/perc_governance.so PERC_CORE_SO=/tmp/perc-gov/out/perc_governance_core.so cargo test --locked
bunx vitest run src/test/perc-governance-layout.test.ts                  # the two records against the engine's offsets
```

`cargo test` runs 11 stories: 4 of the older program, 5 with the engine's Core, 2 with the engine's Incentives.

## 7. What is still missing

- Proofs about accounts for ops 3, 4 and 7 to 13, and the invariant that ties a pair's records to
  `Conditional.Pair`.
- A read-bounds certificate from the compiler.
- Real price discovery. A fill's price is named, not found. The design this points at is the two sides as Core
  markets whose collateral is the side's claim, traded through Core's own matching, with the mark taken from
  those fills. None of that exists.
- A fee, or any other cost, on a fill.
- The program posting its mark to Core itself, instead of a key doing it.
- Collateral other than lamports. Core's own collateral is a token; the pair's is not.
- A bound on who may open proposals and with what least size and age limit.
- A veto rule that weighs the veto against the original decision.
- A run on a validator or a network, and any review by somebody outside PERC.
- An Incentives distributor opened for PERC's program on any network. There is none, because the program is not
  deployed.

## 8. Revision pins

| What | Revision |
| --- | --- |
| Engine bytes deployed on mainnet, and the engine fixtures | `a0f07682dd3add187260e7fa8e16fa7c1adcffb2` |
| Toolkit that engine pins (builds the fixtures) | `d3694c162d7f2921cbada334524c6052174c962c` |
| Toolkit `onchain/lakefile.toml` pins (builds PERC's program) | `dea58dfc7b09bc3f39b1624c7b47a2e7fb626cc5` |
| Engine repository's head when this was read | `1ca436a9cfbe688bbb1c8f89a90acb5bc5bb0419`, pinning toolkit `8393f43f591e5caf7a0b4e68725d0d231bc7bc44` |

PERC's program and the engine fixtures are built with two different toolkit revisions. The program is not
deployed, so no live byte depends on that.
