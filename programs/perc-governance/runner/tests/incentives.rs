//! PERC's proposal record in front of the engine's own consumer. `fixtures/engine/incentives_module.so` is
//! percolator-lean's Incentives program at revision a0f07682, unchanged. It is initialized with PERC's governance
//! program and realm as its governance, and then reads PERC's 144-byte proposal accounts itself.
mod common;
use common::*;
use solana_account::Account;
use solana_address::Address;
use solana_instruction::{AccountMeta, Instruction};
use solana_keypair::Keypair;
use solana_signer::Signer;

const PRICE: u64 = 1_000_000;
const MIN_SIZE: u64 = 10_000;
const NOT_GOVERNANCE: u32 = 812;
const NOT_PASSED: u32 = 813;
const ALREADY_APPLIED: u32 = 814;
const CFG_SIZE: usize = 208;

struct Incentives {
    program: Address,
    cfg: Address,
}

/// Incentives op 0 with `realm` of program `gov` as its governance: epochs of 1,000 slots, changes take effect one
/// epoch later.
fn incentives(w: &mut World, gov: Address, realm: Address) -> Incentives {
    let program = Address::new_unique();
    w.svm.add_program(program, &engine("incentives_module.so")).unwrap();
    let cfg = w.unused(program, CFG_SIZE);
    let (authority, _) = Address::find_program_address(&[b"incm", cfg.pubkey().as_ref()], &program);
    let mint = Address::new_unique();
    let account = Account { lamports: 10_000_000, data: mint_bytes(6, Some(&authority)), owner: token_program(), executable: false, rent_epoch: 0 };
    w.svm.set_account(mint, account).unwrap();
    let mut data = vec![0u8];
    for n in [1_000u64, 0, 1_000, 1_000, 1, 8] {
        data.extend_from_slice(&n.to_le_bytes());
    }
    data.extend_from_slice(gov.as_ref());
    data.extend_from_slice(realm.as_ref());
    let ix = Instruction::new_with_bytes(program, &data, vec![
        AccountMeta::new(cfg.pubkey(), true),
        AccountMeta::new_readonly(mint, false),
        AccountMeta::new_readonly(token_program(), false),
    ]);
    w.accepts(vec![ix], &[&cfg]);
    Incentives { program, cfg: cfg.pubkey() }
}

/// Incentives op 5 then op 4: allocate the marker of `(cfg, proposal)` and apply the proposal.
fn apply(w: &World, inc: &Incentives, proposal: Address) -> Vec<Instruction> {
    let (applied, _) = Address::find_program_address(&[b"inca", inc.cfg.as_ref(), proposal.as_ref()], &inc.program);
    let mut data = vec![5u8, 2];
    data.extend_from_slice(&10_000_000u64.to_le_bytes());
    data.extend_from_slice(inc.cfg.as_ref());
    data.extend_from_slice(proposal.as_ref());
    let alloc = Instruction::new_with_bytes(inc.program, &data, vec![
        AccountMeta::new(w.payer.pubkey(), true),
        AccountMeta::new(applied, false),
        AccountMeta::new_readonly(system_program(), false),
    ]);
    let apply = Instruction::new_with_bytes(inc.program, &[4], vec![
        AccountMeta::new(inc.cfg, false),
        AccountMeta::new_readonly(proposal, false),
        AccountMeta::new(applied, false),
        AccountMeta::new_readonly(w.realm, false),
    ]);
    vec![alloc, apply]
}

/// Incentives op 8: cancel the pending change of a vetoed proposal.
fn cancel(w: &World, inc: &Incentives, proposal: Address) -> Instruction {
    Instruction::new_with_bytes(inc.program, &[8], vec![
        AccountMeta::new(inc.cfg, false),
        AccountMeta::new_readonly(proposal, false),
        AccountMeta::new_readonly(w.realm, false),
    ])
}

fn traders(w: &mut World, p: &Prop) -> ((Keypair, Address), (Keypair, Address)) {
    let (a, b) = (w.wallet(), w.wallet());
    let (pa, pb) = (w.join(p, &a), w.join(p, &b));
    w.deposit(p, pa, &a, 1_000_000);
    w.deposit(p, pb, &b, 1_000_000);
    ((a, pa), (b, pb))
}

