import LeanSVM.Verify.DslAuto
import LeanSVM.Verify.HandlerMeets
import PercChain.DecideAudit
import PercChain.ProposeProofs
import PercChain.Proofs

/-!
# Proofs of `DecideAudit.lean`

The lemmas about the first word of a proposal (`with_magic` to `decided`) follow the proofs of the
test governance module of percolator-lean (`Percolator/Governance/Proofs/Decide.lean`, Apache-2.0, Anatoly
Yakovenko), and the theorems below have the form of that file.
-/
set_option autoImplicit false

namespace PercChain.Proofs.Decide
open LeanSVM LeanSVM.Verify LeanSVM.Verify.Query LeanSVM.Verify.VerifiedHandler LeanSVM.Verify.VerifiedCpiHandler
open LeanSVM.Verify.DslMultiWrite LeanSVM.Verify.CheckedDispatch LeanSVM.Verify.HandlerContract
open PercChain PercChain.Audit
open PercChain.Proofs.Propose (byte4 byte5 byte6 byte_ext bit_mod u32_low dispatch_eq least_iff)
open scoped PercChain.Proofs.Propose

/-! ### The bytes of the records -/

theorem with_magic (w : UInt64) (p : UInt8) : (withPassed w p).toUInt32 = w.toUInt32 := by
  apply UInt32.toBitVec_inj.mp
  unfold withPassed
  ext i hi
  have ones : ∀ i (h : i < 32), (4294967295#32)[i] = true := by decide
  simp [ones i hi]

theorem with_passed (w : UInt64) (p : UInt8) : (withPassed w p >>> 32).toUInt8 = p := by
  unfold withPassed
  bits

theorem with_action (w : UInt64) (p : UInt8) : (withPassed w p >>> 40).toUInt8 = (w >>> 40).toUInt8 := by
  unfold withPassed
  bits

theorem with_target (w : UInt64) (p : UInt8) : (withPassed w p >>> 48).toUInt8 = (w >>> 48).toUInt8 := by
  unfold withPassed
  bits

/-- Only `passed` of the proposal changes. -/
theorem decided (d : ByteArray) (size : d.size = 144) (p : UInt8) :
    Proposal.readBytes (patch d 0 (u64ToLeBytes (withPassed (byteArrayReadU64 d 0) p))) =
      { Proposal.readBytes d with passed := p } := by
  simp only [Proposal.readBytes, u32_low, byte4 _ 0, byte5 _ 0, byte6 _ 0, Proposal.magicOff,
    Proposal.passedOff, Proposal.actionKindOff, Proposal.targetKindOff, Proposal.realmOff,
    Proposal.proposalIdOff, Proposal.targetKeyOff, Proposal.receiptProgramOff, Proposal.newValueOff,
    Proposal.votingEndSlotOff, Proposal.snapshotSupplyOff, Proposal.yesVotesOff, UInt64.reduceToNat]
  dsl_read_back
  simp only [with_magic, with_passed, with_action, with_target]

/-- The six words of the readings. -/
abbrev readingWords (o : PercGov.M64) : Contract.Words :=
  [(40, o.seen), (48, o.slots), (56, o.passLast), (64, o.passAcc), (72, o.failLast), (80, o.failAcc)]

/-- Only the readings of the decision record change. -/
theorem readings (d : ByteArray) (size : d.size = 152) (o : PercGov.M64) :
    Decision.readBytes (patch (patch (patch (patch (patch (patch d 40 (u64ToLeBytes o.seen)) 48
      (u64ToLeBytes o.slots)) 56 (u64ToLeBytes o.passLast)) 64 (u64ToLeBytes o.passAcc)) 72
      (u64ToLeBytes o.failLast)) 80 (u64ToLeBytes o.failAcc)) = withReadings (Decision.readBytes d) o := by
  simp only [Decision.readBytes, withReadings, u32_low, Decision.magicOff, Decision.proposalOff, Decision.seenOff,
    Decision.slotsOff, Decision.passLastOff, Decision.passAccOff, Decision.failLastOff, Decision.failAccOff,
    Decision.passMarketOff, Decision.failMarketOff, UInt64.reduceToNat]
  dsl_read_back

/-! ### The words and the rules -/

theorem observe_keeps (m : PercGov.M64) (r : PercGov.Rule64) (now a b : UInt64) :
    (m.observe r now a b).passed = m.passed ∧ (m.observe r now a b).endSlot = m.endSlot := by
  unfold PercGov.M64.observe
  split
  · dsimp only
    split <;> split <;> exact ⟨rfl, rfl⟩
  · exact ⟨rfl, rfl⟩

theorem state_with (p : Proposal) (q : Decision) (o : PercGov.M64) (passed : o.passed = p.passed)
    (ends : o.endSlot = p.votingEndSlot) : stateOf p (withReadings q o) = o := by
  cases o
  dsimp only at passed ends
  subst passed ends
  rfl

theorem state_decided (p : Proposal) (q : Decision) (o : PercGov.M64) (ends : o.endSlot = p.votingEndSlot) :
    stateOf { p with passed := o.passed } (withReadings q o) = o := by
  cases o
  dsimp only at ends
  subst ends
  rfl

/-- The handlers read `passed` as 0, after they have checked that it is. -/
theorem state_open (p : Proposal) (q : Decision) (isOpen : p.passed = 0) :
    ({ passed := 0, endSlot := p.votingEndSlot, seen := q.seen, slots := q.slots, passLast := q.passLast,
       passAcc := q.passAcc, failLast := q.failLast, failAcc := q.failAcc } : PercGov.M64) = stateOf p q := by
  unfold stateOf
  rw [isOpen]

/-! ### Op 4 -/

section Observe
variable (d : Audit.Observe)

theorem observe_safe (now : UInt64) : (observeHandler now).toUpdateN.Safe := by dsl_safe observeHandler now
theorem observe_bounded (now : UInt64) : (observeHandler now).toUpdateN.Bounded := by
  dsl_bounded observeHandler now

theorem observe_eq : handleObserve =
    exactly 5 (Handler.entry observeHandler getClockSlot PErr.aliased) Err.invalidArgument :=
  funext fun _ => DslEvent.verifiedBody_eq _ _

theorem observe_member : ((4 : UInt8), exactly 5 (Handler.entry observeHandler getClockSlot PErr.aliased)
    Err.invalidArgument) ∈ rows := by
  rw [← observe_eq]
  exact List.Mem.tail _ (List.Mem.tail _ (List.Mem.head _))

/-- What the handler reads. -/
abbrev ORead : Reported :=
  { number := d.proposal.before.proposalId
    state := { passed := 0, endSlot := d.proposal.before.votingEndSlot, seen := d.decision.before.seen
               slots := d.decision.before.slots, passLast := d.decision.before.passLast
               passAcc := d.decision.before.passAcc, failLast := d.decision.before.failLast
               failAcc := d.decision.before.failAcc }
    rule := ruleOf d.realm.before
    pass := d.passMarket.before.price
    fail := d.failMarket.before.price }

theorem observe_read (v : Reported) : (observeHandler d.c.slot).read.eval d.inputs = .ok v ↔
    d.proposal.before.realm = d.realm.key ∧ d.decision.before.proposal = d.proposal.key ∧
    d.proposal.before.passed = 0 ∧
    d.decision.before.passMarket = d.passMarket.key ∧ d.decision.before.failMarket = d.failMarket.key ∧
    d.passMarket.old.owner = d.realm.before.marketProgram ∧ d.passMarket.before.magic = MARKET_MAGIC ∧
    d.passMarket.before.side = PASS_SIDE ∧ d.passMarket.before.proposal = d.proposal.key ∧
    d.failMarket.old.owner = d.realm.before.marketProgram ∧ d.failMarket.before.magic = MARKET_MAGIC ∧
    d.failMarket.before.side = FAIL_SIDE ∧ d.failMarket.before.proposal = d.proposal.key ∧ ORead d = v := by
  dsl_unpack observeHandler
  exact Iff.rfl

theorem observe_compute (v : Reported) (slot now : UInt64) (o : PercGov.M64) :
    ((observeHandler now).compute v slot).eval = .ok o ↔ v.state.observe v.rule slot v.pass v.fail = o := by
  dsl_unpack observeHandler

theorem observe_specs : (∀ p ∈ (observeHandler d.c.slot).specs, p.2.Sat d.inputs p.1) ↔
    IsRecord d.proposal.old d.pid Proposal.size PROP_MAGIC ∧
    (d.decision.writable ∧ IsRecord d.decision.old d.pid Decision.size DECISION_MAGIC) ∧
    IsRecord d.realm.old d.pid Realm.size REALM_MAGIC ∧
    48 ≤ d.passMarket.old.data.size ∧ 48 ≤ d.failMarket.old.data.size := by
  constructor
  · intro all
    have first := (d.sat_record _ _ rfl rfl rfl rfl (by decide)).mp (all _ (List.Mem.head _))
    have second := (d.sat_record _ _ rfl rfl rfl rfl (by decide)).mp (all _ (List.Mem.tail _ (List.Mem.head _)))
    have third := (d.sat_record _ _ rfl rfl rfl rfl (by decide)).mp
      (all _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.head _))))
    exact ⟨first.2.2, ⟨second.1 rfl, second.2.2⟩, third.2.2,
      (least_iff d 3).mp (all _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.head _))))),
      (least_iff d 4).mp
        (all _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.head _))))))⟩
  · rintro ⟨record, ⟨writable, record'⟩, record'', size, size'⟩
    exact List.forall_mem_cons.mpr ⟨(d.sat_record _ _ rfl rfl rfl rfl (by decide)).mpr ⟨nofun, nofun, record⟩,
      List.forall_mem_cons.mpr ⟨(d.sat_record _ _ rfl rfl rfl rfl (by decide)).mpr
          ⟨fun _ => writable, nofun, record'⟩,
        List.forall_mem_cons.mpr ⟨(d.sat_record _ _ rfl rfl rfl rfl (by decide)).mpr ⟨nofun, nofun, record''⟩,
          List.forall_mem_cons.mpr ⟨(least_iff d 3).mpr size,
            List.forall_mem_cons.mpr ⟨(least_iff d 4).mpr size', nofun⟩⟩⟩⟩⟩

