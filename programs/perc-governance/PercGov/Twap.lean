/-!
# The price reading of one decision market

A decision market trades "the value of the market if the proposal passes" (or "if it fails"). Governance does not
look at one price. It looks at the average price over the whole decision period, and a new price can move the
reading only by a fixed step. Numbers are natural numbers here; `Promises.lean` says when they fit in 64 and 128 bits.
-/
set_option autoImplicit false

namespace PercGov

/-- A new price counts only as far as `step` away from the last counted price. -/
def clamp (last obs step : Nat) : Nat :=
  if last + step < obs then last + step
  else if obs + step < last then last - step
  else obs

/-- The reading of one market: the last counted price, the sum of price times slots, the slots counted, and the slot
of the last observation. -/
structure Twap where
  last : Nat
  acc : Nat
  slots : Nat
  seen : Nat
deriving DecidableEq, Repr

/-- A reading that starts at `price` in slot `now`. -/
def Twap.start (price now : Nat) : Twap := { last := price, acc := 0, slots := 0, seen := now }

/-- An observation in slot `now`. The time since the last observation is counted at the OLD price, then the new price
is taken, clamped. An observation that is not later than the last one changes nothing. -/
def Twap.observe (t : Twap) (now obs step : Nat) : Twap :=
  if now ≤ t.seen then t
  else { last := clamp t.last obs step, acc := t.acc + t.last * (now - t.seen),
         slots := t.slots + (now - t.seen), seen := now }

end PercGov
