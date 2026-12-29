# Governance pricing: a pool for each side

Status, 29 Dec 2026: **on Solana mainnet.** The pool-priced program replaced the earlier one at
`EZdZk9MtAW4PtfYQPoBRZYsgvmBSTN6Bkrs2AhQH5j9n` (39,936 bytes, SHA-256 `2dbfe7cf…2a1a1`) and one USDC realm is open
(`scripts/perc-mainnet/governance-receipts.json`); no proposal has been opened on mainnet. PERC's deploy wallet still
holds the upgrade key. Nothing here has been independently reviewed. The rest of this document was written on
28 Dec 2026, before the upgrade, and describes the design and its private-chain runs.

## The problem

The deployed governance program decides a proposal from two prices, one for "if it passes" and one for "if it
fails". Each price moves on a fill whose price the two signers name. No payment is checked. One person with two
wallets can name any price for nothing and decide any vote.

Making the buyer pay inside the fill does not help: the same person is on both ends.

## The design

Each side of a proposal gets a pool. The pool holds two kinds of claims of its own side: claims on the governed coin
and claims on money. Both kinds come from vaults that work as the existing one does: put `x` in, get `x` on the pass
side and `x` on the fail side, and after the decision the side that happened is paid one for one.

1. **Nobody names a price.** The price is what the pool holds, money per coin. It moves only when somebody pays into
   the pool, and the pool never lets `coin * money` fall.
2. **A slot reads the price left before it.** The first thing that happens to a pool in a new slot is that it writes
   down the price it has. Governance reads that number. Trades inside the slot change the next slot's reading, not
   this one's.
3. **One step per observation, averaged over the period.** Unchanged from the existing rules (`Twap.lean`).
4. **Liquidity is locked while the proposal is open.** It can be added, not removed. Owners are paid after the
   decision, from the side that happened.
5. **A minimum depth.** A proposal's reading counts only if its pools were opened with at least a set depth. Because
   depth cannot fall while the proposal is open, checking it once is enough.

## What is proved

All in `programs/perc-governance/PercGov`, built with `lake build --wfail` on Lean 4.36.0, axioms limited to
`propext`, `Quot.sound` and `Classical.choice` (`scripts/AxiomAudit.lean`).

| Requirement | Theorem | What it says |
|---|---|---|
| Flash-loan resistance | `Pool.flash_moves_nothing` | any number of trades of any size inside one slot leave that slot's reading unchanged |
| | `Pool.reading_is_last_close` | a new slot reads the price the pool was left with before it |
| Liquidity locking | `Pool.locked_while_open`, `Pool.remove_refused_while_open` | while open, no accepted step lowers `coin * money` or the number of shares; removing is refused |
| | `Pool.depth_kept` | the depth a pool was opened with is still there after any accepted steps |
| | `PoolMarket.no_pay_while_open` | no pool pays an owner out of the vault before the decision |
| Time-weighted pricing | `Pool.one_observation_one_step`, and the existing `observe_bounded`, `passes_means` | one observation moves the counted price by one step; the decision compares averages |
| Cost of a price | `Pool.price_needs_money` | for a price `P` to be read, `money² ≥ P * depth / 10⁶` has to be in the pool |
| Settlement | `PoolMarket.buy_is_pool_math`, `sell_is_pool_math` | a trade creates nothing, takes nothing out of either vault, and changes the pool by exactly the pool arithmetic |
| | `PoolMarket.buy_leaves_other_side` | a trade on one side touches nothing on the other |
| | `PoolMarket.settle_good` | the decision moves no money and changes no claim |
| | `PoolMarket.pay_good` | an owner is paid only after the decision, only from the side that happened, at most the pool's claim, and exactly that leaves the vault |
| | `Pool.add_fair`, `remove_fair`, `last_out_takes_all` | adding and removing take nothing from the other owners; the last owner out takes what is left |
| | existing `Conditional.good_step`, `redeem_works`, `paid_out_is_empty` | the vault always holds every claim, every claim can be paid, and the vault is empty when all are |

`PercGov/PoolExample.lean` runs the attacks on numbers: a one-slot push that quadruples the pool's price reads as
nothing; the same push left across a slot is counted one step at a time; a removal during voting is refused.

## What a push costs

Output of `lake env lean --run scripts/PoolCost.lean`, for a pool holding 1,000,000,000 of each kind. "Money in the
pool" is what has to sit there for the price to be read. "Lost if traded back" is what the pusher is out when others
trade the pool back to where it was. One basis point (bp) is a hundredth of a percent of the pool's money.

