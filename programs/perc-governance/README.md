# PERC governance: decision markets for Percolator, in Lean

**Research software. Not audited. Not deployed anywhere.**

Toly's Lean Percolator (`aeyakovenko/percolator-lean`) ships a test governance module: coin holders vote, more than
half of all coins passes a proposal. This package is the start of the replacement he asked for: a proposal is decided
by two markets, one that prices the outcome if the proposal passes and one if it fails.

## What is here

The rules and their proofs, as plain Lean 4 with no dependencies:

| File | What it holds |
|---|---|
| `PercGov/Twap.lean` | the reading of one market: an average over time, where a new price moves the reading by a fixed step at most |
| `PercGov/Decide.lean` | what passes: the pass average beats the fail average by more than a margin, and both were read long enough |
| `PercGov/Proposal.lean` | the life of a proposal: open, report prices, decide once after the end |
| `PercGov/Promises.lean` | 22 promises with proofs. This is the file a human reads |
| `PercGov/Example.lean` | a worked example that Lean runs |
| `PercGov/Machine.lean` | the same rules in 64-bit words that wrap, and the proof that they give the same results (`observe_rep`, `passes64_spec`, `finalize_rep`, `finalize_none`, `open_rep`), and for a whole life: open, any number of price reports, the decision (`reports_rep`, `life_rep`, `life_passed`, `life_untouched_fails`) |

The start of the Solana program, on Toly's toolkit `lean-svm` (folder `onchain`):

The toolkit revision this folder pins (`dea58dfc`, in `onchain/lakefile.toml`) is **not** the revision the
deployed engine pins (`d3694c16`, recorded in `src/lib/perc-deployment.ts`). The program here is not deployed,
so no live bytes depend on either; but a build of this folder is not a build of the engine's toolkit, and the
market record it reads is pinned to the deployed engine's 464-byte layout instead.