theorem observe_meets_iff : d.Meets (observeHandler d.c.slot) ↔ d.Allowed := by
  constructor
  · rintro ⟨count, distinct, sat, v, new, read, -⟩
    obtain ⟨sameRealm, sameProposal, isOpen, bound, bound', owner, magic, side, names, owner', magic', side', names',
      -⟩ :=
      (observe_read d v).mp read
    obtain ⟨proposal, ⟨writable, decision⟩, realm, size, size'⟩ := (observe_specs d).mp sat
    exact ⟨⟨count, distinct⟩, ⟨proposal, sameRealm, isOpen⟩, ⟨writable, decision, sameProposal⟩, realm,
      ⟨bound, bound'⟩, ⟨size, owner, magic, side, names⟩, ⟨size', owner', magic', side', names'⟩⟩
  · rintro ⟨⟨count, distinct⟩, ⟨proposal, sameRealm, isOpen⟩, ⟨writable, decision, sameProposal⟩, realm,
      ⟨bound, bound'⟩, ⟨size, owner, magic, side, names⟩, ⟨size', owner', magic', side', names'⟩⟩
    exact ⟨count, distinct, (observe_specs d).mpr ⟨proposal, ⟨writable, decision⟩, realm, size, size'⟩, _, _,
      (observe_read d _).mpr ⟨sameRealm, sameProposal, isOpen, bound, bound', owner, magic, side, names, owner', magic', side',
        names', rfl⟩, (observe_compute _ _ _ _).mpr rfl⟩

