//! Shared setup for the tests of the program that reads real Lean Percolator markets.
//!
//! The market accounts here are made by the engine itself: `fixtures/engine/percolator.so` is percolator-lean's Core
//! at revision a0f07682 (the bytes PERC runs on mainnet), and the tests send it `InitDex`, `CreateMarket` and
//! `UpdateOracle`. Nothing writes a market account by hand except where a test says so, to show a refusal.
#![allow(dead_code)]
use litesvm::LiteSVM;
use solana_account::Account;
use solana_address::Address;
use solana_clock::Clock;
use solana_instruction::{AccountMeta, Instruction};
use solana_keypair::Keypair;
use solana_message::Message;
use solana_signer::Signer;
use solana_transaction::Transaction;

pub const REALM_SIZE: usize = 80;
pub const PROPOSAL_SIZE: usize = 144;
pub const DECISION_SIZE: usize = 152;
pub const PAIR_SIZE: usize = 256;
pub const POSITION_SIZE: usize = 88;
pub const DEX_SIZE: usize = 136;
pub const MARKET_SIZE: usize = 464;

pub const NOT_OPEN: u32 = 803;
pub const TOO_EARLY: u32 = 804;
pub const BAD_PARAMS: u32 = 807;
pub const WRONG_MARKET: u32 = 809;
pub const NOT_OWNER: u32 = 810;
pub const INSUFFICIENT: u32 = 811;
pub const NOT_DECIDED: u32 = 812;
pub const WRONG_PAIR: u32 = 813;
pub const MARK_REFUSED: u32 = 814;
pub const MARK_MISMATCH: u32 = 815;
pub const NOTHING_IN: u32 = 816;
pub const BAD_VETO: u32 = 817;

pub const PASS: u8 = 1;
pub const FAIL: u8 = 2;

pub fn token_program() -> Address {
    "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA".parse().unwrap()
}

pub fn system_program() -> Address {
    Address::default()
}

pub fn file(var: &str, default: &str) -> Vec<u8> {
    let path = std::env::var(var).unwrap_or_else(|_| default.into());
    std::fs::read(&path).unwrap_or_else(|e| panic!("{path} missing ({e}); build it as the README says"))
}

pub fn governance() -> Vec<u8> {
    file("PERC_CORE_SO", "../onchain/build/perc_governance_core.so")
}

pub fn engine(name: &str) -> Vec<u8> {
    let dir = std::env::var("PERC_ENGINE_DIR").unwrap_or_else(|_| "fixtures/engine".into());
    let path = format!("{dir}/{name}");
    std::fs::read(&path).unwrap_or_else(|e| panic!("{path} missing ({e}); see fixtures/engine/README.md"))
}

pub fn set_slot(svm: &mut LiteSVM, slot: u64) {
    let mut clock: Clock = svm.get_sysvar();
    clock.slot = slot;
    svm.set_sysvar(&clock);
    svm.expire_blockhash();
}

pub fn word(svm: &LiteSVM, a: &Address, off: usize) -> u64 {
    u64::from_le_bytes(svm.get_account(a).unwrap().data[off..off + 8].try_into().unwrap())
}

pub fn lamports(svm: &LiteSVM, a: &Address) -> u64 {
    svm.get_account(a).map(|x| x.lamports).unwrap_or(0)
}

/// A classic SPL mint with no supply and no freeze authority.
pub fn mint_bytes(decimals: u8, authority: Option<&Address>) -> Vec<u8> {
    let mut d = vec![0u8; 82];
    if let Some(a) = authority {
        d[0..4].copy_from_slice(&1u32.to_le_bytes());
        d[4..36].copy_from_slice(a.as_ref());
    }
    d[44] = decimals;
    d[45] = 1;
    d
}

pub struct Prop {
    pub proposal: Address,
    pub decision: Address,
    pub pair: Address,
    pub pass: Address,
    pub fail: Address,
}

pub struct World {
    pub svm: LiteSVM,
    pub gov: Address,
    pub core: Address,
    pub payer: Keypair,
    /// The price key of the markets: the only key Core lets post a mark.
    pub keeper: Keypair,
    pub mint: Address,
    pub dex: Address,
    pub realm: Address,
}

