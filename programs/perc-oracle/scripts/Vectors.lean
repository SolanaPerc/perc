import PercOracle
/-!
Prints test vectors computed by the Lean definitions: fixed boundary cases plus inputs from a fixed-seed
generator, so two runs print the same text. The Rust and TypeScript tests read this text and must agree with
every line. `sh scripts/vectors.sh` regenerates it and fails when it differs from the committed copy.

Lines:
  step <last> <target> <max_move> <result | panic>
  next <unit> <max_move> <last> <target> <value>
  feed <unit> <max_move> <min_slots> <ok | badTerms>             opens a feed for the `post` lines that follow
  post <poster 0|1> <value> <slot> <ok | error> <price> <move_slot> <posts> <stored value> <feed slot>
  coin <poster 0|1> <price> <conf> <slot> <ok | error>
  holders <result> <balance>...
  volume <result> <counted 0|1>:<qty>:<price>...
  profit <result> b <balances>... d <deposits>... w <withdrawals>...
-/
open PercOracle

abbrev Gen := StateM Nat

def rnd : Gen Nat := do
  let s ← get
  let s' := (s * 6364136223846793005 + 1442695040888963407) % U64
  set s'
  pure (s' / 4294967296)

def below (n : Nat) : Gen Nat := do pure ((← rnd) % (max n 1))
def wide : Gen Nat := do pure ((← rnd) * 4294967296 + (← rnd))
def pick (xs : Array Nat) : Gen Nat := do pure (xs[(← below xs.size)]!)

def showStep (last target m : Nat) : String :=
  s!"step {last} {target} {m} " ++ (match step last target m with | some p => toString p | none => "panic")

def edges : Array Nat := #[0, 1, 2, 3, 4, 9, 10, 11, 49, 50, 51, 99, 100, 9999, 10000, 10001, 1000000,
  999999999999, 1000000000000, 1000000000001, 4294967295, 4294967296, 18446744073709551615 / 2500,
  18446744073709551615 / 2500 + 1, 7378697629483820646, 7378697629483820647, 14757395258967641292,
  14757395258967641293, 18446744073709551614, 18446744073709551615]
def moves : Array Nat := #[0, 1, 2, 199, 200, 500, 1000, 2499, 2500, 2501, 9999, 10000, 10001, 20000,
  4294967296, 18446744073709551615]

def errName : Err → String
  | .notPoster => "notPoster" | .badFeed => "badFeed" | .badValue => "badValue" | .alreadyOpen => "alreadyOpen"
  | .badTerms => "badTerms" | .tooFar => "tooFar" | .tooSoon => "tooSoon" | .panic => "panic"

def stepLines : Gen (Array String) := do
  let mut out := #[]
  for l in edges do for t in edges do for m in #[0, 1, 200, 1000, 2500, 10000, 18446744073709551615] do
    out := out.push (showStep l t m)
  for _ in [0:4000] do
    let m ← pick moves
    let l ← (do if (← below 2) = 0 then wide else below 2000000000000)
    let r := room l m
    let near ← pick #[l, l + 1, l - 1, l + r, l + r + 1, l + r - 1, l - r, l - r - 1, l - r + 1, 0, 18446744073709551615]
    let t ← (do if (← below 4) = 0 then wide else pure (min near 18446744073709551615))
    out := out.push (showStep l t m)
  pure out

def nextLines : Gen (Array String) := do
  let mut out := #[]
  for _ in [0:3000] do
    let u ← pick #[1, 2, 7, 100, 10000, 1000000]
    let m ← pick #[1, 50, 200, 1000, 2500]
    let l := (← below (min (1000000000000 / u) 5000000)) + 1
    let r := l * m / 10000
    let t0 ← pick #[l, l + 1, l - 1, l + r, l + r + 1, l - r, l - r - 1, 1, l * 3, l / 3, (← below (1000000000000 / u)) + 1]
    let t := max 1 (min t0 (1000000000000 / u))
    out := out.push s!"next {u} {m} {l} {t} {nextValue u m l t}"
  pure out