theorem observe_whoCan : Observe.WhoCan := by
  intro d
  constructor
  · intro ok
    exact (observe_meets_iff d).mp
      (d.met observeHandler dispatch_eq observe_member (observe_safe _) (observe_bounded _) ok)
  · intro allowed
    exact d.meets observeHandler dispatch_eq observe_member (observe_safe _) (observe_bounded _)
      (fun _ _ _ => rfl) nofun d.opcode.1 ((observe_meets_iff d).mpr allowed)

theorem observe_wrote (ok : d.ok) : WroteBut d.c d.committed d.pid
    [(d.decision.key, readingWords d.next)] [] ∧ d.calls = [] := by
  have isOpen := ((observe_whoCan d).mp ok).proposal.2.2
  obtain ⟨_, ran⟩ := RanCalling.exactly d.fits (d.ran_routed (Attempt.Routes.of_rows dispatch_eq observe_member) ok)
  obtain ⟨_, _, same, stack, now, _, none, _, _, _, _, _, _, run, after, calls⟩ := ran
  obtain ⟨_, v, new, _, _, _, read, computed, silent, wrote⟩ := Handler.ran_no_call observeHandler
    (observe_safe _) (observe_bounded _) (fun _ _ _ => rfl) d.fits same stack now none run
  obtain ⟨-, -, -, -, -, -, -, -, -, -, -, -, -, rfl⟩ := (observe_read d v).mp read
  obtain rfl := (observe_compute _ _ _ _).mp computed
  rw [← after] at wrote
  have next : d.next = (ORead d).state.observe (ORead d).rule d.c.slot (ORead d).pass (ORead d).fail := by
    unfold Audit.Observe.next
    rw [← state_open _ _ isOpen]
  rw [next]
  exact ⟨.of_agree wrote (fun _ _ => rfl) wrote.slot, calls.symm.trans silent⟩

