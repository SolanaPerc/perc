import LeanSVM.Verify.DslAuto
import LeanSVM.Verify.HandlerMeets
import PercChain.OpenRealmAudit
import PercChain.ProposeProofs

/-!
# Proofs of `OpenRealmAudit.lean`
-/
set_option autoImplicit false

namespace PercChain.Proofs.OpenRealm
open LeanSVM LeanSVM.Verify LeanSVM.Verify.Query LeanSVM.Verify.VerifiedHandler LeanSVM.Verify.VerifiedCpiHandler
open LeanSVM.Verify.DslMultiWrite LeanSVM.Verify.CheckedDispatch LeanSVM.Verify.HandlerContract
open PercChain PercChain.Audit
open PercChain.Proofs.Propose (u32_low dispatch_eq)

/-- The words of a new realm. -/
abbrev realmWords (margin minimum step period : UInt64) (markets : Pubkey) : Contract.Words :=
  (Writes.put Realm.magicOff REALM_MAGIC.toUInt64 <| Writes.put Realm.marginBpsOff margin <|
    Writes.put Realm.minSlotsOff minimum <| Writes.put Realm.stepOff step <|
    Writes.put Realm.periodSlotsOff period <| Writes.put Realm.nextProposalIdOff 0 <|
    DslPubkeyQuery.putPubkey Realm.marketProgramOff markets Writes.nil).words

/-- They are all the fields of a realm. -/
theorem realm_all (a : ChainAcct) (size : a.data.size = 80) (margin minimum step period : UInt64)
    (markets : Pubkey) : Realm.readBytes (afterWrites a (realmWords margin minimum step period markets)) =
      ⟨REALM_MAGIC, margin, minimum, step, period, 0, markets⟩ := by
  change Realm.readBytes (patch (patch (patch (patch (patch (patch (patch (patch (patch (patch a.data 0 _) 8 _) 16 _) 24 _) 32 _) 40 _) 48 _) 56 _) 64 _) 72 _) = _
  simp only [Realm.readBytes, u32_low, Realm.magicOff, Realm.marginBpsOff, Realm.minSlotsOff, Realm.stepOff,
    Realm.periodSlotsOff, Realm.nextProposalIdOff, Realm.marketProgramOff, UInt64.reduceToNat]
  dsl_read_back
  rfl

theorem open_safe (now : UInt64) : (openRealmHandler now).toUpdateN.Safe := by dsl_safe openRealmHandler now
theorem open_bounded (now : UInt64) : (openRealmHandler now).toUpdateN.Bounded := by
  dsl_bounded openRealmHandler now

theorem row_eq : handleOpenRealm =
    exactly 2 (Handler.entry openRealmHandler getClockSlot PErr.aliased) Err.invalidArgument :=
  funext fun _ => DslEvent.verifiedBody_eq _ _

theorem member : ((0 : UInt8), exactly 2 (Handler.entry openRealmHandler getClockSlot PErr.aliased)
    Err.invalidArgument) ∈ rows := by
  rw [← row_eq]
  exact List.Mem.head _

theorem specs_iff (d : Audit.OpenRealm) :
    (∀ p ∈ (openRealmHandler d.c.slot).specs, p.2.Sat d.inputs p.1) ↔
      d.realm.writable ∧ d.realm.signed ∧ IsRecord d.realm.old d.pid Realm.size 0 := by
  constructor
  · intro all
    have first := (d.sat_record _ _ rfl rfl rfl rfl (by decide)).mp (all _ (List.Mem.head _))
    exact ⟨first.1 rfl, first.2.1 rfl, first.2.2⟩
  · rintro ⟨writable, signed, record⟩
    exact List.forall_mem_cons.mpr ⟨(d.sat_record _ _ rfl rfl rfl rfl (by decide)).mpr
        ⟨fun _ => writable, fun _ => signed, record⟩,
      List.forall_mem_cons.mpr ⟨(d.sat_plain _ _ rfl rfl rfl rfl rfl).mpr ⟨nofun, nofun⟩, nofun⟩⟩

/-- What the handler reads. -/
abbrev Read (d : Audit.OpenRealm) : Terms :=
  ⟨byteArrayReadU64 d.ix 1, byteArrayReadU64 d.ix 9, byteArrayReadU64 d.ix 17, byteArrayReadU64 d.ix 25,
    d.marketProgram.key⟩

