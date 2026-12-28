import PercGov.PoolMarket

/-!
# The pool rules on numbers

The attacks the pools were built against, run on the rules themselves. Every line is checked by the kernel: change a
rule in `Pool.lean` and these stop compiling.
-/
set_option autoImplicit false

namespace PercGov.PoolExample

open PercGov.Pool

/-- A pool with a million of each kind, price 1.000000, last touched in slot 4, one owner. -/
def calm : Pool := { res := { base := 1000000, quote := 1000000 }, shares := [1000000], seen := 4, mark := 1000000 }

/-- A1. Borrowed money, one slot. A million of money is pushed in, which quadruples the pool's price, and the coin
is sold straight back. The reading of slot 5 is still 1.000000, and the borrower is out of pocket. -/
example : (calm.run true 5 [.buy 1000000]).map (·.res.price) = some 4000000 := by decide
example : (calm.run true 5 [.buy 1000000]).map (·.reading 5) = some 1000000 := by decide
example : (calm.run true 5 [.buy 1000000, .sell 500000]).map (·.reading 5) = some 1000000 := by decide
example : (calm.run true 5 [.buy 1000000, .sell 500000]).map (·.res) = some { base := 1000000, quote := 1000000 } := by
  decide

/-- A2. Two wallets of one person. There is no step that names a price: whatever the two do to each other outside the
pool, the pool holds what it held, and the reading of the next slot is the pool's own price. -/
example : calm.reading 5 = 1000000 := by decide

/-- A3. The push is left standing across the slot boundary. Only then is it read, in slot 6, and it is the price
anybody could have traded against in between. Governance still counts one step of it per observation. -/
example : ((calm.run true 5 [.buy 1000000]).map (·.reading 6)) = some 4000000 := by decide
example : (Twap.start 1000000 4 |>.observe 6 4000000 5000).last = 1005000 := by decide

/-- A4. Taking liquidity out while the proposal is open is refused, whoever asks and for however little. -/
example : calm.step true 5 (.remove 0 1) = none := by decide
example : (calm.step false 9 (.remove 0 1000000)).map (fun p : Pool => p.res) = some ({ base := 0, quote := 0 } : Reserves) := by
  decide

/-- A5. A second owner adds a tenth and is charged a tenth of both kinds, rounded up. -/
example : (({ calm with shares := [1000000, 0] } : Pool).step true 5 (.add 1 100000)).map (fun p : Pool => p.res) =
    some ({ base := 1100000, quote := 1100000 } : Reserves) := by decide

end PercGov.PoolExample
