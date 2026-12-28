//! The older compiled program (`PercChain.dispatch`, `perc_governance.so`) on the real virtual machine: a realm, a proposal, readings of two markets, the decision.
//! What always holds is proved in Lean (`onchain/PercChain/*Audit.lean`). These are spot checks, and they show how
//! the calls look. The two markets are plain accounts of a stand-in market program: no market program exists yet.
use litesvm::LiteSVM;
use solana_account::Account;
use solana_address::Address;
use solana_clock::Clock;
use solana_instruction::{AccountMeta, Instruction};
use solana_keypair::Keypair;
use solana_message::Message;
use solana_signer::Signer;
use solana_transaction::Transaction;

const REALM_SIZE: usize = 80;
const PROPOSAL_SIZE: usize = 144;
const DECISION_SIZE: usize = 152;
const CAP: u64 = 1 << 24;

const NOT_OPEN: u32 = 803;
const TOO_EARLY: u32 = 804;
const BAD_RULE: u32 = 808;
const WRONG_MARKET: u32 = 809;

struct World {
    svm: LiteSVM,
    gov: Address,
    markets: Address,
    payer: Keypair,
    realm: Address,
}

struct Prop {
    proposal: Address,
    decision: Address,
    pass: Address,
    fail: Address,
}

fn program() -> Vec<u8> {
    let path = std::env::var("PERC_SO").unwrap_or_else(|_| "../onchain/build/perc_governance.so".into());
    std::fs::read(&path).unwrap_or_else(|e| panic!("{path} missing ({e}); build it as the README says"))
}

fn set_slot(svm: &mut LiteSVM, slot: u64) {
    let mut clock: Clock = svm.get_sysvar();
    clock.slot = slot;
    svm.set_sysvar(&clock);
    svm.expire_blockhash();
}

fn word(svm: &LiteSVM, a: &Address, off: usize) -> u64 {
    u64::from_le_bytes(svm.get_account(a).unwrap().data[off..off + 8].try_into().unwrap())
}

impl World {
    /// An unused account of the program, as the System program makes it.
    fn unused(&mut self, size: usize) -> Keypair {
        let key = Keypair::new();
        let account = Account { lamports: 10_000_000, data: vec![0; size], owner: self.gov, executable: false, rent_epoch: 0 };
        self.svm.set_account(key.pubkey(), account).unwrap();
        key
    }

    fn send(&mut self, ix: Instruction, signers: &[&Keypair]) -> Result<(), String> {
        let mut all = vec![&self.payer];
        all.extend_from_slice(signers);
        let msg = Message::new(&[ix], Some(&self.payer.pubkey()));
        let tx = Transaction::new(&all, msg, self.svm.latest_blockhash());
        let sent = self.svm.send_transaction(tx).map(|_| ()).map_err(|e| format!("{:?}", e.err));
        self.svm.expire_blockhash();
        sent
    }

    fn accepts(&mut self, ix: Instruction, signers: &[&Keypair]) {
        self.send(ix, signers).unwrap();
    }

    fn rejects(&mut self, ix: Instruction, signers: &[&Keypair], code: u32, why: &str) {
        let err = self.send(ix, signers).expect_err(why);
        assert!(err.contains(&format!("Custom({code})")), "{why}: {err}");
    }

    fn open_realm_ix(&self, realm: Address, margin: u64, minimum: u64, step: u64, period: u64) -> Instruction {
        let mut data = vec![0u8];
        for n in [margin, minimum, step, period] {
            data.extend_from_slice(&n.to_le_bytes());
        }
        Instruction::new_with_bytes(self.gov, &data, vec![
            AccountMeta::new(realm, true),
            AccountMeta::new_readonly(self.markets, false),
        ])
    }