impl World {
    /// The engine with one exchange, and a realm whose markets are that engine's: pass must beat fail by `margin`
    /// bps, `minimum` slots of readings, a step of `step`, a period of 100 slots. The clock starts at slot 100.
    pub fn new(margin: u64, minimum: u64, step: u64) -> Self {
        let mut svm = LiteSVM::new();
        let (gov, core, payer, keeper) = (Address::new_unique(), Address::new_unique(), Keypair::new(), Keypair::new());
        svm.add_program(gov, &governance()).unwrap();
        svm.add_program(core, &engine("percolator.so")).unwrap();
        svm.airdrop(&payer.pubkey(), 100_000_000_000).unwrap();
        svm.airdrop(&keeper.pubkey(), 1_000_000_000).unwrap();
        set_slot(&mut svm, 100);
        let mint = Address::new_unique();
        let account = Account { lamports: 10_000_000, data: mint_bytes(6, None), owner: token_program(), executable: false, rent_epoch: 0 };
        svm.set_account(mint, account).unwrap();
        let mut w = World { svm, gov, core, payer, keeper, mint, dex: gov, realm: gov };
        w.dex = w.new_dex();
        let realm = w.unused(w.gov, REALM_SIZE);
        w.realm = realm.pubkey();
        let mut data = vec![0u8];
        for n in [margin, minimum, step, 100] {
            data.extend_from_slice(&n.to_le_bytes());
        }
        let ix = Instruction::new_with_bytes(w.gov, &data, vec![AccountMeta::new(w.realm, true), AccountMeta::new_readonly(w.core, false)]);
        w.accepts(vec![ix], &[&realm]);
        w
    }

    /// An unused account of a program, as the System program makes it.
    pub fn unused(&mut self, owner: Address, size: usize) -> Keypair {
        let key = Keypair::new();
        let account = Account { lamports: 10_000_000, data: vec![0; size], owner, executable: false, rent_epoch: 0 };
        self.svm.set_account(key.pubkey(), account).unwrap();
        key
    }

    pub fn wallet(&mut self) -> Keypair {
        let key = Keypair::new();
        self.svm.airdrop(&key.pubkey(), 10_000_000_000).unwrap();
        key
    }

    pub fn send(&mut self, ixs: Vec<Instruction>, signers: &[&Keypair]) -> Result<(), String> {
        let mut all = vec![&self.payer];
        all.extend_from_slice(signers);
        let msg = Message::new(&ixs, Some(&self.payer.pubkey()));
        let tx = Transaction::new(&all, msg, self.svm.latest_blockhash());
        let sent = self.svm.send_transaction(tx).map(|_| ()).map_err(|e| format!("{:?} {:?}", e.err, e.meta.logs));
        self.svm.expire_blockhash();
        sent
    }

    pub fn accepts(&mut self, ixs: Vec<Instruction>, signers: &[&Keypair]) {
        self.send(ixs, signers).unwrap();
    }

    pub fn rejects(&mut self, ixs: Vec<Instruction>, signers: &[&Keypair], code: u32, why: &str) {
        let err = self.send(ixs, signers).expect_err(why);
        assert!(err.contains(&format!("Custom({code})")), "{why}: {err}");
    }

    // ---- the engine ------------------------------------------------------------------------------------------

    /// Core op 0, `InitDex`: an exchange with its own token vault.
    pub fn new_dex(&mut self) -> Address {
        let dex = self.unused(self.core, DEX_SIZE).pubkey();
        let (vault, bump) = Address::find_program_address(&[b"dvlt", dex.as_ref()], &self.core);
        let mut data = vec![0u8, bump, 6, 0];
        data.extend_from_slice(&2_039_280u64.to_le_bytes());
        let ix = Instruction::new_with_bytes(self.core, &data, vec![
            AccountMeta::new(dex, false),
            AccountMeta::new(self.payer.pubkey(), true),
            AccountMeta::new_readonly(self.mint, false),
            AccountMeta::new(vault, false),
            AccountMeta::new_readonly(token_program(), false),
            AccountMeta::new_readonly(system_program(), false),
        ]);
        self.accepts(vec![ix], &[]);
        dex
    }

    /// Core op 2, `CreateMarket`, on exchange `dex` with price key `price_key`: 20% initial and 10% maintenance
    /// margin, a mark that moves 1% an update at most, and the market's own age limit `max_staleness`.
    pub fn market_on(&mut self, dex: Address, price_key: Address, price: u64, max_staleness: u64) -> Address {
        let market = self.unused(self.core, MARKET_SIZE).pubkey();
        let mut data = vec![2u8];
        for n in [price, 2000, 1000, 50, 0, 100, 1_000_000_000, 0, max_staleness, 1_000_000] {
            data.extend_from_slice(&n.to_le_bytes());
        }
        let ix = Instruction::new_with_bytes(self.core, &data, vec![
            AccountMeta::new(dex, false),
            AccountMeta::new(market, false),
            AccountMeta::new_readonly(self.mint, false),
            AccountMeta::new_readonly(price_key, false),
        ]);
        self.accepts(vec![ix], &[]);
        market
    }

