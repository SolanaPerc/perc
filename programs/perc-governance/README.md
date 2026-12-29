# PERC governance: decision markets for Percolator, in Lean

**Research software. Not audited. Not reviewed by anyone outside PERC.**

Deployed on Solana mainnet at `EZdZk9MtAW4PtfYQPoBRZYsgvmBSTN6Bkrs2AhQH5j9n` and upgraded on 29 Dec 2026 to the pool-priced version (`perc_governance_pools.so`, 39,936 bytes, SHA-256 `2dbfe7cf…2a1a1`, read back equal to the recorded fingerprint), at the owner's decision and with the gaps described in this file unchanged. PERC opened its first realm on it on 29 Dec 2026 (`9FzNMBnpfJ5whdxnj4LxNqRJRtvzKMrZKk5u39DwATtJ`, USDC, receipt in `scripts/perc-mainnet/governance-receipts.json`); no proposal has been opened on mainnet. PERC's deploy wallet can still replace the program.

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
deployed engine pins (`d3694c16`, recorded in `src/lib/perc-deployment.ts`). The older program here is not deployed; the Core program is (see the top of this file), and its bytes come from
this folder's pin. A build of this folder is not a build of the engine's toolkit, and the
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
| `onchain/PercChain/Program.lean` | the older program, `PercChain.dispatch`: ops 0, 3, 4 and 5, on 48-byte stand-in market accounts. Kept for its own tests |
| `onchain/PercChain/Core.lean` | the handlers that read real Lean Percolator markets and run the pair: open a proposal with its pair (3), read the two markets (4), an account (7), money in (8), money out (9), a fill (10), settle (11), payout (12), veto (13). Written directly against the accounts; **no promises and no proofs about accounts** |
| `onchain/PercChain/CoreProgram.lean` | the second program, `PercChain.Core.dispatch`: those nine handlers with ops 0 and 5 of the older program |
| `runner/tests/life.rs` | the older program in LiteSVM: a proposal that passes, one that fails without readings, one wild price, markets that are refused |
| `runner/tests/core.rs` | the second program in LiteSVM beside the engine's own Core: a reading of two engine markets, what is refused, a pair from money in to payout when the proposal passes and when it fails, the two sides priced apart |
| `runner/tests/incentives.rs` | the second program in front of the engine's own Incentives: a passed decision is applied, an open or failed one is refused, a veto cancels the pending change |
| `runner/fixtures/engine/` | percolator-lean's Core and Incentives at `a0f07682`, unchanged, with their fingerprints. Not PERC's code |
| `scripts/build-onchain.sh`, `scripts/build-engine-fixtures.sh` | rebuild PERC's two programs, and the two engine programs, from source |
| `onchain/PercChain/Proofs.lean` | op 5: the handler stays inside its accounts (the toolkit's `Safe` and `Bounded`), and what it computes is the 64-bit rule `finalize` |
| `onchain/programs.json` | size and SHA-256 of each compiled program, as `lean-svm build --certify` produced it |

The 64-bit form caps prices, the length of a decision period and the step at 2^24, and the margin at 100%, so that
no sum or product can wrap. Both markets are read in the same slot.

## Check it

```bash
lake build --wfail
lake env lean scripts/AxiomAudit.lean   # only propext, Quot.sound, Classical.choice

scripts/build-onchain.sh /tmp/perc-gov   # about 20 minutes the first time: fetches lean-svm at the pinned commit,
                                         # builds the rules, the program and the compiler, compiles every entry of
                                         # onchain/programs.json with --certify, and compares size and SHA-256
cd runner
PERC_SO=/tmp/perc-gov/out/perc_governance.so PERC_CORE_SO=/tmp/perc-gov/out/perc_governance_core.so PERC_POOLS_SO=/tmp/perc-gov/out/perc_governance_pools.so cargo test --locked

scripts/build-engine-fixtures.sh /tmp/perc-eng   # optional, about 15 minutes: rebuilds the two engine programs
```

| Compiled file | Bytes | SHA-256 | First built |
|---|---:|---|---|
| `perc_governance.so` (`PercChain.dispatch`, the older program) | 13,312 | `3ca15c2a2155d8e30ce5e699079460bdc5edb376e9006f0afc22228110ab57d3` | 27 Dec 2026 |
| `perc_governance_core.so` (`PercChain.Core.dispatch`) | 20,472 | `1886a46d6e7825e5ba1593045f69a2c614c8c903f3211066dd35c74397c4191c` | 28 Dec 2026 |

Reproduced 28 Dec 2026 from a clean copy of the exported source: the script produced both files with these
fingerprints, and `cargo test` ran them in LiteSVM with all 11 stories passing (4 of the older program, 5 beside
the engine's Core, 2 in front of the engine's Incentives). For both files the compiler certified translation,
lowering, optimisation and refinement, and gave **no certificate** for read-bounds.

LiteSVM is a virtual machine on one computer. Neither program was ever run on a validator or a network.

## Chosen market integration (27 Dec 2026)

The owner chose **Toly's Lean Percolator Core markets** for both conditional sides.
The pinned local source is `f13fe87c8ec181dae717e2c262d80cbbc3b2a324`.

`PercGov/PercolatorPrice.lean` now specifies strict admission and proves accepted price bounds,
market/program/DEX/oracle identity, freshness, and exact price preservation. Twelve executable Lean examples
cover success, expiry, future timestamps, zero/oversized marks, wrong keys/owners/oracles/DEX, inactive status,
wrong length, and the market's own shorter freshness limit.
`onchain/PercChain/PercolatorReader.lean` implements a typed view of the deployed engine's 464-byte `MKTP` Core record;
Lean checks its field offsets against the inspected upstream layout, and `src/test/perc-governance-layout.test.ts`
binds them to the vendored engine client. Since 28 Dec 2026 the second compiled program reads this record
(`Core.lean`, op 4). The keys are compared as whole keys against the proposal's pair record, which the program
itself wrote; none comes from the instruction's caller.

Important: Core's `markPrice` is an **oracle mark in E6**, not its last execution price. Creating two Core
markets alone does not give two conditional prices at all, manipulation-resistant or not. The program therefore
counts a Core mark only when it equals the pair's own mark for that side, and only fills on that side move that
mark (`docs/perc-governance-integration.md`, section 4). A fill's price is named by its two signers and checked
against nothing, so these marks are **not** manipulation-resistant. The reader rejects values above
the governance cap instead of saturating both sides; E6 marks above about 16.78 units cannot be admitted
without a separately proved common normalization. No normalization is silently selected here.

## Conditional markets and settlement (27 Dec 2026)

| File | What it holds |
|---|---|
| `PercGov/Conditional.lean` | the money of the two markets of a proposal: one vault, `x` in gives `x` on the pass side and `x` on the fail side, a trade moves claims on one side only, and after the decision the side that happened is paid one for one. Proved: the vault always holds every claim (`good_step`), nobody's payout is stuck (`redeem_works`), the vault is empty when all are paid (`paid_out_is_empty`), the other side is void (`other_side_is_void`), a whole set is money while the proposal is open (`whole_set_is_money`, `split_then_merge`), the decision is written once (`settle_once`) |
| `PercGov/ConditionalMark.lean` | the mark of a conditional market follows its own fills: only from a minimum size on, one step per fill. Proved: `one_fill_one_step`, `small_fill_ignored`, `dust_moves_nothing`, `mark_stays_positive`, and `moving_costs_volume`: a move of `d` needs `d * minSize / step` of volume |
| `PercGov/Connected.lean` | the join. A reading counts only when both markets of the pair are admitted by `PercolatorPrice.read` in the same slot, and then the proposal takes exactly the two marks (`reading_exact`, `one_bad_market_refuses`, `two_markets`, `reading_in_range`). The pair takes its outcome only from the decided proposal (`settle_follows_decision`, `open_settles_nothing`, `settled_once`); an unread proposal fails and pays the fail side (`unread_pays_fail_side`); after the decision every account can be paid (`decided_then_paid`) |
| `PercGov/ConnectedMachine.lean` | the joined reading in 64-bit words, proved to admit exactly what the rules admit (`admits_spec`) and to be the rules' step (`observeMarkets_rep`) |
| `PercGov/ConditionalMachine.lean` | the pair's arithmetic in 64-bit words, each proved to be the rules' arithmetic without wrapping: the mark after a fill (`mark64_spec`, `mark64_le_cap`, `mark64_pos`), money in and out (`split64_spec`, `merge64_spec`), a settled trade (`move64_spec`), the outcome and the payout (`outcome64_spec`, `payout64_spec`) |
| `onchain/PercChain/PercolatorReader.lean` | the `Pair` record (256 bytes) that names a proposal, its two Lean Percolator markets, their program, exchange, price key and age limit, counts the vault and keeps one mark per side; and the `Position` record (88 bytes), one owner's two claims |
| `onchain/PercChain/Core.lean` | the pair on Solana: the handlers of the second program (table above) |

What this does **not** give yet:

- Proofs about accounts for the nine handlers of `Core.lean`. Only the arithmetic they call is proved. That the
  records of a pair, taken together, are a `Conditional.Pair` is not proved, so `good_step` is a theorem about the
  model, not about the program.
- A price that is found. A fill is a transfer of one side's claims between two accounts that both sign, with the
  price they name. Nothing checks that price, and no fee is taken.
- `moving_costs_volume` bounds volume, not loss. Trading with oneself costs nothing here.
- Trading on Core. The fills are transfers inside the pair; Core's matching, margin and liquidation are not
  connected. That Core's bookkeeping of a market whose collateral is one side's claim would make exactly such
  transfers is not proved and not built.
- The program does not post its mark to Core. A key does, within Core's limits (`maxMoveBps` per update, one update
  per slot). If the key posts another number, or nothing, there is no reading.
