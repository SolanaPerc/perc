import PercGov.Twap

/-!
# The decision

A proposal passes when the average price of the pass market is higher than the average price of the fail market by
more than a margin, and both markets were read for long enough. Averages are compared by cross-multiplication, so
nothing is divided and nothing is rounded.
-/
set_option autoImplicit false

namespace PercGov

/-- The rule of a realm. `marginBps` is in hundredths of a percent. -/
structure Rule where
  marginBps : Nat
  minSlots : Nat
  step : Nat
deriving DecidableEq, Repr

/-- average(pass) * 10000 > average(fail) * (10000 + margin), without division. -/
def beats (r : Rule) (pass fail : Twap) : Bool :=
  decide (fail.acc * pass.slots * (10000 + r.marginBps) < pass.acc * fail.slots * 10000)

/-- Both markets were read for at least the minimum time. -/
def readEnough (r : Rule) (pass fail : Twap) : Bool :=
  decide (r.minSlots ≤ pass.slots) && decide (r.minSlots ≤ fail.slots)

def passes (r : Rule) (pass fail : Twap) : Bool := readEnough r pass fail && beats r pass fail

end PercGov