theorem observe_effect : Observe.Effect := by
  intro d ok
  obtain ⟨writes, silent⟩ := observe_wrote d ok
  have decision := ((observe_whoCan d).mp ok).decision.2.1
  have new := d.newData ok writes (List.Mem.head _) nofun decision.1 Decision.readBytes
  refine ⟨?_, d.onlyData ok writes (List.Mem.head _) nofun decision.1 _,
    d.onlyChanges writes (fun p listed => ?_) nofun, silent⟩
  · exact (congrArg (fun a : ChainAcct => Decision.readBytes a.data) new).trans
      (readings d.decision.old.data decision.2.2.1 d.next)
  · cases List.mem_singleton.mp listed
    exact List.Mem.head _

theorem observe_keeps_rules : Observe.Keeps := by
  intro d p ok ⟨ruleOk, rep⟩
  have allowed := (observe_whoCan d).mp ok
  obtain ⟨decision, -, only, -⟩ := observe_effect d ok
  have sameProposal : d.proposal.after = d.proposal.before :=
    congrArg (fun a : ChainAcct => Proposal.readBytes a.data) (d.after_of_onlyChanges ok only fun listed =>
      d.apart_of_distinct allowed.accounts.1 allowed.accounts.2 (i := 0) (j := 1) (by decide)
        (List.mem_singleton.mp listed))
  have sameRealm : d.realm.after = d.realm.before :=
    congrArg (fun a : ChainAcct => Realm.readBytes a.data) (d.after_of_onlyChanges ok only fun listed =>
      d.apart_of_distinct allowed.accounts.1 allowed.accounts.2 (i := 2) (j := 1) (by decide)
        (List.mem_singleton.mp listed))
  have keeps := observe_keeps (stateOf d.proposal.before d.decision.before) (ruleOf d.realm.before) d.c.slot
    d.passMarket.before.price d.failMarket.before.price
  refine ⟨sameProposal, sameRealm, sameRealm ▸ ruleOk, ?_⟩
  rw [sameProposal, decision]
  unfold Audit.Observe.next
  rw [state_with _ _ _ keeps.1 keeps.2]
  exact PercGov.observe_rep _ p _ _ _ _ rep ruleOk

end Observe

/-! ### Op 5 -/

section Finalize
variable (d : Audit.Finalize)

theorem finalize_eq : handleFinalize =
    exactly 3 (Handler.entry finalizeHandler getClockSlot PErr.aliased) Err.invalidArgument :=
  funext fun _ => DslEvent.verifiedBody_eq _ _

theorem finalize_member : ((5 : UInt8), exactly 3 (Handler.entry finalizeHandler getClockSlot PErr.aliased)
    Err.invalidArgument) ∈ rows := by
  rw [← finalize_eq]
  exact List.Mem.tail _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.head _)))