- The vault is lamports of the pair account. Core's collateral is a token.

## A pool for each side (written 28 Dec 2026; on mainnet since 29 Dec 2026)

The fills above let two signers name a price for nothing. The replacement is written and proved as rules, and a third
compiled program, `PercChain.Pools.dispatch`, runs it in LiteSVM. On 29 Dec 2026 these bytes replaced the Core program at the mainnet address at the top of this file.

| File | What it holds |
|---|---|
| `PercGov/Pool.lean` | one pool per side holding that side's claims on the governed coin and on money; the price is `quote / base` of what it holds. Proved: a trade never empties the pool and never lowers `base * quote` (`out_lt`, `k_buy`, `k_sell`); whatever happens inside a slot leaves that slot's reading unchanged, so money that comes and goes in one slot moves nothing (`step_keeps_reading`, `flash_moves_nothing`), and a new slot reads the price left standing before it (`reading_is_last_close`); while the proposal is open nothing accepted lowers depth or shares and removing is refused (`locked_while_open`, `remove_refused_while_open`, `depth_kept`); shares are charged rounded up and paid rounded down (`add_fair`, `remove_fair`, `last_out_takes_all`); a price that is read needs `quote² ≥ P * k / 10⁶` in the pool (`price_needs_money`); one observation moves the counted price by one step (`one_observation_one_step`) |
| `PercGov/PoolMarket.lean` | the pools as accounts 0 and 1 of two `Conditional.Pair` vaults (coin and money). Proved: a trade keeps both vaults good, takes nothing out of them and changes the pool exactly by `Pool.lean`'s arithmetic (`buy_is_pool_math`, `sell_is_pool_math`); the other side is untouched (`buy_leaves_other_side`); the decision moves no money (`settle_good`); a pool's owner is paid only after the decision, only from the side that happened, never more than the pool's claim, and exactly that amount leaves the vault (`pay_good`, `no_pay_while_open`) |
| `PercGov/PoolExample.lean` | the attacks on numbers, checked by the kernel: a one-slot push that quadruples the price and reads as nothing, a push left across a slot counted one step at a time, a refused removal |
| `onchain/PercChain/Pools.lean`, `PoolsProgram.lean` | the program: a `Book` record (416 bytes) with two classic SPL token vaults that only the program's address for that book can move, the two pools, the price each had before the current slot and the price they were opened at; a `Stake` record (104 bytes) with one owner's four claims. Thirteen handlers (list in `PoolsProgram.lean`); nobody trades from the end of the period; a `Depth` record (144 bytes) per realm sets the least money in a pool, the extra margin of a thin one, the fee of a buy, the fees a pass has to have cost, and optionally one Lean Percolator market as reference price. Compiled with `--certify`: 39,936 bytes, lowering, optimisation and refinement certified; read-bounds NOT certified for the whole program, certified for ops 21, 24, 25, 26 and 30 each on their own (`Walk.lean`, `scripts/ReadBounds.lean`) |
| `PercGov/Earned.lean` | the defence against a one-sided push: a proposal passes only if it beats the fail side AND its pass average stands above the pools' opening price by the margin. Proved: a pass side never read above the opening price fails whatever the fail side shows (`fail_side_alone_passes_nothing`, `unpushed_pass_side_fails`); the rule only narrows (`earned_only_narrows`); the 64-bit test of op 29 is the rule (`earned64_spec`, `decideEarned_passed`). Second half: the pass pool's close must stand above the opening price too, so a push sold back before the end fails (`sold_back_fails`), and a thin pool is decided with a larger margin, which only fails more (`margin_only_narrows`, `held64_spec`, `marginFor64_spec`, `decideHeld_passed`). Third part: with a reference market the opening price follows its mark down, never up (`rebase_le`, `rebase_flat`), helps by no more than it fell (`rebased_floor`), and is the old rule without one (`earnedBy_flat`, `earnedBy64_spec`, `decideRebased_passed`). Fourth part: every buy pays a fee that nobody gets, and a proposal passes only if the fees taken on its pass side reach the realm's minimum, so an unopposed pass has a price (`unpaid_fails`, `paid_only_narrows`, `fee_covers`, `fee_le`, `paid64_spec`, `decidePaid_passed`; in the vaults: `PoolMarket.buyFee_burns`) |
| `onchain/PercChain/PoolsDecide.lean`, `PoolsDecideAudit.lean`, `PoolsDecideProofs.lean` | op 29 in the checked handler form, and what is proved about it as an instruction: who can send it, that it writes `passed` and the final readings and nothing else, that it stays inside its accounts, and that "passed" needs all four tests (43 theorems). It takes the book as it stands |
| `runner/tests/pools.rs` | twenty-two stories on the compiled bytes with the real SPL Token program: the old named-price fill is refused as an unknown instruction; two wallets of one person leave the reading where it was; five times the pool's money pushed in and taken out inside one transaction moves no reading and comes back short by rounding; a push left across a slot is counted one step per reading; liquidity cannot leave before the decision and only its owner takes it after; a passing proposal pays every claim and empties both vaults; vaults the program does not control are refused; selling the whole fail side down with nobody opposing passes nothing; the old two-averages decision (op 5) is refused; an untraded proposal fails; a push sold back before the close fails; a trade in the end slot is refused; no decision before the close is written down; pools under the minimum are refused; a thin pool needs the larger margin; in a falling market the better proposal passes only with a reference that fell, read from percolator-lean's own Core; only the realm's reference market is read; an unopposed buyer who held to the close but paid too little in fees fails; the pools' owner pushing his own pool passes only by paying the fees, which nobody gets back; a fee on the side that does not happen comes back; a minimum without a fee is refused; only the real Clock account tells the slot |
| `scripts/PoolCost.lean` | what a push costs on the pool's own arithmetic; the table in `docs/perc-governance-pools.md` is its output |