    pub fn market(&mut self, price: u64, max_staleness: u64) -> Address {
        self.market_on(self.dex, self.keeper.pubkey(), price, max_staleness)
    }

    /// Core op 4, `UpdateOracle`, signed by the price key.
    pub fn post_ix(&self, market: Address, price: u64) -> Instruction {
        let mut data = vec![4u8];
        data.extend_from_slice(&price.to_le_bytes());
        data.push(0);
        data.extend_from_slice(&0u64.to_le_bytes());
        Instruction::new_with_bytes(self.core, &data, vec![AccountMeta::new(market, false), AccountMeta::new_readonly(self.keeper.pubkey(), true)])
    }

    pub fn post(&mut self, market: Address, price: u64) {
        let keeper = self.keeper.insecure_clone();
        self.accepts(vec![self.post_ix(market, price)], &[&keeper]);
    }

    // ---- governance ------------------------------------------------------------------------------------------

    pub fn propose_ix(&self, p: &Prop, kind: u8, value: u64, target: Address, price: u64, min_size: u64, max_age: u64) -> Instruction {
        let mut data = vec![3u8, kind, 0];
        data.extend_from_slice(&value.to_le_bytes());
        data.extend_from_slice(target.as_ref());
        data.extend_from_slice(&[9u8; 32]);
        for n in [price, min_size, max_age] {
            data.extend_from_slice(&n.to_le_bytes());
        }
        Instruction::new_with_bytes(self.gov, &data, vec![
            AccountMeta::new(self.realm, false),
            AccountMeta::new(p.proposal, true),
            AccountMeta::new(p.decision, true),
            AccountMeta::new(p.pair, true),
            AccountMeta::new_readonly(p.pass, false),
            AccountMeta::new_readonly(p.fail, false),
        ])
    }

    /// A proposal of `kind` on two given markets. Readings and marks start at `price`.
    pub fn propose_on(&mut self, kind: u8, value: u64, target: Address, pass: Address, fail: Address, price: u64, min_size: u64, max_age: u64) -> Prop {
        let (proposal, decision, pair) = (self.unused(self.gov, PROPOSAL_SIZE), self.unused(self.gov, DECISION_SIZE), self.unused(self.gov, PAIR_SIZE));
        let p = Prop { proposal: proposal.pubkey(), decision: decision.pubkey(), pair: pair.pubkey(), pass, fail };
        self.accepts(vec![self.propose_ix(&p, kind, value, target, price, min_size, max_age)], &[&proposal, &decision, &pair]);
        p
    }

    /// A proposal on two fresh engine markets at `price`.
    pub fn propose(&mut self, kind: u8, value: u64, target: Address, price: u64, min_size: u64, max_age: u64) -> Prop {
        let (pass, fail) = (self.market(price, 200), self.market(price, 200));
        self.propose_on(kind, value, target, pass, fail, price, min_size, max_age)
    }

    pub fn observe_with(&self, p: &Prop, pair: Address, pass: Address, fail: Address) -> Instruction {
        Instruction::new_with_bytes(self.gov, &[4], vec![
            AccountMeta::new_readonly(p.proposal, false),
            AccountMeta::new(p.decision, false),
            AccountMeta::new_readonly(self.realm, false),
            AccountMeta::new_readonly(pair, false),
            AccountMeta::new_readonly(pass, false),
            AccountMeta::new_readonly(fail, false),
        ])
    }

    pub fn observe_ix(&self, p: &Prop) -> Instruction {
        self.observe_with(p, p.pair, p.pass, p.fail)
    }

    pub fn finalize_ix(&self, p: &Prop) -> Instruction {
        Instruction::new_with_bytes(self.gov, &[5], vec![
            AccountMeta::new(p.proposal, false),
            AccountMeta::new(p.decision, false),
            AccountMeta::new_readonly(self.realm, false),
        ])
    }

    pub fn passed(&self, p: &Prop) -> u8 {
        self.svm.get_account(&p.proposal).unwrap().data[4]
    }

    // ---- the pair --------------------------------------------------------------------------------------------