| Push | Money in the pool | Lost if traded back |
|---|---|---|
| +1% | 49 bp of depth | under 1 bp |
| +5% | 246 bp | 5 bp |
| +10% | 488 bp | 22 bp |
| +25% | 1,180 bp | 124 bp |
| +50% | 2,247 bp | 412 bp |
| +100% | 4,142 bp | 1,213 bp |
| +300% | 10,000 bp | 5,000 bp |

Read this plainly: small pushes are cheap. Moving a pool by 5% needs about 2.5% of its money to sit there and loses
about 0.05% of it if traded back. So the margin by which "pass" must beat "fail" has to be larger than what is cheap
to push, and the pools have to be deep in absolute terms. Neither number is chosen here.

## What is not guaranteed

**Whoever trades against a push is not guaranteed a profit.** It depends on settlement:

- Trades on the side that does not happen are void (`Conditional.other_side_is_void`). Everybody there gets back what
  they put in. That includes the pusher. A push on a side that then turns out void costs the pusher nothing at
  settlement, only the use of the money meanwhile; and whoever traded against it earns nothing either.
- Trades on the side that happens stand. Somebody who sold coin to a pusher at a pushed-up price keeps the money and
  profits only if the coin is really worth less than that afterwards.

So a push is not a payment to the defenders. Rational capital has a reason to come, but nothing forces it to be
there.

## The defence: a pass has to be earned on the pass side

The cheapest attack used the first point: push the FAIL price down, let pass beat fail, and get everything back
because the fail side is void. `PercGov/Earned.lean` closes that one. A proposal now passes only if

1. the pass average beats the fail average by the margin (as before), **and**
2. the pass average stands above the price both pools were opened at, by the same margin.

The second test reads the pass side only. That is the side that is paid when the proposal passes, so whatever was
bought there to lift the price was really bought and stays bought, and whoever sold into it keeps the money.

| Theorem | What it says |
|---|---|
| `fail_side_alone_passes_nothing` | if the pass side was never read above the opening price, the proposal fails, whatever the fail side shows |
| `unpushed_pass_side_fails` | the same from the first reading on, for every history of the fail pool |
| `earned_only_narrows` | the rule only turns "passed" into "failed", never the other way |
| `earned_means` | a pass means the pass average was strictly above the opening price |
| `earned64_spec`, `decideEarned_passed` | the 64-bit test the program computes is this rule, and nothing passes without both tests |

## Held to the close, and a thin pool needs more

Two more tests, for the push that nobody trades against (`PercGov/Earned.lean`, second half).

3. **Held to the close.** Nobody trades from the end of the period on, and the pass pool's own price at that moment
   (from what it holds, not the stepped reading) has to stand above the opening price by the margin. A pusher who
   sells back before the end leaves a close at or under the opening price, and the proposal fails
   (`sold_back_fails`). A pusher who holds cannot sell later: the pool is closed, the pass side is paid, and he owns
   the coin at the price he pushed it to.
4. **Depth.** A realm names one depth record: the least money a pool may be opened with, the money under which a
   pool counts as thin, and the extra margin of a thin pool. The margin is fixed in the book at opening
   (`marginFor`); a larger margin only fails more (`margin_only_narrows`). The numbers are the realm's; the stories
   run with a minimum of a tenth of the standard pool and 20% extra for a thin one. Those two are test values, not a
   recommendation.

| Theorem | What it says |
|---|---|
| `sold_back_fails` | a close at or under the opening price fails the proposal, whatever was read before |
| `held_only_narrows` | the close test only turns "passed" into "failed" |
| `margin_only_narrows` | what passes with a larger margin passes with a smaller one |
| `held64_spec`, `marginFor64_spec`, `decideHeld_passed` | the 64-bit tests of op 29 are these rules, and nothing passes without all three |

What it costs, and what is still open:

- **A falling market needs the reference.** Without one, a proposal that is better than its alternative but ends
  under its opening price fails, and so does an untraded one. See the next section.
- **A pusher who keeps the coin still decides, at a price.** Somebody who buys the pass side up, holds it to the
  close and is content to own the coin at that price passes the proposal if nobody sells into him. No rule about
  prices makes somebody oppose him. What he cannot do any more is pass it for nothing: see "A pass has a price".
- **Two wallets at the last slot.** The close is one moment. A second wallet that sells coin into the pass pool in
  the last slot before the end fails the proposal; that is a defence for an opponent, and it is also a cheap way to
  block a proposal. The price it pays is a real sale at the pushed price.

## A pass has a price

The case that was left: the buyer who holds to the close, and above all the pools' owner pushing his own pool, where
everything he pays for the coin goes back to himself. The fifth test does not depend on anybody opposing him.

