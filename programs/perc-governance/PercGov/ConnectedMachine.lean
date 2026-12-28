import PercGov.Connected

/-!
# The joined reading in 64-bit words

What the Solana program computes of a Lean Percolator market account, and the proof that it admits exactly what
`PercolatorPrice.Admissible` admits. Which account it is, who owns it, how long it is, its exchange and its price key
are compared as whole keys by the program; here they are given.
-/
set_option autoImplicit false

namespace PercGov
open PercolatorPrice

/-- The words of a market account that the reading needs. -/
structure Mark64 where
  magic : UInt32
  status : UInt8
  mark : UInt64
  slot : UInt64
  maxStaleness : UInt64

/-- An active market with a price above 0 and at most `CAP`, set not after `now`, and not longer ago than the market's
own limit and the limit of governance. -/
@[inline] def Mark64.admits (h : Mark64) (maxAge now : UInt64) : Bool :=
  decide (h.magic = 0x50544B4D) && decide (h.status = 0) && decide (0 < h.mark) && decide (h.mark ≤ CAP64) &&
  decide (h.slot ≤ now) && decide (now - h.slot ≤ h.maxStaleness) && decide (now - h.slot ≤ maxAge)

/-- The header that the words stand for, with the compared keys and the length. -/
def Mark64.header (h : Mark64) (key owner dex oracle size : Nat) : Header :=
  { key, owner, dex, oracle, size, magic := h.magic.toNat, status := h.status.toNat, mark := h.mark.toNat,
    oracleSlot := h.slot.toNat, maxStaleness := h.maxStaleness.toNat }

/-- K1. The words admit a market exactly when the reader of the rules does. -/
theorem admits_spec (h : Mark64) (b : Binding) (key owner dex oracle size : Nat) (maxAge now : UInt64)
    (age : b.maxAge = maxAge.toNat) :
    (h.admits maxAge now = true ∧ key = b.market ∧ owner = b.program ∧ size = 464 ∧ dex = b.dex ∧ oracle = b.oracle) ↔
      Admissible b (h.header key owner dex oracle size) now.toNat := by
  have hc : CAP64.toNat = CAP := rfl
  have magic : h.magic = 0x50544B4D ↔ h.magic.toNat = 0x50544B4D := by
    constructor
    · intro e; rw [e]; rfl
    · intro e; exact UInt32.toNat_inj.mp e
  have status : h.status = 0 ↔ h.status.toNat = 0 := by
    constructor
    · intro e; rw [e]; rfl
    · intro e; exact UInt8.toNat_inj.mp e
  have pos : 0 < h.mark ↔ 0 < h.mark.toNat := UInt64.lt_iff_toNat_lt
  have cap : h.mark ≤ CAP64 ↔ h.mark.toNat ≤ CAP := by rw [UInt64.le_iff_toNat_le, hc]
  have past : h.slot ≤ now ↔ h.slot.toNat ≤ now.toNat := UInt64.le_iff_toNat_le
  unfold Mark64.admits Admissible Mark64.header
  simp only [Bool.and_eq_true, decide_eq_true_eq, magic, status, pos, cap, past, age]
  constructor
  · rintro ⟨⟨⟨⟨⟨⟨⟨m, s⟩, p⟩, c⟩, sl⟩, a1⟩, a2⟩, k, o, sz, d, orc⟩
    have sub : (now - h.slot).toNat = now.toNat - h.slot.toNat := sub64 _ _ sl
    rw [UInt64.le_iff_toNat_le, sub] at a1 a2
    exact ⟨k, o, m, sz, s, d, orc, p, c, sl, a1, a2⟩
  · rintro ⟨k, o, m, sz, s, d, orc, p, c, sl, a1, a2⟩
    have sub : (now - h.slot).toNat = now.toNat - h.slot.toNat := sub64 _ _ sl
    refine ⟨⟨⟨⟨⟨⟨⟨m, s⟩, p⟩, c⟩, sl⟩, ?_⟩, ?_⟩, k, o, sz, d, orc⟩
    · rw [UInt64.le_iff_toNat_le, sub]; exact a1
    · rw [UInt64.le_iff_toNat_le, sub]; exact a2

/-- One reading of both markets, in words. `none`: refused. -/
@[inline] def M64.observeMarkets (m : M64) (r : Rule64) (now maxAge : UInt64) (pass fail : Mark64) : Option M64 :=
  if pass.admits maxAge now && fail.admits maxAge now then some (m.observe r now pass.mark fail.mark) else none

/-- K2. The reading in words is the reading of the rules: it is refused exactly when the rules refuse it, and
otherwise the words afterwards stand for the proposal after `Connected.observeMarkets`. No price is cut. -/
theorem observeMarkets_rep (m : M64) (p : Proposal) (r : Rule64) (now maxAge : UInt64) (pass fail : Mark64)
    (b : Connected.Pairing) (kp op dp cp sp kf of df cf sf : Nat) (h : Rep m p) (ok : r.Ok)
    (ageP : b.pass.maxAge = maxAge.toNat) (ageF : b.fail.maxAge = maxAge.toNat)
    (idP : kp = b.pass.market ∧ op = b.pass.program ∧ sp = 464 ∧ dp = b.pass.dex ∧ cp = b.pass.oracle)
    (idF : kf = b.fail.market ∧ of = b.fail.program ∧ sf = 464 ∧ df = b.fail.dex ∧ cf = b.fail.oracle) :
    match m.observeMarkets r now maxAge pass fail,
        Connected.observeMarkets p r.spec b (pass.header kp op dp cp sp) (fail.header kf of df cf sf) now.toNat with
    | some m', some p' => Rep m' p'
    | none, none => True
    | _, _ => False := by
  have sp' := admits_spec pass b.pass kp op dp cp sp maxAge now ageP
  have sf' := admits_spec fail b.fail kf of df cf sf maxAge now ageF
  by_cases a : pass.admits maxAge now = true <;> by_cases c : fail.admits maxAge now = true
  · have A := sp'.mp ⟨a, idP⟩
    have C := sf'.mp ⟨c, idF⟩
    have e : Connected.observeMarkets p r.spec b (pass.header kp op dp cp sp) (fail.header kf of df cf sf) now.toNat
        = some (p.observe r.spec now.toNat pass.mark.toNat fail.mark.toNat) :=
      (Connected.reading_exact _ _ _ _ _ _ _).mpr ⟨A, C, rfl⟩
    have capP : pass.mark.toNat ≤ CAP := A.2.2.2.2.2.2.2.2.1
    have capF : fail.mark.toNat ≤ CAP := C.2.2.2.2.2.2.2.2.1
    have rep := observe_rep m p r now pass.mark fail.mark h ok
    rw [Nat.min_eq_left capP, Nat.min_eq_left capF] at rep
    simp only [M64.observeMarkets, a, c, Bool.and_self, ite_true, e]
    exact rep
  all_goals
    have e : Connected.observeMarkets p r.spec b (pass.header kp op dp cp sp) (fail.header kf of df cf sf) now.toNat
        = none := by
      apply Connected.one_bad_market_refuses
      first
        | exact .inl (fun A => a (sp'.mpr A).1)
        | exact .inr (fun C => c (sf'.mpr C).1)
    simp [M64.observeMarkets, a, c, e]

end PercGov