/-- What the handler reads. -/
abbrev FRead : Sealed :=
  { first := byteArrayReadU64 d.proposal.old.data 0
    number := d.proposal.before.proposalId
    state := { passed := 0, endSlot := d.proposal.before.votingEndSlot, seen := d.decision.before.seen
               slots := d.decision.before.slots, passLast := d.decision.before.passLast
               passAcc := d.decision.before.passAcc, failLast := d.decision.before.failLast
               failAcc := d.decision.before.failAcc }
    rule := ruleOf d.realm.before }

theorem finalize_read (v : Sealed) : (finalizeHandler d.c.slot).read.eval d.inputs = .ok v ↔
    d.proposal.before.realm = d.realm.key ∧ d.decision.before.proposal = d.proposal.key ∧
    d.proposal.before.passed = 0 ∧ FRead d = v := by
  dsl_unpack finalizeHandler
  exact Iff.rfl

theorem finalize_specs : (∀ p ∈ (finalizeHandler d.c.slot).specs, p.2.Sat d.inputs p.1) ↔
    (d.proposal.writable ∧ IsRecord d.proposal.old d.pid Proposal.size PROP_MAGIC) ∧
    (d.decision.writable ∧ IsRecord d.decision.old d.pid Decision.size DECISION_MAGIC) ∧
    IsRecord d.realm.old d.pid Realm.size REALM_MAGIC := by
  constructor
  · intro all
    have first := (d.sat_record _ _ rfl rfl rfl rfl (by decide)).mp (all _ (List.Mem.head _))
    have second := (d.sat_record _ _ rfl rfl rfl rfl (by decide)).mp (all _ (List.Mem.tail _ (List.Mem.head _)))
    have third := (d.sat_record _ _ rfl rfl rfl rfl (by decide)).mp
      (all _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.head _))))
    exact ⟨⟨first.1 rfl, first.2.2⟩, ⟨second.1 rfl, second.2.2⟩, third.2.2⟩
  · rintro ⟨⟨writable, record⟩, ⟨writable', record'⟩, record''⟩
    exact List.forall_mem_cons.mpr ⟨(d.sat_record _ _ rfl rfl rfl rfl (by decide)).mpr
        ⟨fun _ => writable, nofun, record⟩,
      List.forall_mem_cons.mpr ⟨(d.sat_record _ _ rfl rfl rfl rfl (by decide)).mpr
          ⟨fun _ => writable', nofun, record'⟩,
        List.forall_mem_cons.mpr ⟨(d.sat_record _ _ rfl rfl rfl rfl (by decide)).mpr ⟨nofun, nofun, record''⟩,
          nofun⟩⟩⟩

theorem finalize_meets_iff : d.Meets (finalizeHandler d.c.slot) ↔ d.Allowed := by
  constructor
  · rintro ⟨count, distinct, sat, v, new, read, computed⟩
    obtain ⟨sameRealm, sameProposal, isOpen, rfl⟩ := (finalize_read d v).mp read
    obtain ⟨over, -⟩ := (Proofs.finalize_compute _ _ _ _).mp computed
    obtain ⟨⟨writable, proposal⟩, ⟨writable', decision⟩, realm⟩ := (finalize_specs d).mp sat
    exact ⟨⟨count, distinct⟩, ⟨writable, proposal, sameRealm, isOpen⟩, ⟨writable', decision, sameProposal⟩, realm,
      over⟩
  · rintro ⟨⟨count, distinct⟩, ⟨writable, proposal, sameRealm, isOpen⟩, ⟨writable', decision, sameProposal⟩, realm,
      over⟩
    exact ⟨count, distinct, (finalize_specs d).mpr ⟨⟨writable, proposal⟩, ⟨writable', decision⟩, realm⟩, _, _,
      (finalize_read d _).mpr ⟨sameRealm, sameProposal, isOpen, rfl⟩,
      (Proofs.finalize_compute (FRead d) _ _ _).mpr ⟨over, rfl⟩⟩

theorem finalize_whoCan : Finalize.WhoCan := by
  intro d
  constructor
  · intro ok
    exact (finalize_meets_iff d).mp
      (d.met finalizeHandler dispatch_eq finalize_member (Proofs.finalize_safe _) (Proofs.finalize_bounded _) ok)
  · intro allowed
    exact d.meets finalizeHandler dispatch_eq finalize_member (Proofs.finalize_safe _) (Proofs.finalize_bounded _)
      (fun _ _ _ => rfl) (fun p listed => List.mem_singleton.mp listed ▸ by decide) d.opcode.1
      ((finalize_meets_iff d).mpr allowed)