    /// A realm: pass must beat fail by 3%, 50 slots of readings at least, a step of 10, a period of 100 slots.
    fn new() -> Self {
        let mut svm = LiteSVM::new();
        let (gov, markets, payer) = (Address::new_unique(), Address::new_unique(), Keypair::new());
        svm.add_program(gov, &program()).unwrap();
        svm.airdrop(&payer.pubkey(), 100_000_000_000).unwrap();
        set_slot(&mut svm, 100);
        let mut w = World { svm, gov, markets, payer, realm: gov };
        let realm = w.unused(REALM_SIZE);
        w.realm = realm.pubkey();
        w.rejects(w.open_realm_ix(w.realm, 10_001, 50, 10, 100), &[&realm], BAD_RULE, "a margin over 100%");
        w.rejects(w.open_realm_ix(w.realm, 300, 50, 10, CAP + 1), &[&realm], BAD_RULE, "a period over 2^24");
        w.rejects(w.open_realm_ix(w.realm, 300, 101, 10, 100), &[&realm], BAD_RULE, "a least time over the period");
        w.accepts(w.open_realm_ix(w.realm, 300, 50, 10, 100), &[&realm]);
        w
    }

    /// A market account of the stand-in market program.
    fn market(&mut self, side: u8, proposal: Address, price: u64) -> Address {
        let key = Address::new_unique();
        self.set_market(key, side, proposal, price);
        key
    }

    fn set_market(&mut self, key: Address, side: u8, proposal: Address, price: u64) {
        let mut data = vec![0u8; 48];
        data[0..4].copy_from_slice(b"PGMK");
        data[4] = side;
        data[8..40].copy_from_slice(proposal.as_ref());
        data[40..48].copy_from_slice(&price.to_le_bytes());
        let account = Account { lamports: 10_000_000, data, owner: self.markets, executable: false, rent_epoch: 0 };
        self.svm.set_account(key, account).unwrap();
    }

    fn propose_ix(&self, p: &Prop, price: u64) -> Instruction {
        let mut data = vec![3u8, 2, 0];
        data.extend_from_slice(&77u64.to_le_bytes());
        data.extend_from_slice(&[7u8; 32]);
        data.extend_from_slice(&[9u8; 32]);
        data.extend_from_slice(&price.to_le_bytes());
        Instruction::new_with_bytes(self.gov, &data, vec![
            AccountMeta::new(self.realm, false),
            AccountMeta::new(p.proposal, true),
            AccountMeta::new(p.decision, true),
            AccountMeta::new_readonly(p.pass, false),
            AccountMeta::new_readonly(p.fail, false),
        ])
    }

    /// A proposal whose two markets start at `price`.
    fn propose(&mut self, price: u64) -> Prop {
        let (proposal, decision) = (self.unused(PROPOSAL_SIZE), self.unused(DECISION_SIZE));
        let pass = self.market(1, proposal.pubkey(), price);
        let fail = self.market(2, proposal.pubkey(), price);
        let p = Prop { proposal: proposal.pubkey(), decision: decision.pubkey(), pass, fail };
        self.accepts(self.propose_ix(&p, price), &[&proposal, &decision]);
        p
    }

    fn observe_ix(&self, p: &Prop, pass: Address, fail: Address) -> Instruction {
        Instruction::new_with_bytes(self.gov, &[4], vec![
            AccountMeta::new_readonly(p.proposal, false),
            AccountMeta::new(p.decision, false),
            AccountMeta::new_readonly(self.realm, false),
            AccountMeta::new_readonly(pass, false),
            AccountMeta::new_readonly(fail, false),
        ])
    }

    fn finalize_ix(&self, p: &Prop) -> Instruction {
        Instruction::new_with_bytes(self.gov, &[5], vec![
            AccountMeta::new(p.proposal, false),
            AccountMeta::new(p.decision, false),
            AccountMeta::new_readonly(self.realm, false),
        ])
    }

    fn passed(&self, p: &Prop) -> u8 {
        self.svm.get_account(&p.proposal).unwrap().data[4]
    }
}

