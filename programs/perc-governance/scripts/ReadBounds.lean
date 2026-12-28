/-
  Which handlers of the program that reads real Lean Percolator markets the toolkit's read-bounds VC
  can certify, and which it cannot.

  The VC (`LeanSVM.Compiler.DataLenBounds.certifyReadBounds`) is an analysis of the optimized IR: it
  needs a runtime account-length guard covering every field access, and it refuses a program that
  writes a sysvar into a scratch buffer (`lean-svm#265`). It does not look at `svm_struct`
  declarations at all.

  Run inside the built onchain package:
    lake env lean <this file>
  or with scripts/read-bounds.sh.
-/
import LeanSVM.Compiler.CertifyDriver
import LeanSVM.Compiler.DataLenBoundsInfer
import PercChain.CoreProgram

open Lean Elab Command
open LeanSVM.Compiler.DataLenBounds

private def report (src : Name) : CommandElabM Unit := do
  match diagnoseStrict (← getEnv) src {} with
  | .error _ => logInfo m!"{src}: not compilable"
  | .ok res =>
    match certifyReadBounds res.optProg with
    | some cert => logInfo m!"{src}: PASS  minSlots={cert.minSlots}"
    | none => logInfo m!"{src}: NOT CERTIFIED"

/-- The nine handlers of the second program, then the whole dispatch table. -/
run_cmd do
  report ``PercChain.Core.handleJoin
  report ``PercChain.Core.handleSplit
  report ``PercChain.Core.handleMerge
  report ``PercChain.Core.handleTrade
  report ``PercChain.Core.handleSettle
  report ``PercChain.Core.handleRedeem
  report ``PercChain.Core.handleVeto
  report ``PercChain.Core.handleObserve
  report ``PercChain.Core.handlePropose
  report ``PercChain.Core.dispatch