/// The engine's Incentives applies a PERC decision that passed, refuses one that is open or failed, applies it
/// once, and cancels the pending change when a PERC veto has taken the proposal back.
#[test]
fn incentives_applies_a_decision_and_respects_a_veto() {
    let mut w = World::new(100, 50, 4_000);
    let (gov, realm) = (w.gov, w.realm);
    let inc = incentives(&mut w, gov, realm);
    assert_eq!(&w.svm.get_account(&inc.cfg).unwrap().data[40..72], w.gov.as_ref(), "govProgram at 40");
    assert_eq!(&w.svm.get_account(&inc.cfg).unwrap().data[72..104], w.realm.as_ref(), "govRealm at 72");
    assert_eq!(word(&w.svm, &inc.cfg, 160), 10_000, "the rate in force");

    // Proposal 0 is never read and fails. Incentives refuses it: 3 is not 1.
    let failed = w.propose(2, 2_500, Address::new_unique(), PRICE, MIN_SIZE, 150);
    // Proposal 1: set the mint rate to 50%.
    let p = w.propose(2, 5_000, Address::new_unique(), PRICE, MIN_SIZE, 150);
    assert_eq!(word(&w.svm, &p.proposal, 40), 1, "its number");
    w.rejects(apply(&w, &inc, p.proposal), &[], NOT_PASSED, "an open proposal");
    let (a, b) = traders(&mut w, &p);
    w.trade_up_and_decide(&p, (&a.0, a.1), (&b.0, b.1), 100, MIN_SIZE);
    assert_eq!(w.passed(&p), 1);
    w.accepts(vec![w.finalize_ix(&failed)], &[]);
    assert_eq!(w.passed(&failed), 3);
    w.rejects(apply(&w, &inc, failed.proposal), &[], NOT_PASSED, "a failed proposal: Incentives asks for 1 and reads 3");
    w.rejects(vec![cancel(&w, &inc, failed.proposal)], &[], NOT_PASSED, "a failed proposal is not a vetoed one: Incentives asks for 2");

    // A proposal of another realm of the same program is not this distributor's governance.
    let foreign = Address::new_unique();
    let mut other = w.svm.get_account(&p.proposal).unwrap();
    other.data[8..40].copy_from_slice(Address::new_unique().as_ref());
    w.svm.set_account(foreign, other).unwrap();
    w.rejects(apply(&w, &inc, foreign), &[], NOT_GOVERNANCE, "a proposal of another realm");

    set_slot(&mut w.svm, 210);
    w.accepts(apply(&w, &inc, p.proposal), &[]);
    assert_eq!(word(&w.svm, &inc.cfg, 160), 10_000, "the rate in force is unchanged");
    assert_eq!(word(&w.svm, &inc.cfg, 168), 5_000, "the pending rate is the proposal's value");
    assert_eq!(word(&w.svm, &inc.cfg, 176), 1, "it takes effect in epoch 1");
    assert_eq!(word(&w.svm, &inc.cfg, 192), 1, "and names proposal 1");
    let again = apply(&w, &inc, p.proposal).remove(1);
    w.rejects(vec![again], &[], ALREADY_APPLIED, "the same proposal a second time");
    w.rejects(vec![cancel(&w, &inc, p.proposal)], &[], NOT_PASSED, "a cancellation without a veto");

    // A veto against proposal 1 is a proposal of kind 3, decided by its own two markets.
    let veto = w.propose(3, 0, p.proposal, PRICE, MIN_SIZE, 150);
    w.rejects(vec![w.veto_ix(&veto, &p)], &[], BAD_VETO, "a veto that has not passed");
    let (c, d) = traders(&mut w, &veto);
    w.trade_up_and_decide(&veto, (&c.0, c.1), (&d.0, d.1), 210, MIN_SIZE);
    assert_eq!(w.passed(&veto), 1);
    w.rejects(vec![w.veto_ix(&veto, &failed)], &[], BAD_VETO, "a veto used against another proposal");
    w.rejects(vec![w.veto_ix(&p, &veto)], &[], BAD_VETO, "a proposal that is not a veto");
    w.accepts(vec![w.veto_ix(&veto, &p)], &[]);
    assert_eq!(w.passed(&p), 2, "vetoed, in the engine's own vocabulary");
    w.rejects(vec![w.veto_ix(&veto, &p)], &[], NOT_OPEN, "a second veto");
    w.rejects(apply(&w, &inc, veto.proposal), &[], 800, "Incentives has nothing to apply for a veto");

    set_slot(&mut w.svm, 320);
    w.accepts(vec![cancel(&w, &inc, p.proposal)], &[]);
    assert_eq!(word(&w.svm, &inc.cfg, 168), 0, "the pending rate is gone");
    assert_eq!(word(&w.svm, &inc.cfg, 176), 0);
    assert_eq!(word(&w.svm, &inc.cfg, 192), 0);
    assert_eq!(word(&w.svm, &inc.cfg, 160), 10_000, "the rate in force never changed");
}

/// Incentives is bound to one governance program. A proposal account of any other program is refused, whatever
/// it says.
#[test]
fn incentives_reads_only_its_own_governance_program() {
    let mut w = World::new(100, 50, 4_000);
    let realm = w.realm;
    let inc = incentives(&mut w, Address::new_unique(), realm);
    let p = w.propose(2, 5_000, Address::new_unique(), PRICE, MIN_SIZE, 150);
    let (a, b) = traders(&mut w, &p);
    w.trade_up_and_decide(&p, (&a.0, a.1), (&b.0, b.1), 100, MIN_SIZE);
    assert_eq!(w.passed(&p), 1);
    w.rejects(apply(&w, &inc, p.proposal), &[], NOT_GOVERNANCE, "a passed proposal of a program Incentives was not opened with");
}
