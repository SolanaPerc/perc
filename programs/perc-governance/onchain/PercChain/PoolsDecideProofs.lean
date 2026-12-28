import LeanSVM.Verify.DslAuto
import LeanSVM.Verify.HandlerMeets
import PercChain.PoolsDecideAudit
import PercChain.DecideProofs

/-!
# Proofs of `PoolsDecideAudit.lean`

The same shape as the proofs of op 5 (`DecideProofs.lean`), for the handler `poolDecideHandler`.
-/
set_option autoImplicit false

namespace PercChain.Proofs.PoolDecide
open LeanSVM LeanSVM.Verify LeanSVM.Verify.Query LeanSVM.Verify.VerifiedHandler LeanSVM.Verify.VerifiedCpiHandler
open LeanSVM.Verify.DslMultiWrite LeanSVM.Verify.CheckedDispatch LeanSVM.Verify.HandlerContract
open PercChain PercChain.Audit
open PercChain.Proofs.Propose (byte4 byte5 byte6 byte_ext bit_mod u32_low)
open PercChain.Proofs.Decide (decided readings readingWords state_open)
open scoped PercChain.Proofs.Propose

theorem dispatch_eq : Pools.dispatch = dispatchRows Pools.rows PErr.badOp :=
  funext fun _ => DslEvent.verifiedBody_eq _ _

theorem safe (now : UInt64) : (poolDecideHandler now).toUpdateN.Safe := by dsl_safe poolDecideHandler now
theorem bounded (now : UInt64) : (poolDecideHandler now).toUpdateN.Bounded := by
  dsl_bounded poolDecideHandler now

/-- The handler computes a decision exactly when the book was written down at or after the end of the period, and
the decision is `decidePaid`. It does not look at the clock. -/
theorem compute (v : Closed) (slot now : UInt64) (out : PercGov.M64) :
    ((poolDecideHandler now).compute v slot).eval = .ok out ↔
      v.state.endSlot ≤ v.seen ∧
        out = v.state.decidePaid v.rule v.benchLast v.benchAcc v.close v.minBurn v.burned := by
  simp only [poolDecideHandler, Scalar.eval_ok_bind, Scalar.eval_ok_require, Scalar.eval_ok_pure,
    decide_eq_true_eq]
  constructor
  · rintro ⟨_, over, same⟩; exact ⟨over, same.symm⟩
  · rintro ⟨over, same⟩; exact ⟨(), over, same.symm⟩

section
variable (d : Audit.PoolDecide)

theorem handler_eq : Pools.handlePoolDecide =
    exactly 4 (Handler.entry poolDecideHandler getClockSlot PErr.aliased) Err.invalidArgument :=
  funext fun _ => DslEvent.verifiedBody_eq _ _

theorem member : ((29 : UInt8), exactly 4 (Handler.entry poolDecideHandler getClockSlot PErr.aliased)
    Err.invalidArgument) ∈ Pools.rows := by
  rw [← handler_eq]
  exact List.Mem.tail _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.tail _
    (List.Mem.tail _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.head _)))))))))))

/-- What the handler reads. -/
abbrev PRead : Closed :=
  { first := byteArrayReadU64 d.proposal.old.data 0
    number := d.proposal.before.proposalId
    state := { passed := 0, endSlot := d.proposal.before.votingEndSlot, seen := d.decision.before.seen
               slots := d.decision.before.slots, passLast := d.decision.before.passLast
               passAcc := d.decision.before.passAcc, failLast := d.decision.before.failLast
               failAcc := d.decision.before.failAcc }
    rule := poolRuleOf d.realm.before d.book.before
    seen := d.book.before.seen
    benchLast := d.book.before.benchLast
    benchAcc := d.book.before.benchAcc
    close := d.book.before.passMark
    minBurn := d.book.before.minBurn
    burned := d.book.before.passBurned }

