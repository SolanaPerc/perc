# Governance pricing: a pool for each side

Status, 28 Dec 2026: **rules, proofs and a compiled program run on a private chain. Not deployed.** Nothing on
Solana was deployed or upgraded, governance on PERC stays closed, and the upgrade key of the governance program stays
where it is. Nothing here has been independently reviewed. A mainnet upgrade needs the owner's word.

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

What it costs, and what it leaves open:

- **It fails closed.** If the coin falls for everybody during the period, a proposal that is better than its
  alternative but still under the opening price fails. An untraded proposal fails.
- **A push on the pass side that nobody trades against still decides the vote.** The pusher buys coin on the pass
  side, holds the price up for the period, and can sell back after the last reading; trading is not closed at the end
  of the period. What changed is where the push has to happen: on the side where selling into it is a real sale at
  the pushed price. Nothing forces a seller to be there.
- No minimum depth and no extra margin for a thin side. The numbers are not chosen.

**Borrowed money is resisted per slot only.** A loan that is repaid in the same slot moves nothing. Money kept in
for many slots is read, one step per observation.

**Depth has to be supplied.** The rules keep depth from leaving; they do not create it.

## The program and its private-chain run

`programs/perc-governance/onchain/PercChain/Pools.lean` is the program, compiled as a third entry point
(`PercChain.Pools.dispatch`, 32,248 bytes, recorded in `onchain/programs.json`). The compiler certified lowering,
optimisation and refinement; it did **not** certify read bounds. A proposal's coin and money sit in two classic SPL
token accounts that only the program's own address for that proposal can move.

`programs/perc-governance/runner/tests/pools.rs` runs the compiled bytes in LiteSVM with the real SPL Token program.
Ten stories pass:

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

Before this rule the first of these three passed the proposal and gave the pusher every coin back.

The handlers have no proofs about accounts, and it is not proved that the program computes the rules; the stories
are runs.

## Not built

- Shares for several liquidity owners and a minimum depth: in the rules, not in the program.
- A defence for an unopposed push on the pass side: closing trading at the end of the period, a minimum depth, a
  higher margin for a thin side.
- A page to propose, trade and settle.
- Fees to pool owners. None are taken in this model, so `coin * money` grows by rounding only.
- The numbers: pass margin, minimum depth, step, period. They are the economic security of the whole thing and
  belong to the review.
