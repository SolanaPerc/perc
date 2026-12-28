import PercChain.HistoryAudit
import PercChain.OpenRealmProofs
import PercChain.DecideProofs

/-!
# Proofs of `HistoryAudit.lean`

`described` and `written` follow percolator-lean's `Percolator/Governance/Proofs/HistoryStep.lean` (Apache-2.0,
Anatoly Yakovenko). `Rel` says what one call of the program can do to the bytes of one of its accounts.
-/
set_option autoImplicit false

namespace PercChain.Proofs.History
open LeanSVM LeanSVM.Verify LeanSVM.Verify.CheckedDispatch
open PercChain PercChain.Audit
open PercChain.Proofs.Propose (dispatch_eq)

/-! ### Every call -/

theorem described : EveryCallIsDescribed := by
  intro dep c c' ms signers data calls program step
  cases step with
  | @ours _ _ _ _ cpi linked returns post policy _ bounds unlinked run recorded accepted =>
    rw [program] at run
    have ran : RanCalling (dispatchRows rows PErr.badOp) c ms signers data dep.progId (commitIx c ms signers post)
        calls := by
      rw [← dispatch_eq]
      exact ⟨{ serializeTxWithCpi c ms signers data dep.progId cpi with
          linkedCalleeProgs := linked, cpiReturnDataHandler := returns }, post,
        rfl, rfl, rfl, rfl, rfl, rfl, rfl, rfl, rfl, policy, unlinked, run, rfl, recorded⟩
    obtain ⟨long, handler, member, done⟩ := RanCalling.row bounds ran (by decide)
    have go (op : UInt8) (n : Nat) (one : Ptr → SolanaM Unit) (byte : byteArrayRead data 0 = op)
        (exact_ : RanCalling (CheckedDispatch.exactly n one Err.invalidArgument) c ms signers data dep.progId
          (commitIx c ms signers post) calls) (small : n < 2 ^ 64) :
        ∃ d : Attempt dispatch op n, Ran d dep c (.ours ms signers data calls) (commitIx c ms signers post) := by
      obtain ⟨count, -⟩ := RanCalling.exactly bounds exact_ small
      let d : Attempt dispatch op n :=
        { c := c, pid := dep.progId, sg := signers, ix := data, metas := ms, cpi := cpi, linked := linked,
          returns := returns, enough := Nat.le_of_eq count.symm, fits := bounds, opcode := ⟨long, byte⟩,
          policy := policy, unlinked := unlinked }
      have done : dispatch ACC_MEM_LO d.start = .ok () post := run
      refine ⟨d, ⟨post, run, accepted⟩, rfl, rfl, ?_, ?_⟩
      · unfold Attempt.committed
        rw [d.result_of_run done accepted]
      · unfold Attempt.calls
        rw [d.result_of_run done accepted]
        exact congrArg _ recorded.symm
    simp only [rows, List.mem_cons, Prod.mk.injEq, List.not_mem_nil, or_false] at member
    rcases member with ⟨h, rfl⟩ | ⟨h, rfl⟩ | ⟨h, rfl⟩ | ⟨h, rfl⟩
    · rw [PercChain.Proofs.OpenRealm.row_eq] at done
      obtain ⟨d, is⟩ := go 0 _ _ h done (by decide)
      exact .inl ⟨d, is⟩
    · rw [PercChain.Proofs.Propose.row_eq] at done
      obtain ⟨d, is⟩ := go 3 _ _ h done (by decide)
      exact .inr (.inl ⟨d, is⟩)
    · rw [PercChain.Proofs.Decide.observe_eq] at done
      obtain ⟨d, is⟩ := go 4 _ _ h done (by decide)
      exact .inr (.inr (.inl ⟨d, is⟩))
    · rw [PercChain.Proofs.Decide.finalize_eq] at done
      obtain ⟨d, is⟩ := go 5 _ _ h done (by decide)
      exact .inr (.inr (.inr ⟨d, is⟩))

/-! ### What one call does to one account -/