theorem read (v : Closed) : (poolDecideHandler d.c.slot).read.eval d.inputs = .ok v ↔
    d.proposal.before.realm = d.realm.key ∧ d.decision.before.proposal = d.proposal.key ∧
    d.book.before.proposal = d.proposal.key ∧ d.proposal.before.passed = 0 ∧ PRead d = v := by
  dsl_unpack poolDecideHandler
  exact Iff.rfl

theorem specs : (∀ p ∈ (poolDecideHandler d.c.slot).specs, p.2.Sat d.inputs p.1) ↔
    (d.proposal.writable ∧ IsRecord d.proposal.old d.pid Proposal.size PROP_MAGIC) ∧
    (d.decision.writable ∧ IsRecord d.decision.old d.pid Decision.size DECISION_MAGIC) ∧
    IsRecord d.realm.old d.pid Realm.size REALM_MAGIC ∧
    IsRecord d.book.old d.pid Book.size BOOK_MAGIC := by
  constructor
  · intro all
    have first := (d.sat_record _ _ rfl rfl rfl rfl (by decide)).mp (all _ (List.Mem.head _))
    have second := (d.sat_record _ _ rfl rfl rfl rfl (by decide)).mp (all _ (List.Mem.tail _ (List.Mem.head _)))
    have third := (d.sat_record _ _ rfl rfl rfl rfl (by decide)).mp
      (all _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.head _))))
    have fourth := (d.sat_record _ _ rfl rfl rfl rfl (by decide)).mp
      (all _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.head _)))))
    exact ⟨⟨first.1 rfl, first.2.2⟩, ⟨second.1 rfl, second.2.2⟩, third.2.2, fourth.2.2⟩
  · rintro ⟨⟨writable, record⟩, ⟨writable', record'⟩, record'', record'''⟩
    exact List.forall_mem_cons.mpr ⟨(d.sat_record _ _ rfl rfl rfl rfl (by decide)).mpr
        ⟨fun _ => writable, nofun, record⟩,
      List.forall_mem_cons.mpr ⟨(d.sat_record _ _ rfl rfl rfl rfl (by decide)).mpr
          ⟨fun _ => writable', nofun, record'⟩,
        List.forall_mem_cons.mpr ⟨(d.sat_record _ _ rfl rfl rfl rfl (by decide)).mpr ⟨nofun, nofun, record''⟩,
          List.forall_mem_cons.mpr ⟨(d.sat_record _ _ rfl rfl rfl rfl (by decide)).mpr ⟨nofun, nofun, record'''⟩,
            nofun⟩⟩⟩⟩

theorem meets_iff : d.Meets (poolDecideHandler d.c.slot) ↔ d.Allowed := by
  constructor
  · rintro ⟨count, distinct, sat, v, new, isRead, computed⟩
    obtain ⟨sameRealm, sameProposal, sameBook, isOpen, rfl⟩ := (read d v).mp isRead
    obtain ⟨over, -⟩ := (compute _ _ _ _).mp computed
    obtain ⟨⟨writable, proposal⟩, ⟨writable', decision⟩, realm, book⟩ := (specs d).mp sat
    exact ⟨⟨count, distinct⟩, ⟨writable, proposal, sameRealm, isOpen⟩, ⟨writable', decision, sameProposal⟩, realm,
      ⟨book, sameBook⟩, over⟩
  · rintro ⟨⟨count, distinct⟩, ⟨writable, proposal, sameRealm, isOpen⟩, ⟨writable', decision, sameProposal⟩, realm,
      ⟨book, sameBook⟩, over⟩
    exact ⟨count, distinct, (specs d).mpr ⟨⟨writable, proposal⟩, ⟨writable', decision⟩, realm, book⟩, _, _,
      (read d _).mpr ⟨sameRealm, sameProposal, sameBook, isOpen, rfl⟩,
      (compute (PRead d) _ _ _).mpr ⟨over, rfl⟩⟩