    /// Op 7: an account of `owner` in the pair.
    pub fn join(&mut self, p: &Prop, owner: &Keypair) -> Address {
        let position = self.unused(self.gov, POSITION_SIZE);
        let ix = Instruction::new_with_bytes(self.gov, &[7], vec![
            AccountMeta::new(position.pubkey(), true),
            AccountMeta::new_readonly(p.pair, false),
            AccountMeta::new_readonly(owner.pubkey(), true),
        ]);
        self.accepts(vec![ix], &[&position, owner]);
        position.pubkey()
    }

    pub fn own_ix(&self, op: u8, amount: Option<u64>, pair: Address, position: Address, owner: Address) -> Instruction {
        let mut data = vec![op];
        if let Some(x) = amount {
            data.extend_from_slice(&x.to_le_bytes());
        }
        Instruction::new_with_bytes(self.gov, &data, vec![AccountMeta::new(pair, false), AccountMeta::new(position, false), AccountMeta::new(owner, true)])
    }

    /// A System transfer of `amount` into the pair account, then op 8 in the same transaction.
    pub fn deposit(&mut self, p: &Prop, position: Address, owner: &Keypair, amount: u64) {
        let mut data = 2u32.to_le_bytes().to_vec();
        data.extend_from_slice(&amount.to_le_bytes());
        let pay = Instruction::new_with_bytes(system_program(), &data, vec![AccountMeta::new(owner.pubkey(), true), AccountMeta::new(p.pair, false)]);
        self.accepts(vec![pay, self.own_ix(8, None, p.pair, position, owner.pubkey())], &[owner]);
    }

    /// Op 10: `amount` of `side` goes from `from` to `to`, at the price the two name.
    pub fn trade_ix(&self, p: &Prop, from: Address, to: Address, from_owner: Address, to_owner: Address, side: u8, amount: u64, price: u64) -> Instruction {
        let mut data = vec![10u8, side];
        data.extend_from_slice(&amount.to_le_bytes());
        data.extend_from_slice(&price.to_le_bytes());
        Instruction::new_with_bytes(self.gov, &data, vec![
            AccountMeta::new(p.pair, false),
            AccountMeta::new(from, false),
            AccountMeta::new(to, false),
            AccountMeta::new_readonly(from_owner, true),
            AccountMeta::new_readonly(to_owner, true),
        ])
    }

    pub fn settle_ix(&self, p: &Prop) -> Instruction {
        Instruction::new_with_bytes(self.gov, &[11], vec![AccountMeta::new(p.pair, false), AccountMeta::new_readonly(p.proposal, false)])
    }

    pub fn veto_ix(&self, veto: &Prop, original: &Prop) -> Instruction {
        Instruction::new_with_bytes(self.gov, &[13], vec![
            AccountMeta::new_readonly(veto.proposal, false),
            AccountMeta::new(original.proposal, false),
            AccountMeta::new_readonly(self.realm, false),
        ])
    }

    pub fn pass_mark(&self, p: &Prop) -> u64 {
        word(&self.svm, &p.pair, 216)
    }

    pub fn fail_mark(&self, p: &Prop) -> u64 {
        word(&self.svm, &p.pair, 224)
    }

    pub fn vault(&self, p: &Prop) -> u64 {
        word(&self.svm, &p.pair, 208)
    }

    pub fn claims(&self, position: &Address) -> (u64, u64) {
        (word(&self.svm, position, 72), word(&self.svm, position, 80))
    }

    /// Nine rounds, ten slots apart, from the slot after the proposal was opened: a fill on the pass side above the
    /// mark, the price key posts the pair's new mark to the engine's pass market, and the two markets are read. Then
    /// the decision. The proposal passes when the realm's margin is at most 1%.
    pub fn trade_up_and_decide(&mut self, p: &Prop, a: (&Keypair, Address), b: (&Keypair, Address), start: u64, min_size: u64) {
        for round in 1..10 {
            set_slot(&mut self.svm, start + 10 * round);
            let ix = self.trade_ix(p, a.1, b.1, a.0.pubkey(), b.0.pubkey(), PASS, min_size, 2_000_000);
            self.accepts(vec![ix], &[a.0, b.0]);
            let mark = self.pass_mark(p);
            self.post(p.pass, mark);
            self.accepts(vec![self.observe_ix(p)], &[]);
        }
        set_slot(&mut self.svm, start + 100);
        self.accepts(vec![self.finalize_ix(p)], &[]);
    }
}
