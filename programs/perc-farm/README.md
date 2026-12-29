# PERC farm accounting in Lean 4

This package models one round funded in advance by a sponsor. A participant can withdraw
the entire stake at any time. Early exits leave the unearned reward in the reserve.
An unclaimed position never expires, so it can delay the sponsor's refund indefinitely.

## How the reward works

The budget and stakes are integer PERC base units. Enrollment closes at the start slot.
A participant can hold one position, exit before the start for principal alone and enroll
again before the cutoff. At the cutoff the total stake freezes. Later exits leave that
total unchanged.

```text
allocation = floor(budget × stake / frozenTotal)
elapsed    = clamp(exitSlot − startSlot, 0, duration)
reward     = floor(allocation × elapsed / duration)
```

A zero total or duration gives zero reward. Rounding happens twice. A budget of 101
split between stakes of 1 and 3 gives allocations of 25 and 75. If the first owner
leaves halfway through the round and the second leaves after the end, they earn
12 and 75. Each also gets the original stake back. Once both are out, the sponsor
can recover the remaining 14 units. Lean checks this example in `Round.lean`.

## Review the claims

| Question | Where to read the proof |
| --- | --- |
| Can any combination of exit slots exhaust more than the budget? | [Rewards.lean](PercFarm/Rewards.lean) proves `rewards_within_budget` for arbitrary lists of stakes paired with exit slots. |
| Can another person's exit raise my allocation? | [Round.lean](PercFarm/Round.lean) proves `frozen_total`. The denominator includes principal already returned since the start. |
| What leaves the ledger on exit? | [Round.lean](PercFarm/Round.lean) proves `exit_conserves`. Outstanding principal falls by the entire stake and the reserve falls by the earned reward. |
| Can a participant collect twice? | [History.lean](PercFarm/History.lean) proves `no_replay` after the start across any sequence of further successful calls. |
| Can someone withdraw after the end? | [History.lean](PercFarm/History.lean) proves `withdrawal_available` for every reachable positive position at any nondecreasing slot. |
| How much can the sponsor recover? | [Round.lean](PercFarm/Round.lean) proves `refund_rules`. Only the original sponsor can claim the unpaid budget, after the end and with no positions left. [History.lean](PercFarm/History.lean) proves closure is permanent. |

The model starts with an empty position list and assumes full prefunding, fixed terms,
authenticated account identifiers and a reliable slot. It uses natural numbers.
`products_fit_128` and `payment_fits_64` establish numerical bounds under their stated
input limits. The proofs cover the Lean definitions. They do not verify the TypeScript
or Rust implementation, compiled instructions, account validation, token transfers,
actual custody or transaction availability on Solana.

## Reproduce the checks

Run in this directory with the pinned Lean 4.36.0 toolchain. There are no external
Lean dependencies.

```sh
lake build --wfail
lake env lean -DwarningAsError=true scripts/AxiomAudit.lean
printf '101 1 4 10 8 14\n101 3 4 10 8 30\n' | lake env lean --run scripts/Vectors.lean
```

The audit prints the dependencies of each named theorem. Only the standard
`propext`, `Classical.choice` and `Quot.sound` appear. The vector runner expects
six space-separated decimal natural numbers per line in the order
`budget stake total start duration exitSlot`. The sample prints `12` then `75`.