| File | What it holds |
|---|---|
| `onchain/PercChain/Layout.lean` | the records in bytes. `Proposal` is byte for byte the `GovProposal` of the test module (144 bytes), because Incentives accepts exactly that; the market readings are in a second record. `Market` is what this program reads of a market account of another program |
| `onchain/PercChain/Finalize.lean` | op 5, the decision, as one declared handler. It computes `PercGov.M64.decided` |
| `onchain/PercChain/OpenRealm.lean`, `OpenRealmAudit.lean`, `OpenRealmProofs.lean` | op 0, opening a realm: the rule and the market program, frozen from then on. Proved: who can, what changes, and that the rule is in the range of `Machine.lean` |
| `onchain/PercChain/Propose.lean` | op 3, opening a proposal: two unused accounts that sign become the proposal and its decision record, both markets start at one price |
| `onchain/PercChain/ProposeAudit.lean` | what is promised about op 3, the page to read: who can open a proposal (`WhoCan`), what exactly changes in the accounts (`Effect`), and that the new records stand for `Proposal.open` of the rules (`Stands`) |
| `onchain/PercChain/ProposeProofs.lean` | the proofs of those three, over the toolkit's model of a Solana transaction |
| `onchain/PercChain/Observe.lean` | op 4, reading the two markets: each must be an account of the realm's market program that names this proposal and its side; the handler computes `PercGov.M64.observe` |
| `onchain/PercChain/DecideAudit.lean` | what is promised about ops 4 and 5, the page to read: who can call them, what exactly changes, and that each is the step of the rules (`Observe.Keeps`, `Finalize.Decides`) |
| `onchain/PercChain/DecideProofs.lean` | the proofs of those six |
| `onchain/PercChain/HistoryAudit.lean` | what holds over any sequence of transactions of this and of other programs, the page to read: every successful call is one of the four; a realm's rule never changes; a written decision is final; a proposal keeps its two markets |
| `onchain/PercChain/HistoryProofs.lean` | the proofs of those four |
| `onchain/PercChain/Program.lean` | the table of handlers: ops 0, 3, 4 and 5 |
| `runner/tests/life.rs` | the compiled program in LiteSVM: a proposal that passes, one that fails without readings, one wild price, markets that are refused |
| `onchain/PercChain/Proofs.lean` | op 5: the handler stays inside its accounts (the toolkit's `Safe` and `Bounded`), and what it computes is the 64-bit rule `finalize` |
| `onchain/programs.json` | size and SHA-256 of the compiled program, as `lean-svm build --certify` produced it |

The 64-bit form caps prices, the length of a decision period and the step at 2^24, and the margin at 100%, so that
no sum or product can wrap. Both markets are read in the same slot.

## Check it

```bash
lake build --wfail
lake env lean scripts/AxiomAudit.lean   # only propext, Quot.sound, Classical.choice

cd onchain
lake build                               # fetches lean-svm at the pinned commit; about 20 minutes the first time
lake build lean-svm:lean-svm
lake env .lake/packages/lean-svm/.lake/build/bin/lean-svm build PercChain.Program PercChain.dispatch \
  -o build/perc_governance.so --certify
sha256sum build/perc_governance.so       # compare with programs.json

cd ../runner && cargo test               # runs build/perc_governance.so in LiteSVM
```

Reproduced 28 Dec 2026: that recipe produced `build/perc_governance.so` at 13,312 bytes with SHA-256
`3ca15c2a2155d8e30ce5e699079460bdc5edb376e9006f0afc22228110ab57d3` — the fingerprint `programs.json` records —
and `cargo test` ran those bytes in LiteSVM with all four stories passing. The compiled entry point is
`PercChain.dispatch`, whose table imports `OpenRealm`, `Propose`, `Observe` and `Finalize` only: the pinned
`PercolatorReader` is not reachable from it, so the bytes that run still read the stand-in `PGMK` market.

## Chosen market integration (27 Dec 2026)

The owner chose **Toly's Lean Percolator Core markets** for both conditional sides.
The pinned local source is `f13fe87c8ec181dae717e2c262d80cbbc3b2a324`.

`PercGov/PercolatorPrice.lean` now specifies strict admission and proves accepted price bounds,
market/program/DEX/oracle identity, freshness, and exact price preservation. Twelve executable Lean examples
cover success, expiry, future timestamps, zero/oversized marks, wrong keys/owners/oracles/DEX, inactive status,
wrong length, and the market's own shorter freshness limit.
`onchain/PercChain/PercolatorReader.lean` implements a typed view of the deployed engine's 464-byte `MKTP` Core record;
Lean checks its field offsets against the inspected upstream layout, and `src/test/perc-governance-layout.test.ts`
binds them to the vendored engine client. This is a **candidate reader**, not a handler
installed in the compiled dispatch. Keys in its numeric model must eventually be supplied by authenticated
account comparisons, never by the instruction caller. No new compiled artifact is claimed.

Important: Core's `markPrice` is an **oracle mark in E6**, not its last execution price. Creating two Core
markets alone does not give two manipulation-resistant conditional prices. Their oracle/matcher path and
outcome-dependent collateral/settlement still need implementation and proof. The reader rejects values above
the governance cap instead of saturating both sides; E6 marks above about 16.78 units cannot be admitted
without a separately proved common normalization. No normalization is silently selected here.

## Conditional markets and settlement (27 Dec 2026)

| File | What it holds |
|---|---|
| `PercGov/Conditional.lean` | the money of the two markets of a proposal: one vault, `x` in gives `x` on the pass side and `x` on the fail side, a trade moves claims on one side only, and after the decision the side that happened is paid one for one. Proved: the vault always holds every claim (`good_step`), nobody's payout is stuck (`redeem_works`), the vault is empty when all are paid (`paid_out_is_empty`), the other side is void (`other_side_is_void`), a whole set is money while the proposal is open (`whole_set_is_money`, `split_then_merge`), the decision is written once (`settle_once`) |
| `PercGov/ConditionalMark.lean` | the mark of a conditional market follows its own fills: only from a minimum size on, one step per fill. Proved: `one_fill_one_step`, `small_fill_ignored`, `dust_moves_nothing`, `mark_stays_positive`, and `moving_costs_volume`: a move of `d` needs `d * minSize / step` of volume |
| `PercGov/Connected.lean` | the join. A reading counts only when both markets of the pair are admitted by `PercolatorPrice.read` in the same slot, and then the proposal takes exactly the two marks (`reading_exact`, `one_bad_market_refuses`, `two_markets`, `reading_in_range`). The pair takes its outcome only from the decided proposal (`settle_follows_decision`, `open_settles_nothing`, `settled_once`); an unread proposal fails and pays the fail side (`unread_pays_fail_side`); after the decision every account can be paid (`decided_then_paid`) |
| `PercGov/ConnectedMachine.lean` | the joined reading in 64-bit words, proved to admit exactly what the rules admit (`admits_spec`) and to be the rules' step (`observeMarkets_rep`) |
| `onchain/PercChain/PercolatorReader.lean` | the `Pair` record (216 bytes) that names a proposal, its two Lean Percolator markets, their program, exchange, price key and age limit |
| `onchain/PercChain/ObserveCore.lean` | a **candidate** for op 4 that reads the pair record and the two 464-byte Core markets and checks them with `Mark64.admits`. It type-checks as a declared handler. It is **not** in the table of handlers and not in the compiled program |

What this does **not** give yet:

- The compiled program (`programs.json`, 13,312 bytes) is unchanged. It still reads the stand-in `PGMK` market format.
- The pair program does not exist on Solana: nothing creates a `Pair` record, holds a vault, moves tokens or posts a
  mark to Core. `Conditional.lean` is its rulebook, in natural numbers, without a 64-bit form.
- `ObserveCore` has no promises (`WhoCan`, `Effect`, `Keeps`) and no proofs, and was never compiled or run.
- A trade in `Conditional.lean` is a given transfer of claims. That Core's own bookkeeping of a market whose collateral
  is one side's claim makes exactly such transfers is not proved.
- `moving_costs_volume` bounds volume, not loss. Trading with oneself costs the fees only. No fee is modelled.
- Core moves a mark by `maxMoveBps` per update at most and refuses a second update in one slot; that the mark keeper
  of `ConditionalMark.lean` fits inside those limits is not shown.

## What is NOT here yet

- The market program. The two markets of a proposal are fixed when it is opened and proved never to change, and
  each must be an account of the realm's market program that names the proposal and its side. That the price in such
  an account is a real market price that cannot be set for free is up to that program, and nothing here proves it.
  In the LiteSVM run the markets are plain accounts of a stand-in program.
- One statement that at every time every proposal "stands for" a proposal of the rules. Proved are the parts: each
  op is the rules' step on the records, every successful call is one of the four ops, and over any history the rule,
  the proposal's content, a written decision and the two markets stay. Not proved: the invariant that pairs every
  decision record with its proposal and realm and carries `StandsFor` through any history (percolator-lean's `Good`).
- An example call of each op that succeeds (percolator-lean's `...NV` statements), so that `WhoCan` is shown not to
  be empty.
- Nobody is paid to send op 4. If nobody sends it, no time is read and the proposal fails. The toolkit's proved
  handler forms move lamports only when an account is closed, so a reward needs either a close-based design or new
  proofs about lamports.
- The program was run in LiteSVM only, never on a validator or a network.
- Op 3 lets anyone open any number of proposals for the rent of two accounts, as the test module does. No bond, no
  limit.
- The two markets themselves as a Solana program. Their rules and the join are proved (section above); the pair program is not written.
- The compiler's "read-bounds" check gave no certificate, as for most programs of percolator-lean.
- Nothing ties the compiled bytes to the Lean program beyond what `lean-svm --certify` checks (lean-svm#173).
- The design (margin, step, minimum time, failing on a tie, the caps) is ours. Toly has not reviewed it.
