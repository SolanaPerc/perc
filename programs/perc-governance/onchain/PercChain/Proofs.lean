import LeanSVM.Verify.PromiseSyntax
import LeanSVM.Verify.DslAuto
import LeanSVM.Verify.HandlerMeets
import PercChain.Program

/-!
# What is proved about the decision (op 5) so far

1. The decision handler stays inside the accounts that it names (`Safe`, `Bounded`), by the toolkit's own checkers.
2. What it computes is `PercGov.M64.finalize`, the 64-bit form of the rules, which `PercGov/Machine.lean` proves
   equal to the rules.

The sentences about the whole instruction are in `DecideAudit.lean`, with proofs in `DecideProofs.lean`.
-/
set_option autoImplicit false

namespace PercChain.Proofs
open LeanSVM LeanSVM.Verify LeanSVM.Verify.Query LeanSVM.Verify.VerifiedHandler
open PercChain

theorem finalize_safe (now : UInt64) : (finalizeHandler now).toUpdateN.Safe := by dsl_safe finalizeHandler now
theorem finalize_bounded (now : UInt64) : (finalizeHandler now).toUpdateN.Bounded := by
  dsl_bounded finalizeHandler now

/-- The handler computes a decision exactly when the decision period is over, and the decision is `decided`. -/
theorem finalize_compute (v : Sealed) (slot now : UInt64) (out : PercGov.M64) :
    ((finalizeHandler now).compute v slot).eval = .ok out ↔
      v.state.endSlot ≤ slot ∧ out = v.state.decided v.rule := by
  simp only [finalizeHandler, Scalar.eval_ok_bind, Scalar.eval_ok_require, Scalar.eval_ok_pure,
    decide_eq_true_eq]
  constructor
  · rintro ⟨_, over, same⟩; exact ⟨over, same.symm⟩
  · rintro ⟨over, same⟩; exact ⟨(), over, same.symm⟩

/-- For an open proposal, which is what the handler reads, that is the rule `finalize` in 64-bit words. -/
theorem finalize_is_rule (v : Sealed) (slot now : UInt64) (out : PercGov.M64) (isOpen : v.state.passed = 0) :
    ((finalizeHandler now).compute v slot).eval = .ok out ↔ v.state.finalize v.rule slot = some out := by
  rw [finalize_compute]
  constructor
  · rintro ⟨over, rfl⟩; exact PercGov.finalize_decided _ _ _ isOpen over
  · intro done
    have over : v.state.endSlot ≤ slot := by
      unfold PercGov.M64.finalize at done
      by_cases c : v.state.passed = 0 ∧ v.state.endSlot ≤ slot
      · exact c.2
      · rw [PercGov.ifNeg c] at done; cases done
    rw [PercGov.finalize_decided _ _ _ isOpen over] at done
    exact ⟨over, (Option.some.inj done).symm⟩

end PercChain.Proofs