5. **Paid for.** Every buy pays the realm's fee, rounded up (`PercGov.fee`). The fee is taken out of the trade for
   good: it is not in the pool, not the pool owner's, not the realm's. It becomes a claim nobody holds and stays in
   the money vault. A proposal passes only if the fees taken on its pass side reach the realm's minimum
   (`Depth.minBurn`, `PercGov.paid`). On the side that does not happen every trade is void, and its fees come back
   with it.

| Theorem | What it says |
|---|---|
| `unpaid_fails` | with less taken on the pass side than the minimum, the proposal fails, whatever the prices say |
| `paid_only_narrows` | the test only turns "passed" into "failed", and a pass means the minimum was taken |
| `fee_covers`, `fee_le` | a fee is at least its share of the buy and never more than the buy |
| `fee_zero`, `paid_free` | with no fee and no minimum it is the rule without them |
| `PoolMarket.buyFee_burns` | a buy with a fee takes nothing out of either vault, changes the pool as a buy of the rest, and adds exactly the fee to an account that no step pays |
| `paid64_spec`, `decidePaid_passed` | the 64-bit test of op 29 is this rule, and nothing passes without all four tests |

So the cheapest pass that nobody opposes costs `minBurn`, to whoever sends it and through however many wallets:
selling back gives no fee back, and trading with oneself pays it on every buy. Read it plainly:

- **It is a price, not a wall.** Somebody willing to pay `minBurn` and to own the coin at the price he pushed it to
  still decides. The realm chooses the number; it should be large against what a proposal can move. None is chosen
  here: the stories use 1% and 1.5 to 2 units of money, which are test values.
- **Honest proposals pay it too.** A proposal that few people trade fails for lack of fees, however good its prices.
- **"For good" depends on the program.** The fees sit in the vault with no instruction that pays them. If the
  program is deployed upgradeable, whoever holds the upgrade key could add one.

## A falling market: the opening price follows a reference down

The owner's choice (28 Dec 2026): a realm may name one Lean Percolator market as its reference, in its depth record.
At every counted reading the program writes down the **rebased opening price**: the opening price times (reference
mark now / reference mark at opening), rounded up, and never more than the opening price (`PercGov.rebase`). The
proposal has to stand above the average of those and close above the last one.

| Theorem | What it says |
|---|---|
| `rebase_le`, `rebase_flat` | the rebased price is never above the opening price, and a reference that did not fall changes nothing |
| `earnedBy_flat` | with no reference it is exactly the rule without one |
| `under_bench_fails` | a pass side that never stood above the rebased opening price on average fails, whatever the fail side shows |
| `rebased_floor` | the reference helps by no more than it fell |
| `rebased_only_widens` | a reference never makes passing harder |
| `earnedBy64_spec`, `decideRebased_passed` | the 64-bit test of op 29 is this rule, and nothing passes without all three tests |

What it adds to trust, plainly: **whoever can move the reference market's mark down can make every proposal of that
realm easier to pass**, without limit if the mark goes to nothing. The mark is an oracle mark posted by that
market's price key; it is not a traded price. The realm's founder picks the market once; a proposal cannot bring its
own. A reference that is stale, inactive or not that account gives no relief (the opening price stands) and never
stops a reading; a new proposal cannot be opened while it is stale. The first reading at or after the end takes the
close of the reference, so whoever sends it picks a moment after the end.

**Borrowed money is resisted per slot only.** A loan that is repaid in the same slot moves nothing. Money kept in
for many slots is read, one step per observation.

**Depth has to be supplied.** The rules keep depth from leaving; they do not create it.

## The program and its private-chain run

`programs/perc-governance/onchain/PercChain/Pools.lean` is the program, compiled as a third entry point
(`PercChain.Pools.dispatch`, 39,936 bytes, recorded in `onchain/programs.json`). The compiler certified lowering,
optimisation and refinement; it did **not** certify read bounds for the whole program (see "Read bounds" below). A proposal's coin and money sit in two classic SPL
token accounts that only the program's own address for that proposal can move.

`programs/perc-governance/runner/tests/pools.rs` runs the compiled bytes in LiteSVM with the real SPL Token program.
Twenty-two stories pass:

| Story | Result |
|---|---|
| The old fill with a named price | refused: the instruction does not exist |
| Two wallets of one person, one buys and the other sells it back | the pool holds what it held; the next reading is where it started; the pair is out by rounding |
| Five times the pool's money in and out inside one transaction, with a reading taken in the middle | the reading does not move; the money comes back short by rounding |
| A push left standing across a slot | read, one step per reading |
| Liquidity before the decision | cannot be taken out; after it, only by its owner |
| A proposal that passes | every claim paid, both vaults end empty |
| Vaults somebody else can move, a vault that is not empty, Token-2022 | refused |
| The whole fail-side coin sold into the fail pool, nobody on the other side | pass beats fail on the averages, and the proposal FAILS: the pass side never stood above the opening price. The fail side happened, so the sale stays sold |
| The old decision that compares the two averages only (op 5) | refused: it is not in this program |
| A proposal nobody traded | fails |
| A buyer lifts the pass price, holds it almost to the end and sells back five slots before | both averages say pass, the close is back at the opening price, the proposal FAILS |
| A trade in the slot the period ends | refused |
| A decision before the pools were read at or after the end | refused; accepted after that reading |
| Pools one unit under the realm's minimum, or with a depth record the realm does not name | refused |
| A falling market: pass sold 2% down, fail 10% down, the coin about 18% down on the reference | with no reference, and with a reference that rose, the proposal fails; with the reference that fell it passes, the opening price rebased to about 0.82 |
| Another market as the reference, at a reading; a stale reference at a reading and at opening | refused; no relief and the reading goes through; refused |
| The same push (a tenth of the pool's money, held to the close) on a deep and on a thin pool | the deep pool passes on 1%; the thin one needs 21% and fails |

| A buyer lifts the pass price and holds it to the close, nobody trades against him; his one buy paid half the realm's minimum in fees | every test on prices says pass, and the proposal FAILS |
| The pools' owner pushes his own pool: buys, sells back, buys again to reach the minimum, holds to the close | passes; he has every coin back and all his money except the fees, which are left in the vault; a second payout to him or to his stake pays nothing |
| A fee paid on the pass side of a proposal that fails | comes back: the buyer has all his money and the vaults end empty |
| A minimum with no fee, a fee over a tenth | refused |
| A trade after the end, or a reading, with a clock account of somebody's own making | refused |

## Read bounds

The toolkit's read-bounds check gives the whole program no certificate, and at this toolkit commit it cannot:

- Five handlers each get a certificate on their own, after being rewritten so the checker can follow them
  (`PercChain/Walk.lean`: they count their accounts first, step through them in their own code, repeat every
  account-size check, and read the slot from the Clock sysvar account instead of asking for it): op 21 (stake),
  24 (trade), 25 (reading), 26 (settle), 30 (depth record).
- Five handlers call the token program (ops 20, 22, 23, 27, 28). The checker refuses every write into a buffer
  from `stackAlloc`, which is how the toolkit's own helpers build a call. No rewrite inside PERC changes that.
- Ops 0 and 29 are in the toolkit's checked handler form, which this checker also refuses. They have `Safe` and
  `Bounded` proved instead (`OpenRealmProofs.lean`, `PoolsDecideProofs.lean`): theorems that they stay inside the
  accounts they name.
- Op 13 is the other program's handler, unchanged.

For scale: the engine author's own vault program, compiled by PERC with the toolkit commit its revision pins
(`5dc01fcb`, 28 Dec 2026), also reports "read-bounds: NOT CERTIFIED" while its other three stages pass.

A certificate for one handler on its own is the toolkit's statement about that handler compiled alone, with its own
premises. It is not a statement about the dispatcher that runs.

**What is proved about accounts.** Op 29, the decision, is written in the toolkit's checked handler form and has
theorems about the instruction as the program runs it (`PoolsDecideAudit.lean`, `PoolsDecideProofs.lean`, 43
theorems, the toolkit's hygiene and axiom audit passes): who can send it (`PoolDecide.WhoCan`), that it writes
`passed` and the final readings and touches nothing else and calls no program (`PoolDecide.Effect`), that it stays
inside the accounts it names (`safe`, `bounded`), and that "passed" is written only when all three tests hold
(`PoolDecide.Earned`). It takes the book as it stands: that the book's close, rebased opening price and margin are what the
other handlers are meant to write is NOT proved. The other eleven handlers of this program (opening, trading,
reading the pools, paying out, the depth record) have no proofs about accounts; their stories are runs.

**Read bounds.** The compiler's read-bounds check still gives no certificate, for the whole program and for op 29
alone, also with the clock read taken out (tried 28 Dec 2026). Op 5, which has the same checked form, gets none
either. It is a limit of that checker on handlers that walk several accounts, pinned in
`scripts/ReadBoundsRegression.lean`; "not certified" means not proven by that check, not out of bounds.

## Not built

- Shares for several liquidity owners: in the rules, not in the program.
- A page to propose, trade and settle.
- Fees to pool owners. None are taken in this model, so `coin * money` grows by rounding only.
- The numbers: pass margin, minimum depth, step, period. They are the economic security of the whole thing and
  belong to the review.