/// The pass market trades at twice the fail market for the whole period. The reading follows it by 10 a reading,
/// and the proposal passes: (1000 + 1010 + ... + 1090) * 10 = 104,500 against 100,000, more than 3% above.
#[test]
fn a_proposal_passes_when_pass_trades_above_fail() {
    let mut w = World::new();
    assert_eq!(word(&w.svm, &w.realm, 8), 300);
    assert_eq!(word(&w.svm, &w.realm, 40), 0);
    let p = w.propose(1000);
    assert_eq!(word(&w.svm, &w.realm, 40), 1, "the realm counts its proposals");
    assert_eq!(word(&w.svm, &p.proposal, 40), 0, "the first proposal has the number 0");
    assert_eq!(word(&w.svm, &p.proposal, 120), 200, "the period ends 100 slots from now");
    assert_eq!(w.passed(&p), 0);

    w.set_market(p.pass, 1, p.proposal, 2000);
    let (mut last, mut acc) = (1000u64, 0u64);
    for slot in (110..200).step_by(10) {
        set_slot(&mut w.svm, slot);
        w.rejects(w.finalize_ix(&p), &[], TOO_EARLY, "a decision before the end");
        w.accepts(w.observe_ix(&p, p.pass, p.fail), &[]);
        acc += last * 10;
        last += 10;
        assert_eq!(word(&w.svm, &p.decision, 40), slot);
        assert_eq!(word(&w.svm, &p.decision, 56), last, "the reading moves by one step");
        assert_eq!(word(&w.svm, &p.decision, 64), acc);
        assert_eq!(word(&w.svm, &p.decision, 80), 1000 * (slot - 100));
    }
    set_slot(&mut w.svm, 250);
    w.accepts(w.finalize_ix(&p), &[]);
    assert_eq!(w.passed(&p), 1, "passed");
    assert_eq!(word(&w.svm, &p.decision, 48), 100, "time after the end does not count");
    assert_eq!(word(&w.svm, &p.decision, 64), 104_500);
    assert_eq!(word(&w.svm, &p.decision, 80), 100_000);
    w.rejects(w.finalize_ix(&p), &[], NOT_OPEN, "a second decision");
    w.rejects(w.observe_ix(&p, p.pass, p.fail), &[], NOT_OPEN, "a reading after the decision");
}

/// Nobody reads the markets: the proposal fails.
#[test]
fn a_proposal_without_readings_fails() {
    let mut w = World::new();
    let p = w.propose(1000);
    set_slot(&mut w.svm, 200);
    w.accepts(w.finalize_ix(&p), &[]);
    assert_eq!(w.passed(&p), 3, "failed");
}

/// One wild price at the last moment moves the reading by one step, and the proposal still fails.
#[test]
fn one_wild_price_does_not_decide() {
    let mut w = World::new();
    let p = w.propose(1000);
    set_slot(&mut w.svm, 199);
    w.set_market(p.pass, 1, p.proposal, u64::MAX);
    w.accepts(w.observe_ix(&p, p.pass, p.fail), &[]);
    assert_eq!(word(&w.svm, &p.decision, 56), 1010);
    set_slot(&mut w.svm, 200);
    w.accepts(w.finalize_ix(&p), &[]);
    assert_eq!(w.passed(&p), 3, "failed");
}

/// Only the two markets that the proposal was opened with are read.
#[test]
fn other_markets_are_refused() {
    let mut w = World::new();
    let p = w.propose(1000);
    set_slot(&mut w.svm, 150);
    let other = w.market(1, p.proposal, 5000);
    w.rejects(w.observe_ix(&p, other, p.fail), &[], WRONG_MARKET, "another market of the same side");
    w.rejects(w.observe_ix(&p, p.fail, p.pass), &[], WRONG_MARKET, "the two markets swapped");

    // A proposal cannot be opened with a market of another proposal, or of another program.
    let (proposal, decision) = (w.unused(PROPOSAL_SIZE), w.unused(DECISION_SIZE));
    let q = Prop { proposal: proposal.pubkey(), decision: decision.pubkey(), pass: p.pass, fail: p.fail };
    w.rejects(w.propose_ix(&q, 1000), &[&proposal, &decision], WRONG_MARKET, "markets of another proposal");
    let pass = w.market(1, q.proposal, 1000);
    let fail = w.market(2, q.proposal, 1000);
    let foreign = Account { owner: Address::new_unique(), ..w.svm.get_account(&fail).unwrap() };
    w.svm.set_account(fail, foreign).unwrap();
    let q = Prop { pass, fail, ..q };
    w.rejects(w.propose_ix(&q, 1000), &[&proposal, &decision], WRONG_MARKET, "a market of another program");
}
