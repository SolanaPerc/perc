import PercGov.Machine

/-!
# Admission of a Lean Percolator mark price

This is a reader specification, not a proof that an oracle price is a trade price.
Keys are abstract naturals here; a byte-level adapter must supply their equality faithfully.
No saturation: an out-of-range price is rejected, so two large prices cannot silently become a tie.
The reader is not installed in governance's dispatch yet.
-/
namespace PercGov.PercolatorPrice

structure Binding where
  market : Nat
  program : Nat
  dex : Nat
  oracle : Nat
  maxAge : Nat
  deriving DecidableEq

structure Header where
  key : Nat
  owner : Nat
  magic : Nat
  size : Nat
  status : Nat
  dex : Nat
  oracle : Nat
  mark : Nat
  oracleSlot : Nat
  maxStaleness : Nat
  deriving DecidableEq

/-- MKTP, 464-byte Core record, ACTIVE=0. The governance limit may be stricter than the market's own age limit. -/
def Admissible (b : Binding) (h : Header) (now : Nat) : Prop :=
  h.key = b.market ∧ h.owner = b.program ∧ h.magic = 0x50544B4D ∧ h.size = 464 ∧
  h.status = 0 ∧ h.dex = b.dex ∧ h.oracle = b.oracle ∧
  0 < h.mark ∧ h.mark ≤ CAP ∧ h.oracleSlot ≤ now ∧
  now - h.oracleSlot ≤ h.maxStaleness ∧ now - h.oracleSlot ≤ b.maxAge

instance (b : Binding) (h : Header) (now : Nat) : Decidable (Admissible b h now) :=
  inferInstanceAs (Decidable (_ ∧ _ ∧ _ ∧ _ ∧ _ ∧ _ ∧ _ ∧ _ ∧ _ ∧ _ ∧ _ ∧ _))

def read (b : Binding) (h : Header) (now : Nat) : Option Nat :=
  if Admissible b h now then some h.mark else none

theorem read_exact (b : Binding) (h : Header) (now price : Nat) :
    read b h now = some price ↔ Admissible b h now ∧ price = h.mark := by
  unfold read
  split <;> simp_all [eq_comm]

theorem refused (b : Binding) (h : Header) (now : Nat) (bad : ¬ Admissible b h now) :
    read b h now = none := by simp [read, bad]

theorem accepted_bounds (b : Binding) (h : Header) (now price : Nat)
    (ok : read b h now = some price) : 0 < price ∧ price ≤ CAP := by
  obtain ⟨valid, rfl⟩ := (read_exact b h now price).mp ok
  exact ⟨valid.2.2.2.2.2.2.2.1, valid.2.2.2.2.2.2.2.2.1⟩

theorem accepted_identity (b : Binding) (h : Header) (now price : Nat)
    (ok : read b h now = some price) : h.key = b.market ∧ h.owner = b.program ∧ h.dex = b.dex ∧ h.oracle = b.oracle := by
  obtain ⟨valid, _⟩ := (read_exact b h now price).mp ok
  exact ⟨valid.1, valid.2.1, valid.2.2.2.2.2.1, valid.2.2.2.2.2.2.1⟩

theorem accepted_fresh (b : Binding) (h : Header) (now price : Nat)
    (ok : read b h now = some price) : h.oracleSlot ≤ now ∧ now - h.oracleSlot ≤ b.maxAge := by
  obtain ⟨valid, _⟩ := (read_exact b h now price).mp ok
  exact ⟨valid.2.2.2.2.2.2.2.2.2.1, valid.2.2.2.2.2.2.2.2.2.2.2⟩

private def binding : Binding := ⟨1, 2, 3, 4, 10⟩
private def header : Header := ⟨1, 2, 0x50544B4D, 464, 0, 3, 4, 1000000, 100, 20⟩
example : read binding header 110 = some 1000000 := by decide
example : read binding header 111 = none := by decide
example : read binding header 99 = none := by decide
example : read binding { header with mark := 0 } 100 = none := by decide
example : read binding { header with mark := CAP + 1 } 100 = none := by decide
example : read binding { header with owner := 9 } 100 = none := by decide
example : read binding { header with key := 9 } 100 = none := by decide
example : read binding { header with oracle := 9 } 100 = none := by decide
example : read binding { header with dex := 9 } 100 = none := by decide
example : read binding { header with status := 1 } 100 = none := by decide
example : read binding { header with size := 48 } 100 = none := by decide
example : read binding { header with maxStaleness := 5 } 110 = none := by decide

end PercGov.PercolatorPrice
