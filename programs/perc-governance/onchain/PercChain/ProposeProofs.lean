import LeanSVM.Verify.DslAuto
import LeanSVM.Verify.HandlerMeets
import PercChain.ProposeAudit

/-!
# Proofs of `ProposeAudit.lean`

The lemmas about single bytes of a word (`byte_ext` to `open_target`), `u32_low` and `add_ok` follow the proofs of
the test governance module of percolator-lean (`Percolator/Governance/Proofs/Propose.lean` and `Lock.lean`,
Apache-2.0, Anatoly Yakovenko), and the theorems below have the form of that file.
-/
set_option autoImplicit false

namespace PercChain.Proofs.Propose
open LeanSVM LeanSVM.Verify LeanSVM.Verify.Query LeanSVM.Verify.VerifiedHandler LeanSVM.Verify.VerifiedCpiHandler
open LeanSVM.Verify.DslMultiWrite LeanSVM.Verify.CheckedDispatch LeanSVM.Verify.HandlerContract
open PercChain PercChain.Audit

/-! ### The bytes of the records -/

theorem dispatch_eq : dispatch = dispatchRows rows PErr.badOp :=
  funext fun _ => DslEvent.verifiedBody_eq _ _

/-- The first four bytes are the lower half of the first eight. -/
theorem u32_low (b : ByteArray) (off : Nat) : byteArrayReadU32 b off = (byteArrayReadU64 b off).toUInt32 :=
  (SvmState.u32_or_shl32_toUInt32 _ _).symm

theorem add_ok {a b r : UInt64} (sum : (Scalar.add a b).eval = .ok r) :
    r = a + b ∧ r.toNat = a.toNat + b.toNat := by
  change (if a.toNat + b.toNat < 2 ^ 64 then Except.ok (a + b) else .error Err.arithmeticOverflow) = .ok r at sum
  split at sum
  · next fits =>
    obtain rfl := Except.ok.inj sum
    exact ⟨rfl, MathAuto.toNat_add_eq fits⟩
  · cases sum

/-- Two bytes are equal if their eight bits are. -/
theorem byte_ext {a b : UInt8} (bits : ∀ i ∈ List.range 8, a.toBitVec.getLsbD i = b.toBitVec.getLsbD i) : a = b := by
  apply UInt8.toBitVec_inj.mp
  exact BitVec.eq_of_getLsbD_eq fun i small => bits i (List.mem_range.mpr small)

