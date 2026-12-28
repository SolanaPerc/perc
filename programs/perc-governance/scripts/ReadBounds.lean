/-
  Does the program that reads real Lean Percolator markets get a read-bounds certificate?

  `certifyReadBounds` is the toolkit's read-bounds VC (`lean-svm#136`). It is an IR-level fact about
  the optimized program: every account-data access has to be covered by a runtime length guard. A
  rejection means "not proven", not "out of bounds". Programs that write through a stack buffer — a
  `Clock` or `Rent` read, `stackAlloc` — are refused outright (`lean-svm#265`).

  Run inside the built onchain package:
    lake env lean <this file>
  or with scripts/read-bounds.sh.
-/
import LeanSVM.Compiler.CertifyDriver
import LeanSVM.Compiler.DataLenBoundsCertify
import PercChain.CoreProgram

open Lean Elab Command
open LeanSVM.Compiler
open LeanSVM.Compiler.DataLenBounds

private def report (src : Name) : CommandElabM Unit := do
  match diagnoseStrict (← getEnv) src with
  | .error _ => logInfo m!"{src}: NOT COMPILABLE"
  | .ok r =>
    match certifyReadBounds r.optProg with
    | some cert => logInfo m!"{src}: PASS  minSlots={cert.minSlots}"
    | none => logInfo m!"{src}: NOT CERTIFIED"

/- The program that actually runs: `PercChain.Core.dispatch`, the entry point in `CoreProgram.lean`. -/
run_cmd do
  report ``PercChain.Core.dispatch

/- Each handler on its own. None certifies (28 Dec 2026). The reasons, each pinned by a pair of tiny
   programs in `ReadBoundsRegression.lean`: the walk to the instruction data starts at the first
   account (`parseIxOnly`) or loops around a shared `nextCursor`; the account-size checks sit inside
   shared subroutines (`checkRec`, `checkFresh`, `checkMarket`), out of the handler's sight; and
   `handlePropose` and `handleObserve` read the clock (`lean-svm#265`). -/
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