/-- What a call of the program can do to the bytes `d` of one of its accounts: nothing; fill an unused account; give
a realm its next number; write readings into a decision record; decide an open proposal. -/
def Rel (d d' : ByteArray) : Prop :=
  d' = d ∨ byteArrayReadU32 d 0 = 0 ∨ (d.size = 80 ∧ SameRule d d') ∨
  (d.size = 152 ∧ ∃ o, Decision.readBytes d' = withReadings (Decision.readBytes d) o) ∨
  (d.size = 144 ∧ (Proposal.readBytes d).passed = 0 ∧
    ∃ x, Proposal.readBytes d' = { Proposal.readBytes d with passed := x })

/-- Every account of the program with lamports is there afterwards, with lamports and of the same size, and `Rel`
relates its bytes. -/
def Touched (pid : Pubkey) (c c' : Chain) : Prop :=
  ∀ k a, c.accts k = some a → a.owner = pid → a.lamports ≠ 0 →
    ∃ a', c'.accts k = some a' ∧ a'.owner = pid ∧ a'.lamports ≠ 0 ∧ a'.data.size = a.data.size ∧ Rel a.data a'.data

theorem accts_of_live {c : Chain} {k : Pubkey} (live : (c.acctOrEmpty k).lamports ≠ 0) :
    c.accts k = some (c.acctOrEmpty k) := by
  cases get : c.accts k with
  | none => exact absurd (by simp [Chain.acctOrEmpty, get]) live
  | some a => simp only [Chain.acctOrEmpty, get]

section Attempt
variable {op : UInt8} {n : Nat} {d : Attempt dispatch op n}

/-- An account of which only the data changes, right after the instruction. -/
theorem written (ok : d.ok) {R : Type} {read : ByteArray → R} {i : Fin n}
    (only : (d.account i read).OnlyDataChanges) :
    d.committed.acctOrEmpty (d.key i) =
      { d.c.acctOrEmpty (d.key i) with data := (d.after.acctOrEmpty (d.key i)).data } := by
  have live : (d.after.acctOrEmpty (d.key i)).lamports ≠ 0 := by
    have same := congrArg ChainAcct.lamports only.2.1
    exact fun zero => only.1 (same.symm.trans zero)
  rw [← d.after_survivor ok live]
  exact only.2.1

theorem untouched {keys : List Pubkey} (only : d.OnlyChanges keys) {k : Pubkey} {a : ChainAcct}
    (get : d.c.accts k = some a) (live : a.lamports ≠ 0) (out : k ∉ keys) :
    ∃ a', d.committed.accts k = some a' ∧ a'.owner = a.owner ∧ a'.lamports ≠ 0 ∧ a'.data.size = a.data.size ∧
      Rel a.data a'.data := by
  have here : d.c.acctOrEmpty k = a := by simp only [Chain.acctOrEmpty, get]
  have same := only k out
  rw [here] at same
  have there := accts_of_live (c := d.committed) (k := k) (by rw [same]; exact live)
  rw [same] at there
  exact ⟨a, there, rfl, live, rfl, .inl rfl⟩

theorem touched (ok : d.ok) {R : Type} {read : ByteArray → R} {i : Fin n}
    (only : (d.account i read).OnlyDataChanges) {a : ChainAcct} (get : d.c.accts (d.key i) = some a)
    (rel : Rel (d.c.acctOrEmpty (d.key i)).data (d.after.acctOrEmpty (d.key i)).data) :
    ∃ a', d.committed.accts (d.key i) = some a' ∧ a'.owner = a.owner ∧ a'.lamports ≠ 0 ∧
      a'.data.size = a.data.size ∧ Rel a.data a'.data := by
  have here : d.c.acctOrEmpty (d.key i) = a := by simp only [Chain.acctOrEmpty, get]
  have now := written ok only
  have live : (d.c.acctOrEmpty (d.key i)).lamports ≠ 0 := only.1
  have size : (d.after.acctOrEmpty (d.key i)).data.size = (d.c.acctOrEmpty (d.key i)).data.size := only.2.2
  rw [here] at now rel live size
  have there := accts_of_live (c := d.committed) (k := d.key i) (by rw [now]; exact live)
  rw [now] at there
  exact ⟨_, there, rfl, live, size, rel⟩

end Attempt

theorem sameRule_of {R R' : Realm} {x : UInt64} (h : R' = { R with nextProposalId := x }) :
    R' = { R with nextProposalId := R'.nextProposalId } := by
  subst h
  rfl

theorem continues_of {P P' : Proposal} {x : UInt8} (h : P' = { P with passed := x }) :
    P' = { P with passed := P'.passed } := by
  subst h
  rfl

/-! ### The four instructions -/

theorem openRealm_touch (d : Audit.OpenRealm) (ok : d.ok) : Touched d.pid d.c d.committed := by
  intro k a get own live
  obtain ⟨-, onlyData, only, -⟩ := PercChain.Proofs.OpenRealm.effect d ok
  have allowed := (PercChain.Proofs.OpenRealm.whoCan d).mp ok
  by_cases h : k ∈ [d.realm.key]
  · obtain rfl := List.mem_singleton.mp h
    obtain ⟨a', g, o, l, s, r⟩ := touched ok onlyData get (.inr (.inl allowed.realm.2.2.2.2.2))
    exact ⟨a', g, o.trans own, l, s, r⟩
  · obtain ⟨a', g, o, l, s, r⟩ := untouched only get live h
    exact ⟨a', g, o.trans own, l, s, r⟩

theorem propose_touch (d : Audit.Propose) (ok : d.ok) : Touched d.pid d.c d.committed := by
  intro k a get own live
  obtain ⟨-, -, realm, onlyProposal, onlyDecision, onlyRealm, only, -⟩ := PercChain.Proofs.Propose.effect d ok
  have allowed := (PercChain.Proofs.Propose.whoCan d).mp ok
  by_cases h : k ∈ [d.realm.key, d.proposal.key, d.decision.key]
  · rcases List.mem_cons.mp h with rfl | h
    · obtain ⟨a', g, o, l, s, r⟩ := touched ok onlyRealm get
        (.inr (.inr (.inl ⟨allowed.realm.2.2.2.1, sameRule_of realm⟩)))
      exact ⟨a', g, o.trans own, l, s, r⟩
    rcases List.mem_cons.mp h with rfl | h
    · obtain ⟨a', g, o, l, s, r⟩ := touched ok onlyProposal get (.inr (.inl allowed.proposal.2.2.2.2.2))
      exact ⟨a', g, o.trans own, l, s, r⟩
    obtain rfl := List.mem_singleton.mp h
    obtain ⟨a', g, o, l, s, r⟩ := touched ok onlyDecision get (.inr (.inl allowed.decision.2.2.2.2.2))
    exact ⟨a', g, o.trans own, l, s, r⟩
  · obtain ⟨a', g, o, l, s, r⟩ := untouched only get live h
    exact ⟨a', g, o.trans own, l, s, r⟩

theorem observe_touch (d : Audit.Observe) (ok : d.ok) : Touched d.pid d.c d.committed := by
  intro k a get own live
  obtain ⟨decision, onlyData, only, -⟩ := PercChain.Proofs.Decide.observe_effect d ok
  have allowed := (PercChain.Proofs.Decide.observe_whoCan d).mp ok
  by_cases h : k ∈ [d.decision.key]
  · obtain rfl := List.mem_singleton.mp h
    obtain ⟨a', g, o, l, s, r⟩ := touched ok onlyData get
      (.inr (.inr (.inr (.inl ⟨allowed.decision.2.1.2.2.1, d.next, decision⟩))))
    exact ⟨a', g, o.trans own, l, s, r⟩
  · obtain ⟨a', g, o, l, s, r⟩ := untouched only get live h
    exact ⟨a', g, o.trans own, l, s, r⟩

theorem finalize_touch (d : Audit.Finalize) (ok : d.ok) : Touched d.pid d.c d.committed := by
  intro k a get own live
  obtain ⟨proposal, decision, -, onlyProposal, onlyDecision, only, -⟩ := PercChain.Proofs.Decide.finalize_effect d ok
  have allowed := (PercChain.Proofs.Decide.finalize_whoCan d).mp ok
  by_cases h : k ∈ [d.proposal.key, d.decision.key]
  · rcases List.mem_cons.mp h with rfl | h
    · obtain ⟨a', g, o, l, s, r⟩ := touched ok onlyProposal get
        (.inr (.inr (.inr (.inr ⟨allowed.proposal.2.1.2.2.1, allowed.proposal.2.2.2, d.next.passed, proposal⟩))))
      exact ⟨a', g, o.trans own, l, s, r⟩
    obtain rfl := List.mem_singleton.mp h
    obtain ⟨a', g, o, l, s, r⟩ := touched ok onlyDecision get
      (.inr (.inr (.inr (.inl ⟨allowed.decision.2.1.2.2.1, d.next, decision⟩))))
    exact ⟨a', g, o.trans own, l, s, r⟩
  · obtain ⟨a', g, o, l, s, r⟩ := untouched only get live h
    exact ⟨a', g, o.trans own, l, s, r⟩

/-- Any call of the program. -/
theorem ours_touch {dep : Deployment} {c c' : Chain} {ms : List TxAccMeta} {signers : List Pubkey}
    {data : ByteArray} {calls : List CpiCall} (program : dep.entrypoint = dispatch)
    (step : EntryStep dep c (.ours ms signers data calls) c') : Touched dep.progId c c' := by
  rcases described dep c c' ms signers data calls program step with
    ⟨d, ok, pid, rfl, rfl, -⟩ | ⟨d, ok, pid, rfl, rfl, -⟩ | ⟨d, ok, pid, rfl, rfl, -⟩ | ⟨d, ok, pid, rfl, rfl, -⟩
  · exact pid ▸ openRealm_touch d ok
  · exact pid ▸ propose_touch d ok
  · exact pid ▸ observe_touch d ok
  · exact pid ▸ finalize_touch d ok

/-! ### The three kinds of records -/

variable {pid : Pubkey} {c c' : Chain}

theorem realm_keeps (t : Touched pid c c') : Stays pid IsRealmData SameRule c c' := by
  intro k a get own live ⟨size, magic⟩
  obtain ⟨a', get', own', live', size', rel⟩ := t k a get own live
  refine ⟨a', get', own', live', ?_⟩
  rcases rel with same | unused | ⟨-, rule⟩ | ⟨wrong, -⟩ | ⟨wrong, -⟩
  · rw [same]
    exact ⟨⟨size, magic⟩, rfl⟩
  · exact absurd (magic.symm.trans unused) (by decide)
  · exact ⟨⟨size'.trans size, (congrArg Realm.magic rule).trans magic⟩, rule⟩
  · exact absurd (size.symm.trans wrong) (by decide)
  · exact absurd (size.symm.trans wrong) (by decide)

theorem proposal_keeps (t : Touched pid c c') : Stays pid IsProposalData Continues c c' := by
  intro k a get own live ⟨size, magic⟩
  obtain ⟨a', get', own', live', size', rel⟩ := t k a get own live
  refine ⟨a', get', own', live', ?_⟩
  rcases rel with same | unused | ⟨wrong, -⟩ | ⟨wrong, -⟩ | ⟨-, zero, x, decided⟩
  · rw [same]
    exact ⟨⟨size, magic⟩, rfl, fun _ => rfl⟩
  · exact absurd (magic.symm.trans unused) (by decide)
  · exact absurd (size.symm.trans wrong) (by decide)
  · exact absurd (size.symm.trans wrong) (by decide)
  · exact ⟨⟨size'.trans size, (congrArg Proposal.magic decided).trans magic⟩, continues_of decided,
      fun open_ => absurd zero open_⟩

theorem decision_keeps (t : Touched pid c c') : Stays pid IsDecisionData SameMarkets c c' := by
  intro k a get own live ⟨size, magic⟩
  obtain ⟨a', get', own', live', size', rel⟩ := t k a get own live
  refine ⟨a', get', own', live', ?_⟩
  rcases rel with same | unused | ⟨wrong, -⟩ | ⟨-, o, read⟩ | ⟨wrong, -⟩
  · rw [same]
    exact ⟨⟨size, magic⟩, rfl, rfl, rfl⟩
  · exact absurd (magic.symm.trans unused) (by decide)
  · exact absurd (size.symm.trans wrong) (by decide)
  · have proposal : (Decision.readBytes a'.data).proposal = (Decision.readBytes a.data).proposal := by rw [read]; rfl
    have pass : (Decision.readBytes a'.data).passMarket = (Decision.readBytes a.data).passMarket := by rw [read]; rfl
    have fail : (Decision.readBytes a'.data).failMarket = (Decision.readBytes a.data).failMarket := by rw [read]; rfl
    exact ⟨⟨size'.trans size, (congrArg Decision.magic read).trans magic⟩, proposal, pass, fail⟩
  · exact absurd (size.symm.trans wrong) (by decide)

/-! ### Any history -/

theorem theRuleNeverChanges : TheRuleNeverChanges := fun dep _ _ _ reached path =>
  stays_of_history dispatch IsRealmData SameRule (fun _ => rfl)
    (fun _ _ _ first second => by
      unfold SameRule at *
      rw [second, first])
    (fun _ _ _ _ _ _ _ at_ step => realm_keeps (ours_touch at_.1 step)) dep reached path

theorem aDecisionIsFinal : ADecisionIsFinal := fun dep _ _ _ reached path =>
  stays_of_history dispatch IsProposalData Continues (fun _ => ⟨rfl, fun _ => rfl⟩)
    (fun _ _ _ first second => by
      unfold Continues at *
      refine ⟨by rw [second.1, first.1], fun decided => ?_⟩
      have kept := first.2 decided
      rw [second.2 (kept ▸ decided), kept])
    (fun _ _ _ _ _ _ _ at_ step => proposal_keeps (ours_touch at_.1 step)) dep reached path

theorem theMarketsNeverChange : TheMarketsNeverChange := fun dep _ _ _ reached path =>
  stays_of_history dispatch IsDecisionData SameMarkets (fun _ => ⟨rfl, rfl, rfl⟩)
    (fun _ _ _ first second => ⟨second.1.trans first.1, second.2.1.trans first.2.1, second.2.2.trans first.2.2⟩)
    (fun _ _ _ _ _ _ _ at_ step => decision_keeps (ours_touch at_.1 step)) dep reached path

theorem promises : HistoryPromises := ⟨described, theRuleNeverChanges, aDecisionIsFinal, theMarketsNeverChange⟩

#eval LeanSVM.Verify.Hygiene.auditNamespace "PercChain.Proofs.History."

end PercChain.Proofs.History
