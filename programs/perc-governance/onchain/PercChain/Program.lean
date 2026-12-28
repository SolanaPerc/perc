import LeanSVM.Verify.DispatchRows
import PercChain.Finalize
import PercChain.OpenRealm
import PercChain.Propose
import PercChain.Observe

/-!
# The program

One handler for each first byte of the instruction data. 0 opens a realm, 3 opens a proposal, 4 reads its two
markets, 5 decides it. The market program does not exist yet, so nothing real can be decided.
-/
namespace PercChain

open LeanSVM
open LeanSVM.Input
open LeanSVM.Verify
open LeanSVM.Verify.DslGenericEntry

/-- Op 0 (`OpenRealm`), see `openRealmHandler`. -/
def handleOpenRealm (input : Ptr) : SolanaM Unit :=
  unroll_entry (CheckedDispatch.exactly OpenRealm.count
    (fun i => Handler.entry openRealmHandler getClockSlot PErr.aliased (input := i)) Err.invalidArgument input)

/-- Op 3 (`CreateProposal`), see `proposeHandler`. -/
def handlePropose (input : Ptr) : SolanaM Unit :=
  unroll_entry (CheckedDispatch.exactly Propose.count
    (fun i => Handler.entry proposeHandler getClockSlot PErr.aliased (input := i)) Err.invalidArgument input)

/-- Op 4 (`ObserveMarkets`), see `observeHandler`. -/
def handleObserve (input : Ptr) : SolanaM Unit :=
  unroll_entry (CheckedDispatch.exactly Observe.count
    (fun i => Handler.entry observeHandler getClockSlot PErr.aliased (input := i)) Err.invalidArgument input)

/-- Op 5 (`FinalizeProposal`), see `finalizeHandler`. -/
def handleFinalize (input : Ptr) : SolanaM Unit :=
  unroll_entry (CheckedDispatch.exactly Finalize.count
    (fun i => Handler.entry finalizeHandler getClockSlot PErr.aliased (input := i)) Err.invalidArgument input)

def rows : LeanSVM.Verify.CheckedDispatch.OpcodeRows := [(0, handleOpenRealm), (3, handlePropose), (4, handleObserve), (5, handleFinalize)]

def dispatch (input : Ptr) : SolanaM Unit :=
  unroll_entry (LeanSVM.Verify.CheckedDispatch.dispatchRows rows PErr.badOp input)

end PercChain