What these rules do **not** give, stated in full in `docs/perc-governance-pools.md`:

- Proofs about accounts for op 29 (the decision) only. The other eleven handlers have none, and it is not proved
  that the book holds what they are meant to write into it. The theorems about pools are about Lean functions on
  natural numbers; the program divides with the toolkit's 128-bit `mulDiv64`. The stories in
  `runner/tests/pools.rs` are runs, not proofs. Read-bounds: no certificate, also for op 29 alone.
- The program is smaller than the rules: liquidity comes in once, from whoever opens the proposal, with no shares.
- No proof that pushing a price loses money. A push on the fail side alone passes nothing, and a push sold back
  before the close passes nothing; a pusher who holds the pass side to the close and keeps the coin still decides if
  nobody sells into him. Without a reference market a proposal under its opening price fails even when it
  is the better of the two. With one, whoever can move that market's oracle mark down makes every proposal of the
  realm easier to pass.
- Resistance to borrowed money is per slot. Money that stays for longer than a slot is read.
- Depth has to come from somebody. A shallow pool is cheap to move; the rules only keep the depth that was put in.
- No independent review has been made. It runs on mainnet with every gap in this list unchanged.

## What is NOT here yet

- One statement that at every time every proposal "stands for" a proposal of the rules. Proved for the older
  program are the parts: each op is the rules' step on the records, every successful call is one of the four ops,
  and over any history the rule, the proposal's content, a written decision and the two markets stay. None of this
  is proved for the second program.