theorem finalize_wrote (ok : d.ok) : WroteBut d.c d.committed d.pid
    [(d.proposal.key, [(0, withPassed (byteArrayReadU64 d.proposal.old.data 0) d.next.passed)]),
      (d.decision.key, readingWords d.next)] [] ∧ d.calls = [] := by
  have isOpen := ((finalize_whoCan d).mp ok).proposal.2.2.2
  obtain ⟨_, ran⟩ := RanCalling.exactly d.fits (d.ran_routed (Attempt.Routes.of_rows dispatch_eq finalize_member) ok)
  obtain ⟨_, _, same, stack, now, _, none, _, _, _, _, _, _, run, after, calls⟩ := ran
  obtain ⟨_, v, new, _, _, _, read, computed, silent, wrote⟩ := Handler.ran_no_call finalizeHandler
    (Proofs.finalize_safe _) (Proofs.finalize_bounded _) (fun _ _ _ => rfl) d.fits same stack now none run
  obtain ⟨-, -, -, rfl⟩ := (finalize_read d v).mp read
  obtain ⟨-, rfl⟩ := (Proofs.finalize_compute _ _ _ _).mp computed
  rw [← after] at wrote
  have next : d.next = (FRead d).state.decided (FRead d).rule := by
    unfold Audit.Finalize.next
    rw [← state_open _ _ isOpen]
  rw [next]
  exact ⟨.of_agree wrote (fun _ _ => rfl) wrote.slot, calls.symm.trans silent⟩

theorem finalize_effect : Finalize.Effect := by
  intro d ok
  obtain ⟨writes, silent⟩ := finalize_wrote d ok
  have allowed := (finalize_whoCan d).mp ok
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
  · unfold Audit.Finalize.next PercGov.M64.decided
    dsimp only
    split
    · exact .inl rfl
    · exact .inr rfl
  · rcases List.mem_cons.mp listed with rfl | listed
    · exact List.Mem.head _
    cases List.mem_singleton.mp listed
    exact List.Mem.tail _ (List.Mem.head _)

theorem finalize_decides : Finalize.Decides := by
  intro d p ok ⟨ruleOk, rep⟩
  have allowed := (finalize_whoCan d).mp ok
  obtain ⟨proposal, decision, -, -, -, only, -⟩ := finalize_effect d ok
  have sameRealm : d.realm.after = d.realm.before :=
    congrArg (fun a : ChainAcct => Realm.readBytes a.data) (d.after_of_onlyChanges ok only fun listed => by
      rcases List.mem_cons.mp listed with same | listed
      · exact d.apart_of_distinct allowed.accounts.1 allowed.accounts.2 (i := 2) (j := 0) (by decide) same
      · exact d.apart_of_distinct allowed.accounts.1 allowed.accounts.2 (i := 2) (j := 1) (by decide)
          (List.mem_singleton.mp listed))
  have done := PercGov.finalize_decided (stateOf d.proposal.before d.decision.before) (ruleOf d.realm.before)
    d.c.slot allowed.proposal.2.2.2 allowed.over
  obtain ⟨p', decides, stands⟩ := PercGov.finalize_rep _ _ p _ _ rep ruleOk done
  have ends : d.next.endSlot = d.proposal.before.votingEndSlot :=
    (observe_keeps (stateOf d.proposal.before d.decision.before) (ruleOf d.realm.before) _ _ _).2
  refine ⟨p', decides, sameRealm, sameRealm ▸ ruleOk, ?_⟩
  rw [proposal, decision, state_decided _ _ _ ends]
  exact stands

end Finalize

theorem promises : DecidePromises :=
  ⟨observe_whoCan, observe_effect, observe_keeps_rules, finalize_whoCan, finalize_effect, finalize_decides⟩

#eval LeanSVM.Verify.Hygiene.auditNamespace "PercChain.Proofs.Decide."

end PercChain.Proofs.Decide