theorem bit_mod (x : BitVec 64) (i : Nat) (h : i < 64) : (x % 4294967296#64)[i] = (decide (i < 32) && x[i]) := by
  rw [← BitVec.getLsbD_eq_getElem h, ← BitVec.getLsbD_eq_getElem h]
  simp only [BitVec.getLsbD, BitVec.toNat_umod]
  exact Nat.testBit_mod_two_pow x.toNat 32 i

/-- One bit at a time. -/
scoped macro "bits" : tactic => `(tactic| (
  refine byte_ext ?_
  change ∀ i ∈ [0, 1, 2, 3, 4, 5, 6, 7], _
  dsl_each simp [BitVec.getLsbD_of_ge, bit_mod]))

theorem byte4 (b : ByteArray) (off : Nat) :
    byteArrayRead b (off + 4) = (byteArrayReadU64 b off >>> 32).toUInt8 := by
  simp only [byteArrayReadU64, byteArrayReadU32, Nat.add_assoc, Nat.reduceAdd]
  bits

theorem byte5 (b : ByteArray) (off : Nat) :
    byteArrayRead b (off + 5) = (byteArrayReadU64 b off >>> 40).toUInt8 := by
  simp only [byteArrayReadU64, byteArrayReadU32, Nat.add_assoc, Nat.reduceAdd]
  bits

theorem byte6 (b : ByteArray) (off : Nat) :
    byteArrayRead b (off + 6) = (byteArrayReadU64 b off >>> 48).toUInt8 := by
  simp only [byteArrayReadU64, byteArrayReadU32, Nat.add_assoc, Nat.reduceAdd]
  bits

theorem open_magic (a t : UInt8) : (openWord a t).toUInt32 = PROP_MAGIC := by
  apply UInt32.toBitVec_inj.mp
  unfold openWord
  ext i hi
  simp

theorem open_passed (a t : UInt8) : (openWord a t >>> 32).toUInt8 = 0 := by
  unfold openWord
  bits

theorem open_action (a t : UInt8) : (openWord a t >>> 40).toUInt8 = a := by
  unfold openWord
  bits

theorem open_target (a t : UInt8) : (openWord a t >>> 48).toUInt8 = t := by
  unfold openWord
  bits

/-- The words of a new proposal. -/
abbrev proposalWords (a t : UInt8) (realm : Pubkey) (number : UInt64) (target program : Pubkey)
    (value votingEnd : UInt64) : Contract.Words :=
  (Writes.put Proposal.magicOff (openWord a t) <| DslPubkeyQuery.putPubkey Proposal.realmOff realm <|
    Writes.put Proposal.proposalIdOff number <| DslPubkeyQuery.putPubkey Proposal.targetKeyOff target <|
    DslPubkeyQuery.putPubkey Proposal.receiptProgramOff program <| Writes.put Proposal.newValueOff value <|
    Writes.put Proposal.votingEndSlotOff votingEnd <| Writes.put Proposal.snapshotSupplyOff 0 <|
    Writes.put Proposal.yesVotesOff 0 Writes.nil).words

/-- The words of a new decision record. -/
abbrev decisionWords (proposal pass fail : Pubkey) (slot price : UInt64) : Contract.Words :=
  (Writes.put Decision.magicOff DECISION_MAGIC.toUInt64 <| DslPubkeyQuery.putPubkey Decision.proposalOff proposal <|
    Writes.put Decision.seenOff slot <| Writes.put Decision.slotsOff 0 <| Writes.put Decision.passLastOff price <|
    Writes.put Decision.passAccOff 0 <| Writes.put Decision.failLastOff price <|
    Writes.put Decision.failAccOff 0 <| DslPubkeyQuery.putPubkey Decision.passMarketOff pass <|
    DslPubkeyQuery.putPubkey Decision.failMarketOff fail Writes.nil).words

/-- They are all the fields of a proposal. -/
theorem proposal_all (a : ChainAcct) (size : a.data.size = 144) (kind target : UInt8) (realm : Pubkey)
    (number : UInt64) (key program : Pubkey) (value votingEnd : UInt64) :
    Proposal.readBytes (afterWrites a (proposalWords kind target realm number key program value votingEnd)) =
      ⟨PROP_MAGIC, 0, kind, target, realm, number, key, program, value, votingEnd, 0, 0⟩ := by
  change Proposal.readBytes (patch (patch (patch (patch (patch (patch (patch (patch (patch (patch (patch (patch (patch (patch (patch (patch (patch (patch a.data 0 _) 8 _) 16 _) 24 _) 32 _) 40 _) 48 _) 56 _) 64 _) 72 _) 80 _) 88 _) 96 _) 104 _) 112 _) 120 _) 128 _) 136 _) = _
  simp only [Proposal.readBytes, u32_low, byte4 _ 0, byte5 _ 0, byte6 _ 0, Proposal.magicOff,
    Proposal.passedOff, Proposal.actionKindOff, Proposal.targetKindOff, Proposal.realmOff,
    Proposal.proposalIdOff, Proposal.targetKeyOff, Proposal.receiptProgramOff, Proposal.newValueOff,
    Proposal.votingEndSlotOff, Proposal.snapshotSupplyOff, Proposal.yesVotesOff, UInt64.reduceToNat]
  dsl_read_back
  simp only [open_magic, open_passed, open_action, open_target]

/-- They are all the fields of a decision record. -/
theorem decision_all (a : ChainAcct) (size : a.data.size = 152) (proposal pass fail : Pubkey)
    (slot price : UInt64) : Decision.readBytes (afterWrites a (decisionWords proposal pass fail slot price)) =
      ⟨DECISION_MAGIC, proposal, slot, 0, price, 0, price, 0, pass, fail⟩ := by
  change Decision.readBytes (patch (patch (patch (patch (patch (patch (patch (patch (patch (patch (patch (patch (patch (patch (patch (patch (patch (patch (patch a.data 0 _) 8 _) 16 _) 24 _) 32 _) 40 _) 48 _) 56 _) 64 _) 72 _) 80 _) 88 _) 96 _) 104 _) 112 _) 120 _) 128 _) 136 _) 144 _) = _
  simp only [Decision.readBytes, u32_low, Decision.magicOff, Decision.proposalOff, Decision.seenOff,
    Decision.slotsOff, Decision.passLastOff, Decision.passAccOff, Decision.failLastOff, Decision.failAccOff,
    Decision.passMarketOff, Decision.failMarketOff, UInt64.reduceToNat]
  dsl_read_back
  rfl

/-- A new number for the next proposal of a realm. -/
theorem realm_next (d : ByteArray) (size : d.size = 80) (v : UInt64) :
    Realm.readBytes (patch d 40 (u64ToLeBytes v)) = { Realm.readBytes d with nextProposalId := v } := by
  simp only [Realm.readBytes, u32_low, Realm.magicOff, Realm.marginBpsOff, Realm.minSlotsOff, Realm.stepOff,
    Realm.periodSlotsOff, Realm.nextProposalIdOff, Realm.marketProgramOff, UInt64.reduceToNat]
  dsl_read_back

/-- An account of at least 48 bytes, of any owner. -/
theorem least_iff {op : UInt8} {n : Nat} (d : Attempt dispatch op n) (i : Fin n) :
    ({ minSize := 48 } : AccountSpec (Fin n)).Sat d.inputs i ↔ 48 ≤ (d.c.acctOrEmpty (d.key i)).data.size := by
  have small : (d.c.acctOrEmpty (d.key i)).data.size < 2 ^ 64 := by
    have := d.fits.2.1 (d.metas[i.val]'(Nat.lt_of_lt_of_le i.isLt d.enough)) (List.getElem_mem _)
    exact Nat.lt_of_le_of_lt (Nat.le_add_right _ _) this
  have same : (48 : UInt64) ≤ UInt64.ofNat (d.c.acctOrEmpty (d.key i)).data.size ↔
      48 ≤ (d.c.acctOrEmpty (d.key i)).data.size := by
    rw [UInt64.le_iff_toNat_le, UInt64.toNat_ofNat_of_lt' small]
    rfl
  refine ⟨fun sat => same.mp (sat.minSize (show (48 : UInt64) > 0 by decide)), fun size => ?_⟩
  exact {
    writable := nofun
    signer := nofun
    owner := trivial
    minSize := fun _ => same.mpr size
    magic := nofun
    tag := nofun
    lamports := nofun
    exactSize := nofun }

/-! ### The handler -/

theorem propose_safe (now : UInt64) : (proposeHandler now).toUpdateN.Safe := by dsl_safe proposeHandler now
theorem propose_bounded (now : UInt64) : (proposeHandler now).toUpdateN.Bounded := by dsl_bounded proposeHandler now

theorem row_eq : handlePropose =
    exactly 5 (Handler.entry proposeHandler getClockSlot PErr.aliased) Err.invalidArgument :=
  funext fun _ => DslEvent.verifiedBody_eq _ _

theorem member : ((3 : UInt8), exactly 5 (Handler.entry proposeHandler getClockSlot PErr.aliased)
    Err.invalidArgument) ∈ rows := by
  rw [← row_eq]
  exact List.Mem.tail _ (List.Mem.head _)

/-! ### Who can propose -/

theorem specs_iff (d : Audit.Propose) :
    (∀ p ∈ (proposeHandler d.c.slot).specs, p.2.Sat d.inputs p.1) ↔
      (d.realm.writable ∧ IsRecord d.realm.old d.pid Realm.size REALM_MAGIC) ∧
      (d.proposal.writable ∧ d.proposal.signed ∧ IsRecord d.proposal.old d.pid Proposal.size 0) ∧
      (d.decision.writable ∧ d.decision.signed ∧ IsRecord d.decision.old d.pid Decision.size 0) ∧
      48 ≤ d.passMarket.old.data.size ∧ 48 ≤ d.failMarket.old.data.size := by
  constructor
  · intro all
    have first := (d.sat_record _ _ rfl rfl rfl rfl (by decide)).mp (all _ (List.Mem.head _))
    have second := (d.sat_record _ _ rfl rfl rfl rfl (by decide)).mp (all _ (List.Mem.tail _ (List.Mem.head _)))
    have third := (d.sat_record _ _ rfl rfl rfl rfl (by decide)).mp
      (all _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.head _))))
    exact ⟨⟨first.1 rfl, first.2.2⟩, ⟨second.1 rfl, second.2.1 rfl, second.2.2⟩,
      ⟨third.1 rfl, third.2.1 rfl, third.2.2⟩,
      (least_iff d 3).mp (all _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.head _))))),
      (least_iff d 4).mp
        (all _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.tail _ (List.Mem.head _))))))⟩
  · rintro ⟨⟨writable, record⟩, ⟨writable', signed', record'⟩, ⟨writable'', signed'', record''⟩, size, size'⟩
    refine List.forall_mem_cons.mpr ⟨?_, List.forall_mem_cons.mpr ⟨?_, List.forall_mem_cons.mpr ⟨?_,
      List.forall_mem_cons.mpr ⟨(least_iff d 3).mpr size, List.forall_mem_cons.mpr ⟨(least_iff d 4).mpr size',
        nofun⟩⟩⟩⟩⟩
    · exact (d.sat_record _ _ rfl rfl rfl rfl (by decide)).mpr ⟨fun _ => writable, nofun, record⟩
    · exact (d.sat_record _ _ rfl rfl rfl rfl (by decide)).mpr ⟨fun _ => writable', fun _ => signed', record'⟩
    · exact (d.sat_record _ _ rfl rfl rfl rfl (by decide)).mpr ⟨fun _ => writable'', fun _ => signed'', record''⟩

/-- What the handler reads. -/
abbrev Read (d : Audit.Propose) : Proposed :=
  ⟨byteArrayRead d.ix 1, byteArrayRead d.ix 2, byteArrayReadU64 d.ix 3, byteArrayReadPubkey d.ix 11,
    byteArrayReadPubkey d.ix 43, d.realm.key, d.proposal.key, d.passMarket.key, d.failMarket.key,
    d.realm.before.nextProposalId,
    d.realm.before.periodSlots, byteArrayReadU64 d.ix 75⟩

theorem read_iff (d : Audit.Propose) (v : Proposed) : (proposeHandler d.c.slot).read.eval d.inputs = .ok v ↔
    byteArrayRead d.ix 1 ≤ MAX_KIND ∧ byteArrayReadU64 d.ix 75 ≤ PercGov.CAP64 ∧
      d.realm.before.marginBps ≤ 10000 ∧ d.realm.before.step ≤ PercGov.CAP64 ∧
      d.realm.before.periodSlots ≤ PercGov.CAP64 ∧
      (d.passMarket.old.owner = d.realm.before.marketProgram ∧ d.passMarket.before.magic = MARKET_MAGIC ∧
        d.passMarket.before.side = PASS_SIDE ∧ d.passMarket.before.proposal = d.proposal.key) ∧
      (d.failMarket.old.owner = d.realm.before.marketProgram ∧ d.failMarket.before.magic = MARKET_MAGIC ∧
        d.failMarket.before.side = FAIL_SIDE ∧ d.failMarket.before.proposal = d.proposal.key) ∧ Read d = v := by
  dsl_unpack proposeHandler
  constructor
  · rintro ⟨_, ⟨⟩, kind, price, margin, step, period, o, m, s, n, o', m', s', n', _, ⟨⟩, _, ⟨⟩, _, ⟨⟩, same⟩
    exact ⟨kind, price, margin, step, period, ⟨o, m, s, n⟩, ⟨o', m', s', n'⟩, same⟩
  · rintro ⟨kind, price, margin, step, period, ⟨o, m, s, n⟩, ⟨o', m', s', n'⟩, same⟩
    exact ⟨_, rfl, kind, price, margin, step, period, o, m, s, n, o', m', s', n', _, rfl, _, rfl, _, rfl, same⟩

theorem compute_iff (d : Audit.Propose) (new : Opened) :
    ((proposeHandler d.c.slot).compute (Read d) d.c.slot).eval = .ok new ↔
      (d.c.slot.toNat + d.realm.before.periodSlots.toNat < 2 ^ 64 ∧
        d.realm.before.nextProposalId.toNat + 1 < 2 ^ 64) ∧
      ⟨d.c.slot + d.realm.before.periodSlots, d.realm.before.nextProposalId + 1⟩ = new := by
  dsl_unpack proposeHandler
  constructor
  · rintro ⟨_, ends, _, next, rfl⟩
    obtain ⟨rfl, endFits⟩ := add_ok ends
    obtain ⟨rfl, nextFits⟩ := add_ok next
    exact ⟨⟨endFits ▸ UInt64.toNat_lt _, nextFits ▸ UInt64.toNat_lt _⟩, rfl⟩
  · rintro ⟨⟨endFits, nextFits⟩, rfl⟩
    exact ⟨_, ite_eq_left endFits, _, ite_eq_left nextFits, rfl⟩

/-- The conditions, for a call that has the data. -/
theorem meets_iff (d : Audit.Propose) (long : 83 ≤ d.ix.size) : d.Meets (proposeHandler d.c.slot) ↔ d.Allowed := by
  constructor
  · rintro ⟨count, distinct, sat, v, new, read, computed⟩
    obtain ⟨kind, price, margin, step, period, ⟨o, m, s, n⟩, ⟨o', m', s', n'⟩, rfl⟩ := (read_iff d v).mp read
    obtain ⟨fits, -⟩ := (compute_iff d new).mp computed
    obtain ⟨realm, ⟨writable, signed, record⟩, ⟨writable', signed', record'⟩, size, size'⟩ := (specs_iff d).mp sat
    exact ⟨⟨count, distinct⟩, ⟨long, kind, price⟩, realm, ⟨margin, step, period⟩, ⟨signed, writable, record⟩,
      ⟨signed', writable', record'⟩, ⟨size, o, m, s, n⟩, ⟨size', o', m', s', n'⟩, fits⟩
  · rintro ⟨⟨count, distinct⟩, ⟨_, kind, price⟩, realm, ⟨margin, step, period⟩, ⟨signed, writable, record⟩,
      ⟨signed', writable', record'⟩, ⟨size, o, m, s, n⟩, ⟨size', o', m', s', n'⟩, fits⟩
    exact ⟨count, distinct, (specs_iff d).mpr ⟨realm, ⟨writable, signed, record⟩, ⟨writable', signed', record'⟩,
        size, size'⟩, _, _,
      (read_iff d _).mpr ⟨kind, price, margin, step, period, ⟨o, m, s, n⟩, ⟨o', m', s', n'⟩, rfl⟩,
      (compute_iff d _).mpr ⟨fits, rfl⟩⟩

/-- What a successful call wrote. -/
theorem wrote (d : Audit.Propose) (ok : d.ok) : 83 ≤ d.ix.size ∧
    WroteBut d.c d.committed d.pid
      [(d.realm.key, [(40, d.realm.before.nextProposalId + 1)]),
        (d.proposal.key, proposalWords (byteArrayRead d.ix 1) (byteArrayRead d.ix 2) d.realm.key
          d.realm.before.nextProposalId (byteArrayReadPubkey d.ix 11) (byteArrayReadPubkey d.ix 43)
          (byteArrayReadU64 d.ix 3) (d.c.slot + d.realm.before.periodSlots)),
        (d.decision.key, decisionWords d.proposal.key d.passMarket.key d.failMarket.key d.c.slot
          (byteArrayReadU64 d.ix 75))] [] ∧
    d.calls = [] := by
  obtain ⟨_, ran⟩ := RanCalling.exactly d.fits (d.ran_routed (Attempt.Routes.of_rows dispatch_eq member) ok)
  obtain ⟨_, _, same, stack, now, _, none, _, _, _, _, _, _, run, after, calls⟩ := ran
  obtain ⟨_, v, new, long, _, _, read, computed, silent, wrote⟩ := Handler.ran_no_call proposeHandler
    (propose_safe _) (propose_bounded _) (fun _ _ _ => rfl) d.fits same stack now none run
  obtain ⟨-, -, -, -, -, -, -, rfl⟩ := (read_iff d v).mp read
  obtain ⟨-, rfl⟩ := (compute_iff d new).mp computed
  rw [← after] at wrote
  exact ⟨long, .of_agree wrote (fun _ _ => rfl) wrote.slot, calls.symm.trans silent⟩

theorem whoCan : Propose.WhoCan := by
  intro d
  constructor
  · intro ok
    exact (meets_iff d (wrote d ok).1).mp
      (d.met proposeHandler dispatch_eq member (propose_safe _) (propose_bounded _) ok)
  · intro allowed
    refine d.meets proposeHandler dispatch_eq member (propose_safe _) (propose_bounded _) (fun _ _ _ => rfl)
      (fun p listed => ?_) allowed.data.1 ((meets_iff d allowed.data.1).mpr allowed)
    rcases List.mem_cons.mp listed with rfl | listed
    · decide
    rcases List.mem_cons.mp listed with rfl | listed
    · decide
    exact List.mem_singleton.mp listed ▸ by decide

theorem effect : Propose.Effect := by
  intro d ok
  obtain ⟨-, writes, silent⟩ := wrote d ok
  have allowed := (whoCan d).mp ok
  have realmLive := allowed.realm.2.1
  have live := allowed.proposal.2.2.1
  have live' := allowed.decision.2.2.1
  have proposal := d.newData ok writes (List.Mem.tail _ (List.Mem.head _)) nofun live Proposal.readBytes
  have decision := d.newData ok writes (List.Mem.tail _ (List.Mem.tail _ (List.Mem.head _))) nofun live'
    Decision.readBytes
  have realm := d.newData ok writes (List.Mem.head _) nofun realmLive Realm.readBytes
  refine ⟨?_, ?_, ?_, d.onlyData ok writes (List.Mem.tail _ (List.Mem.head _)) nofun live _,
    d.onlyData ok writes (List.Mem.tail _ (List.Mem.tail _ (List.Mem.head _))) nofun live' _,
    d.onlyData ok writes (List.Mem.head _) nofun realmLive _, d.onlyChanges writes (fun p listed => ?_) nofun, silent⟩
  · exact (congrArg (fun a : ChainAcct => Proposal.readBytes a.data) proposal).trans
      (proposal_all d.proposal.old allowed.proposal.2.2.2.2.1 (byteArrayRead d.ix 1) (byteArrayRead d.ix 2)
        d.realm.key d.realm.before.nextProposalId (byteArrayReadPubkey d.ix 11) (byteArrayReadPubkey d.ix 43)
        (byteArrayReadU64 d.ix 3) (d.c.slot + d.realm.before.periodSlots))
  · exact (congrArg (fun a : ChainAcct => Decision.readBytes a.data) decision).trans
      (decision_all d.decision.old allowed.decision.2.2.2.2.1 d.proposal.key d.passMarket.key d.failMarket.key
        d.c.slot (byteArrayReadU64 d.ix 75))
  · exact (congrArg (fun a : ChainAcct => Realm.readBytes a.data) realm).trans
      (realm_next d.realm.old.data allowed.realm.2.2.2.1 (d.realm.before.nextProposalId + 1))
  · rcases List.mem_cons.mp listed with rfl | listed
    · exact List.Mem.head _
    rcases List.mem_cons.mp listed with rfl | listed
    · exact List.Mem.tail _ (List.Mem.head _)
    cases List.mem_singleton.mp listed
    exact List.Mem.tail _ (List.Mem.tail _ (List.Mem.head _))

/-! ### The link to the rules -/

theorem stands : Propose.Stands := by
  intro d ok
  have allowed := (whoCan d).mp ok
  obtain ⟨proposal, decision, realm, -⟩ := effect d ok
  obtain ⟨margin, step, period⟩ := allowed.rule
  refine ⟨?_, fun target => ?_⟩
  · rw [realm]
    exact ⟨UInt64.le_iff_toNat_le.mp margin, UInt64.le_iff_toNat_le.mp step⟩
  · rw [proposal, decision]
    exact PercGov.open_rep _ _ target _ d.c.slot d.realm.before.periodSlots (byteArrayReadU64 d.ix 75)
      allowed.fits.1 (UInt64.le_iff_toNat_le.mp period) (UInt64.le_iff_toNat_le.mp allowed.data.2.2)

theorem promises : ProposePromises := ⟨whoCan, effect, stands⟩

#eval LeanSVM.Verify.Hygiene.auditNamespace "PercChain.Proofs.Propose."

end PercChain.Proofs.Propose