- An example call of each op that succeeds (percolator-lean's `...NV` statements), so that `WhoCan` is shown not to
  be empty.
- Nobody is paid to send op 4. If nobody sends it, no time is read and the proposal fails.
- Both programs were run in LiteSVM only, never on a validator or a network.
- Op 3 lets anyone open any number of proposals for the rent of the accounts, with the least fill size and the age
  limit they choose. No bond, no limit.
- A veto (op 13) is an ordinary proposal decided by its own two markets. Nothing weighs it against the decision it
  takes back. The engine's own veto needs a larger coin majority than the original had.
- The compiler's "read-bounds" check gave no certificate for either program. Why, for the program that reads
  real markets (each cause is a pair of tiny programs in `scripts/ReadBoundsRegression.lean`, 11 verdicts, run by
  `scripts/read-bounds.sh`): its handlers reach the instruction data by a walk the checker does not follow (from the
  first account, or a loop around a shared `nextCursor`); their account-size checks sit inside shared subroutines;
  and ops 0, 3, 4 and 5 read the clock, which the toolkit refuses outright (lean-svm#265). The first two can be
  changed in this program; the clock cannot at the pinned toolkit commit, so the whole program cannot be certified
  there. A refusal means "not proven", not "out of bounds". In the pools program the first two are changed and the
  slot is read from the Clock sysvar account, and five of its handlers (ops 21, 24, 25, 26, 30) each get a
  certificate on their own. Its five handlers that call the token program cannot: the checker refuses every write
  into a `stackAlloc` buffer, which is how the toolkit's own helpers build a call. Its ops 0 and 29 are in the
  checked form, which the checker refuses, with `Safe` and `Bounded` proved instead. So that program as a whole has
  no certificate either.
- Nothing ties the compiled bytes to the Lean program beyond what `lean-svm --certify` checks (lean-svm#173).
- The design (margin, step, minimum time, failing on a tie, the caps, the pair, the veto) is ours. Toly has not
  reviewed it. Nobody outside PERC has.
