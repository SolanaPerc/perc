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
import PercChain.PoolsProgram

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

/- The program whose prices come from pools, and its decision (op 29). Op 29 is in the checked handler
   form and has `Safe` and `Bounded` proved in `PoolsDecideProofs.lean` (it stays inside the accounts
   it names); this IR-level checker still gives it no certificate (28 Dec 2026), like op 5, which has
   the same form. -/
run_cmd do
  report ``PercChain.Pools.dispatch
  report ``PercChain.Pools.handlePoolDecide
  report ``PercChain.handleFinalize

/- The handlers of the pools program that step through their accounts themselves (`PercChain/Walk.lean`), check
   every account size in their own code and read the slot from the Clock sysvar account: each has a certificate on
   its own (28 Dec 2026). The handlers that call the token program (ops 20, 22, 23, 27, 28) cannot have one at this
   toolkit commit: the checker refuses every write into a `stackAlloc` buffer, which is how the toolkit's own call
   helpers build a call. Ops 0 and 29 are in the toolkit's checked form, refused by this checker, with `Safe` and
   `Bounded` proved instead. So the whole program still gets no certificate. -/
run_cmd do
  report ``PercChain.Pools.handleJoin
  report ``PercChain.Pools.handleSwap
  report ``PercChain.Pools.handleObserve
  report ``PercChain.Pools.handleSettle
  report ``PercChain.Pools.handleDepth