theorem read_iff (d : Audit.OpenRealm) (v : Terms) : (openRealmHandler d.c.slot).read.eval d.inputs = .ok v ↔
    byteArrayReadU64 d.ix 1 ≤ 10000 ∧ byteArrayReadU64 d.ix 17 ≤ PercGov.CAP64 ∧
      byteArrayReadU64 d.ix 25 > 0 ∧ byteArrayReadU64 d.ix 25 ≤ PercGov.CAP64 ∧
      byteArrayReadU64 d.ix 9 ≤ byteArrayReadU64 d.ix 25 ∧ Read d = v := by
  dsl_unpack openRealmHandler
  exact Iff.rfl

theorem meets_iff (d : Audit.OpenRealm) (long : 33 ≤ d.ix.size) :
    d.Meets (openRealmHandler d.c.slot) ↔ d.Allowed := by
  constructor
  · rintro ⟨count, distinct, sat, v, new, read, -⟩
    obtain ⟨margin, step, some_, short, least, -⟩ := (read_iff d v).mp read
    obtain ⟨writable, signed, record⟩ := (specs_iff d).mp sat
    exact ⟨⟨count, distinct⟩, long, ⟨margin, step, some_, short, least⟩, ⟨signed, writable, record⟩⟩
  · rintro ⟨⟨count, distinct⟩, _, ⟨margin, step, some_, short, least⟩, ⟨signed, writable, record⟩⟩
    exact ⟨count, distinct, (specs_iff d).mpr ⟨writable, signed, record⟩, _, (),
      (read_iff d _).mpr ⟨margin, step, some_, short, least, rfl⟩, rfl⟩

/-- What a successful call wrote. -/
theorem wrote (d : Audit.OpenRealm) (ok : d.ok) : 33 ≤ d.ix.size ∧
    WroteBut d.c d.committed d.pid
      [(d.realm.key, realmWords (byteArrayReadU64 d.ix 1) (byteArrayReadU64 d.ix 9) (byteArrayReadU64 d.ix 17)
        (byteArrayReadU64 d.ix 25) d.marketProgram.key)] [] ∧
    d.calls = [] := by
  obtain ⟨_, ran⟩ := RanCalling.exactly d.fits (d.ran_routed (Attempt.Routes.of_rows dispatch_eq member) ok)
  obtain ⟨_, _, same, stack, now, _, none, _, _, _, _, _, _, run, after, calls⟩ := ran
  obtain ⟨_, v, new, long, _, _, read, computed, silent, wrote⟩ := Handler.ran_no_call openRealmHandler
    (open_safe _) (open_bounded _) (fun _ _ _ => rfl) d.fits same stack now none run
  obtain ⟨-, -, -, -, -, rfl⟩ := (read_iff d v).mp read
  rw [← after] at wrote
  exact ⟨long, .of_agree wrote (fun _ _ => rfl) wrote.slot, calls.symm.trans silent⟩

theorem whoCan : OpenRealm.WhoCan := by
  intro d
  constructor
  · intro ok
    exact (meets_iff d (wrote d ok).1).mp
      (d.met openRealmHandler dispatch_eq member (open_safe _) (open_bounded _) ok)
  · intro allowed
    exact d.meets openRealmHandler dispatch_eq member (open_safe _) (open_bounded _) (fun _ _ _ => rfl) nofun
      allowed.data ((meets_iff d allowed.data).mpr allowed)

theorem effect : OpenRealm.Effect := by
  intro d ok
  obtain ⟨-, writes, silent⟩ := wrote d ok
  have allowed := (whoCan d).mp ok
  have live := allowed.realm.2.2.1
  have realm := d.newData ok writes (List.Mem.head _) nofun live Realm.readBytes
  refine ⟨?_, d.onlyData ok writes (List.Mem.head _) nofun live _,
    d.onlyChanges writes (fun p listed => ?_) nofun, silent⟩
  · exact (congrArg (fun a : ChainAcct => Realm.readBytes a.data) realm).trans
      (realm_all d.realm.old allowed.realm.2.2.2.2.1 (byteArrayReadU64 d.ix 1) (byteArrayReadU64 d.ix 9)
        (byteArrayReadU64 d.ix 17) (byteArrayReadU64 d.ix 25) d.marketProgram.key)
  · cases List.mem_singleton.mp listed
    exact List.Mem.head _

theorem inRange : OpenRealm.InRange := by
  intro d ok
  obtain ⟨margin, step, -, short, -⟩ := ((whoCan d).mp ok).rule
  rw [(effect d ok).1]
  exact ⟨⟨UInt64.le_iff_toNat_le.mp margin, UInt64.le_iff_toNat_le.mp step⟩, UInt64.le_iff_toNat_le.mp short⟩

theorem promises : OpenRealmPromises := ⟨whoCan, effect, inRange⟩

#eval LeanSVM.Verify.Hygiene.auditNamespace "PercChain.Proofs.OpenRealm."

end PercChain.Proofs.OpenRealm