theorem whoCan : PoolDecide.WhoCan := by
  intro d
  constructor
  · intro ok
    exact (meets_iff d).mp (d.met poolDecideHandler dispatch_eq member (safe _) (bounded _) ok)
  · intro allowed
    exact d.meets poolDecideHandler dispatch_eq member (safe _) (bounded _)
      (fun _ _ _ => rfl) (fun p listed => List.mem_singleton.mp listed ▸ by decide) d.opcode.1
      ((meets_iff d).mpr allowed)

theorem wrote (ok : d.ok) : WroteBut d.c d.committed d.pid
    [(d.proposal.key, [(0, withPassed (byteArrayReadU64 d.proposal.old.data 0) d.next.passed)]),
      (d.decision.key, readingWords d.next)] [] ∧ d.calls = [] := by
  have isOpen := ((whoCan d).mp ok).proposal.2.2.2
  obtain ⟨_, ran⟩ := RanCalling.exactly d.fits (d.ran_routed (Attempt.Routes.of_rows dispatch_eq member) ok)
  obtain ⟨_, _, same, stack, now, _, none, _, _, _, _, _, _, run, after, calls⟩ := ran
  obtain ⟨_, v, new, _, _, _, isRead, computed, silent, wrote⟩ := Handler.ran_no_call poolDecideHandler
    (safe _) (bounded _) (fun _ _ _ => rfl) d.fits same stack now none run
  obtain ⟨-, -, -, -, rfl⟩ := (read d v).mp isRead
  obtain ⟨-, rfl⟩ := (compute _ _ _ _).mp computed
  rw [← after] at wrote
  have next : d.next = (PRead d).state.decidePaid (PRead d).rule (PRead d).benchLast (PRead d).benchAcc
      (PRead d).close (PRead d).minBurn (PRead d).burned := by
    unfold Audit.PoolDecide.next
    rw [← state_open _ _ isOpen]
  rw [next]
  exact ⟨.of_agree wrote (fun _ _ => rfl) wrote.slot, calls.symm.trans silent⟩

theorem effect : PoolDecide.Effect := by
  intro d ok
  obtain ⟨writes, silent⟩ := wrote d ok
  have allowed := (whoCan d).mp ok
  have proposal := allowed.proposal.2.1
  have decision := allowed.decision.2.1
  have new := d.newData ok writes (List.Mem.head _) nofun proposal.1 Proposal.readBytes
  have new' := d.newData ok writes (List.Mem.tail _ (List.Mem.head _)) nofun decision.1 Decision.readBytes
  refine ⟨?_, ?_, ?_, d.onlyData ok writes (List.Mem.head _) nofun proposal.1 _,
    d.onlyData ok writes (List.Mem.tail _ (List.Mem.head _)) nofun decision.1 _,
    d.onlyChanges writes (fun p listed => ?_) nofun, silent⟩
  · exact (congrArg (fun a : ChainAcct => Proposal.readBytes a.data) new).trans
      (decided d.proposal.old.data proposal.2.2.1 d.next.passed)
  · exact (congrArg (fun a : ChainAcct => Decision.readBytes a.data) new').trans
      (readings d.decision.old.data decision.2.2.1 d.next)
  · unfold Audit.PoolDecide.next PercGov.M64.decidePaid
    dsimp only
    split
    · exact .inl rfl
    · exact .inr rfl
  · rcases List.mem_cons.mp listed with rfl | listed
    · exact List.Mem.head _
    cases List.mem_singleton.mp listed
    exact List.Mem.tail _ (List.Mem.head _)

theorem earned : PoolDecide.Earned := by
  intro d ok passed
  obtain ⟨proposal, -⟩ := effect d ok
  rw [proposal] at passed
  exact PercGov.decidePaid_passed _ _ _ _ _ _ _ passed

end

theorem promises : PoolDecidePromises := ⟨whoCan, effect, earned⟩

#eval LeanSVM.Verify.Hygiene.auditNamespace "PercChain.Proofs.PoolDecide."

end PercChain.Proofs.PoolDecide
