import PercGov
open PercGov.Pool

/-! What a price costs to hold in a pool, on the pool's own arithmetic. Run: `lake env lean --run scripts/PoolCost.lean`.
For each push the smallest payment that reaches it is found by search, then the coin bought is valued at the price the
pool had before: that difference is what the pusher loses IF others trade the pool back. -/

def depth : Nat := 1000000000

def start : Reserves := { base := depth, quote := depth }

partial def least (target lo hi : Nat) : Nat :=
  if lo ≥ hi then lo
  else
    let mid := (lo + hi) / 2
    if (start.buy mid).price ≥ target then least target lo mid else least target (mid + 1) hi

def row (percent : Nat) : String :=
  let target := start.price * (100 + percent) / 100
  let x := least target 0 (depth * 10)
  let after := start.buy x
  let coin := start.base - after.base
  let back := coin * start.price / SCALE
  s!"push +{percent}%  money in the pool: {x}  ({x * 10000 / depth} bp of depth)  lost if traded back: {x - back}  ({(x - back) * 10000 / depth} bp of depth)"

def main : IO Unit := do
  IO.println s!"pool: {depth} coin, {depth} money, price {start.price}"
  for p in [1, 5, 10, 25, 50, 100, 300] do IO.println (row p)