def postLines : Gen (Array String) := do
  let mut out := #[]
  let termSets : Array Terms := #[⟨10000, 200, 150⟩, ⟨10000, 1000, 150⟩, ⟨1, 2500, 1⟩, ⟨1, 1, 3⟩, ⟨1000000, 500, 10⟩,
    ⟨1000000000000, 2500, 2⟩, ⟨7, 333, 5⟩, ⟨0, 200, 150⟩, ⟨1000000000001, 200, 150⟩, ⟨10000, 0, 150⟩,
    ⟨10000, 2501, 150⟩, ⟨10000, 200, 0⟩, ⟨3, 2500, 18446744073709551615⟩]
  for round in [0:5] do for t in termSets do
    match openFeed false 0 0 t with
    | .error e => if round = 0 then out := out.push s!"feed {t.unit} {t.maxMove} {t.minSlots} {errName e}"
    | .ok s0 =>
      out := out.push s!"feed {t.unit} {t.maxMove} {t.minSlots} ok"
      let mut s := s0
      let mut clock := 100
      for _ in [0:40] do
        let L := s.spec.value
        let top := 1000000000000 / t.unit
        let r := L * t.unit * t.maxMove / 10000 / t.unit
        let cand ← pick #[L, L, L, L + 1, L - 1, L + r, L + r + 1, L - r, L - r - 1, L + max r 1, L - max r 1,
          0, top, top + 1, (← below top) + 1, (← below 5000) + 1, 18446744073709551615, 18446744073709551615 / (max t.unit 1) + 1]
        let coin ← below 4
        let alt ← below (min top 100000)
        let value := min (if L = 0 ∧ coin ≠ 0 then min top (alt + 60) else cand) 18446744073709551615
        let jump ← pick #[0, 0, 1, t.minSlots - 1, t.minSlots, t.minSlots + 1, (← below 400)]
        let small ← below 5
        clock := min (clock + (if t.minSlots > 1000000 then small else jump)) 1000000000000
        let poster := (← below 12) ≠ 0
        let i : Post := { poster, accounts := true, value, evidence := value % 251, slot := clock }
        match post s i with
        | .ok s' =>
          s := s'
          out := out.push s!"post {if poster then 1 else 0} {value} {clock} ok {s.spec.price} {s.spec.slot} {s.spec.posts} {s.spec.value} {s.feed.slot}"
        | .error e =>
          out := out.push s!"post {if poster then 1 else 0} {value} {clock} {errName e} {s.spec.price} {s.spec.slot} {s.spec.posts} {s.spec.value} {s.feed.slot}"
  pure out

def coinLines : Gen (Array String) := do
  let mut out := #[]
  let mut clock := 100
  for _ in [0:300] do
    let price ← pick #[0, 1, 2, 999999999999, 1000000000000, 1000000000001, (← below 1000000000000) + 1, (← wide)]
    let conf ← pick #[0, 1, price, price + 1, price - 1, (← below (price + 1))]
    let poster := (← below 8) ≠ 0
    clock := clock + (← below 50)
    let i : Coin.Post := { poster, owned := true, magic := true, price, conf := min conf 18446744073709551615, slot := clock }
    let res := match Coin.post ⟨0, 0, 0⟩ i with
      | .ok _ => "ok"
      | .error .notPoster => "notPoster" | .error .badFeed => "badFeed" | .error .badPrice => "badPrice"
    out := out.push s!"coin {if poster then 1 else 0} {price} {i.conf} {clock} {res}"
  pure out

def formulaLines : Gen (Array String) := do
  let mut out := #[]
  for _ in [0:300] do
    let n ← below 12
    let mut bs : List Nat := []
    for _ in [0:n] do bs := (← pick #[0, 0, 1, (← below 1000000000)]) :: bs
    out := out.push (s!"holders {Formulas.holders bs}" ++ String.join (bs.map fun b => s!" {b}"))
  for _ in [0:600] do
    let n ← below 9
    let mut fs : List Formulas.Fill := []
    for _ in [0:n] do
      let q ← pick #[0, 1, 999999, 1000000, 1000001, (← below 5000000000), (← below 500000000000000)]
      let p ← pick #[0, 1, 999999, 1000000, (← below 300000000), (← below 200000000000)]
      fs := { counted := (← below 6) ≠ 0, qty := q, price := p } :: fs
    out := out.push (s!"volume {Formulas.volume fs}" ++ String.join (fs.map fun f => s!" {if f.counted then 1 else 0}:{f.qty}:{f.price}"))
  for _ in [0:600] do
    let mk : Gen (List Int) := do
      let n ← below 6
      let mut xs : List Int := []
      for _ in [0:n] do
        let x ← pick #[0, 1, 999999, 1000000, 1000001, (← below 3000000000), (← below 400000000000)]
        xs := (if (← below 9) = 0 then -(x : Int) else (x : Int)) :: xs
      pure xs
    let b ← mk; let d ← mk; let w ← mk
    let c5 ← below 5
    let big ← below 300000
    let cents ← below 1000000
    let d := if c5 = 0 then (((big + 99000) * 1000000 + cents : Nat) : Int) :: d else d
    let show' := fun (xs : List Int) => String.join (xs.map fun x => s!" {x}")
    out := out.push (s!"profit {Formulas.profit b d w} b{show' b} d{show' d} w{show' w}")
  pure out

def main : IO Unit := do
  let all : Gen (Array String) := do
    pure ((← stepLines) ++ (← nextLines) ++ (← postLines) ++ (← coinLines) ++ (← formulaLines))
  for line in (all.run 20261229).1 do IO.println line
