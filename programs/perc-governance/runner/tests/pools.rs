//! The compiled program `PercChain.Pools.dispatch` on the real virtual machine, with the real SPL Token program
//! beside it. The two prices of a proposal come from two pools; nobody names a price. These stories are the attacks
//! the pools were built against, and the settlement. They are runs of single transactions; nothing is proved by them.
mod common;
use common::*;
use litesvm::LiteSVM;
use solana_account::Account;
use solana_address::Address;
use solana_instruction::{AccountMeta, Instruction};
use solana_keypair::Keypair;
use solana_signer::Signer;

const BOOK_SIZE: usize = 416;
const DEPTH_SIZE: usize = 144;
const STAKE_SIZE: usize = 104;
const BAD_OP: u32 = 805;
const BAD_RULE: u32 = 808;
const BAD_VAULT: u32 = 820;
const NOT_LP: u32 = 823;
const TOO_THIN: u32 = 824;
const CLOSED: u32 = 825;
const BAD_REF: u32 = 826;
const TOO_EARLY: u32 = 804;
const COIN: u8 = 1;
const MONEY: u8 = 2;
const BUY: u8 = 1;
const SELL: u8 = 2;
const PRICE: u64 = 1_000_000;
const STEP: u64 = 4_000;
const REF_PRICE: u64 = 59_000_000;
const DEPTH: u64 = 1_000_000_000;
/// The realm's depth record: no pool under a tenth of `DEPTH`; a pool under `DEPTH` is thin and needs 20% more.
const MIN_MONEY: u64 = DEPTH / 10;
const DEEP_MONEY: u64 = DEPTH;
const THIN_BPS: u64 = 2_000;

/// Op 30: a depth record, with or without a reference market `(program, market)`.
/// `fee` is `[feeBps, minBurn]`: the fee of every buy, and the fees a pass has to have cost.
fn depth_ix(gov: Address, depth: Address, money_mint: Address, numbers: [u64; 3], reference: Option<(Address, Address)>, fee: [u64; 2]) -> Instruction {
    let mut data = vec![30u8];
    for n in numbers {
        data.extend_from_slice(&n.to_le_bytes());
    }
    data.push(reference.is_some() as u8);
    for n in fee {
        data.extend_from_slice(&n.to_le_bytes());
    }
    let (program, market) = reference.unwrap_or((Address::new_unique(), Address::new_unique()));
    Instruction::new_with_bytes(gov, &data, vec![
        AccountMeta::new(depth, true),
        AccountMeta::new_readonly(money_mint, false),
        AccountMeta::new_readonly(program, false),
        AccountMeta::new_readonly(market, false),
    ])
}

/// The Clock sysvar account: ops 24 and 25 read the slot from it.
fn clock() -> Address {
    "SysvarC1ock11111111111111111111111111111111".parse().unwrap()
}

fn pools_so() -> Vec<u8> {
    file("PERC_POOLS_SO", "../onchain/build/perc_governance_pools.so")
}

/// What the pool gives for `x` paid in: the rule of `PercGov/Pool.lean`, `outFor`.
fn out_for(pool_in: u64, pool_out: u64, x: u64) -> u64 {
    (pool_out as u128 * x as u128 / (pool_in as u128 + x as u128)) as u64
}

fn token_account(mint: &Address, owner: &Address, amount: u64) -> Account {
    let mut d = vec![0u8; 165];
    d[0..32].copy_from_slice(mint.as_ref());
    d[32..64].copy_from_slice(owner.as_ref());
    d[64..72].copy_from_slice(&amount.to_le_bytes());
    d[108] = 1;
    Account { lamports: 2_039_280, data: d, owner: token_program(), executable: false, rent_epoch: 0 }
}

struct Book {
    proposal: Address,
    decision: Address,
    book: Address,
    authority: Address,
    coin_vault: Address,
    money_vault: Address,
    lp: Keypair,
    lp_coin: Address,
    lp_money: Address,
}

struct Trader {
    key: Keypair,
    stake: Address,
    coin: Address,
    money: Address,
}

struct Lab {
    w: World,
    coin_mint: Address,
    money_mint: Address,
    depth: Address,
    /// The realm's reference market on the engine, if it has one.
    reference: Option<Address>,
}

impl Lab {
    /// A realm: pass must beat fail by 1%, 50 slots of readings, one step is 0.4%, the period is 100 slots, and the
    /// clock starts at slot 100.
    fn new() -> Self {
        Self::build(false, [0, 0])
    }

    /// The same realm where every buy pays `fee_bps` and a pass has to have cost `min_burn` in fees.
    fn with_fee(fee_bps: u64, min_burn: u64) -> Self {
        Self::build(false, [fee_bps, min_burn])
    }

    /// The same realm with a reference market: a market of percolator-lean's own Core, at 59.000000, whose mark the
    /// realm's opening prices follow down.
    fn with_reference() -> Self {
        Self::build(true, [0, 0])
    }

    fn build(with_reference: bool, fee: [u64; 2]) -> Self {
        let mut svm = LiteSVM::new();
        let (gov, payer) = (Address::new_unique(), Keypair::new());
        svm.add_program(gov, &pools_so()).unwrap();
        svm.airdrop(&payer.pubkey(), 100_000_000_000).unwrap();
        set_slot(&mut svm, 100);
        let (coin_mint, money_mint) = (Address::new_unique(), Address::new_unique());
        for (m, dec) in [(coin_mint, 6u8), (money_mint, 9u8)] {
            let account = Account { lamports: 10_000_000, data: mint_bytes(dec, None), owner: token_program(), executable: false, rent_epoch: 0 };
            svm.set_account(m, account).unwrap();
        }
        let mut w = World { svm, gov, core: gov, payer, keeper: Keypair::new(), mint: coin_mint, dex: gov, realm: gov };
        let reference = if with_reference {
            let core = Address::new_unique();
            w.svm.add_program(core, &engine("percolator.so")).unwrap();
            let keeper = w.keeper.pubkey();
            w.svm.airdrop(&keeper, 1_000_000_000).unwrap();
            w.core = core;
            w.dex = w.new_dex();
            Some(w.market(REF_PRICE, 50))
        } else {
            None
        };
        let depth = w.unused(w.gov, DEPTH_SIZE);
        let ix = depth_ix(w.gov, depth.pubkey(), money_mint, [MIN_MONEY, DEEP_MONEY, THIN_BPS], reference.map(|m| (w.core, m)), fee);
        w.accepts(vec![ix], &[&depth]);
        let realm = w.unused(w.gov, REALM_SIZE);
        w.realm = realm.pubkey();
        let mut data = vec![0u8];
        for n in [100u64, 50, STEP, 100] {
            data.extend_from_slice(&n.to_le_bytes());
        }
        let ix = Instruction::new_with_bytes(w.gov, &data, vec![AccountMeta::new(w.realm, true), AccountMeta::new_readonly(depth.pubkey(), false)]);
        w.accepts(vec![ix], &[&realm]);
        Lab { w, coin_mint, money_mint, depth: depth.pubkey(), reference }
    }

    fn holds(&mut self, mint: Address, owner: &Address, amount: u64) -> Address {
        let a = Address::new_unique();
        self.w.svm.set_account(a, token_account(&mint, owner, amount)).unwrap();
        a
    }

    fn balance(&self, a: &Address) -> u64 {
        word(&self.w.svm, a, 64)
    }

    fn open_ix(&self, b: &Book, coin: u64, money: u64, bump: u8, token: Address) -> Instruction {
        let mut data = vec![20u8, 2, 0];
        data.extend_from_slice(&5000u64.to_le_bytes());
        data.extend_from_slice(Address::new_unique().as_ref());
        data.extend_from_slice(&[0u8; 32]);
        data.extend_from_slice(&coin.to_le_bytes());
        data.extend_from_slice(&money.to_le_bytes());
        data.push(bump);
        Instruction::new_with_bytes(self.w.gov, &data, vec![
            AccountMeta::new(self.w.realm, false),
            AccountMeta::new(b.proposal, true),
            AccountMeta::new(b.decision, true),
            AccountMeta::new(b.book, true),
            AccountMeta::new_readonly(self.coin_mint, false),
            AccountMeta::new_readonly(self.money_mint, false),
            AccountMeta::new(b.coin_vault, false),
            AccountMeta::new(b.money_vault, false),
            AccountMeta::new_readonly(b.authority, false),
            AccountMeta::new_readonly(b.lp.pubkey(), true),
            AccountMeta::new(b.lp_coin, false),
            AccountMeta::new(b.lp_money, false),
            AccountMeta::new_readonly(token, false),
            AccountMeta::new_readonly(self.depth, false),
            AccountMeta::new_readonly(self.reference.unwrap_or_else(Address::new_unique), false),
        ])
    }

    /// A proposal whose two pools start with `DEPTH` of each kind: price 1.000000 on both sides.
    fn open(&mut self) -> Book {
        self.open_with(DEPTH)
    }

    /// A proposal whose two pools start with `depth` of each kind.
    fn open_with(&mut self, depth: u64) -> Book {
        let (prop, dec, book) = (self.w.unused(self.w.gov, PROPOSAL_SIZE), self.w.unused(self.w.gov, DECISION_SIZE), self.w.unused(self.w.gov, BOOK_SIZE));
        let (authority, bump) = Address::find_program_address(&[b"PGBK", book.pubkey().as_ref()], &self.w.gov);
        let lp = self.w.wallet();
        let b = Book {
            proposal: prop.pubkey(),
            decision: dec.pubkey(),
            book: book.pubkey(),
            authority,
            coin_vault: self.holds(self.coin_mint, &authority, 0),
            money_vault: self.holds(self.money_mint, &authority, 0),
            lp_coin: self.holds(self.coin_mint, &lp.pubkey(), depth),
            lp_money: self.holds(self.money_mint, &lp.pubkey(), depth),
            lp,
        };
        let ix = self.open_ix(&b, depth, depth, bump, token_program());
        self.w.accepts(vec![ix], &[&prop, &dec, &book, &b.lp]);
        b
    }

    fn trader(&mut self, b: &Book, coin: u64, money: u64) -> Trader {
        let key = self.w.wallet();
        self.trader_of(b, key, coin, money)
    }

    /// A stake of this wallet, which may be the pools' owner himself.
    fn trader_of(&mut self, b: &Book, key: Keypair, coin: u64, money: u64) -> Trader {
        let stake = self.w.unused(self.w.gov, STAKE_SIZE);
        let ix = Instruction::new_with_bytes(self.w.gov, &[21], vec![
            AccountMeta::new(stake.pubkey(), true),
            AccountMeta::new_readonly(b.book, false),
            AccountMeta::new_readonly(key.pubkey(), true),
        ]);
        self.w.accepts(vec![ix], &[&stake, &key]);
        let t = Trader { coin: self.holds(self.coin_mint, &key.pubkey(), coin), money: self.holds(self.money_mint, &key.pubkey(), money), stake: stake.pubkey(), key };
        t
    }

    fn kind(&self, b: &Book, t: &Trader, kind: u8) -> (Address, Address, Address) {
        if kind == COIN { (t.coin, self.coin_mint, b.coin_vault) } else { (t.money, self.money_mint, b.money_vault) }
    }

    fn deposit_ix(&self, b: &Book, t: &Trader, kind: u8, x: u64) -> Instruction {
        let (mine, mint, vault) = self.kind(b, t, kind);
        let mut data = vec![22u8, kind];
        data.extend_from_slice(&x.to_le_bytes());
        Instruction::new_with_bytes(self.w.gov, &data, vec![
            AccountMeta::new(b.book, false),
            AccountMeta::new(t.stake, false),
            AccountMeta::new_readonly(t.key.pubkey(), true),
            AccountMeta::new(mine, false),
            AccountMeta::new_readonly(mint, false),
            AccountMeta::new(vault, false),
            AccountMeta::new_readonly(token_program(), false),
        ])
    }

    /// Ops 23 (take out while open, `x`) and 27 (be paid after the decision).
    fn out_ix(&self, b: &Book, t: &Trader, op: u8, kind: u8, x: u64) -> Instruction {
        let (mine, mint, vault) = self.kind(b, t, kind);
        let mut data = vec![op, kind];
        data.extend_from_slice(&x.to_le_bytes());
        Instruction::new_with_bytes(self.w.gov, &data, vec![
            AccountMeta::new(b.book, false),
            AccountMeta::new(t.stake, false),
            AccountMeta::new_readonly(t.key.pubkey(), true),
            AccountMeta::new(mine, false),
            AccountMeta::new_readonly(mint, false),
            AccountMeta::new(vault, false),
            AccountMeta::new_readonly(b.authority, false),
            AccountMeta::new_readonly(token_program(), false),
        ])
    }

    fn swap_ix(&self, b: &Book, t: &Trader, side: u8, way: u8, x: u64) -> Instruction {
        let mut data = vec![24u8, side, way];
        data.extend_from_slice(&x.to_le_bytes());
        data.extend_from_slice(&0u64.to_le_bytes());
        Instruction::new_with_bytes(self.w.gov, &data, vec![
            AccountMeta::new(b.book, false),
            AccountMeta::new(t.stake, false),
            AccountMeta::new_readonly(t.key.pubkey(), true),
            AccountMeta::new_readonly(clock(), false),
        ])
    }

    fn observe_ix(&self, b: &Book) -> Instruction {
        Instruction::new_with_bytes(self.w.gov, &[25], vec![
            AccountMeta::new_readonly(b.proposal, false),
            AccountMeta::new(b.decision, false),
            AccountMeta::new_readonly(self.w.realm, false),
            AccountMeta::new(b.book, false),
            AccountMeta::new_readonly(self.reference.unwrap_or_else(Address::new_unique), false),
            AccountMeta::new_readonly(clock(), false),
        ])
    }

    fn decide_ix(&self, b: &Book) -> Instruction {
        Instruction::new_with_bytes(self.w.gov, &[29], vec![
            AccountMeta::new(b.proposal, false),
            AccountMeta::new(b.decision, false),
            AccountMeta::new_readonly(self.w.realm, false),
            AccountMeta::new_readonly(b.book, false),
        ])
    }

    fn settle_ix(&self, b: &Book) -> Instruction {
        Instruction::new_with_bytes(self.w.gov, &[26], vec![AccountMeta::new(b.book, false), AccountMeta::new_readonly(b.proposal, false)])
    }

    fn lp_ix(&self, b: &Book, who: &Keypair, kind: u8) -> Instruction {
        let (mine, mint, vault) = if kind == COIN { (b.lp_coin, self.coin_mint, b.coin_vault) } else { (b.lp_money, self.money_mint, b.money_vault) };
        Instruction::new_with_bytes(self.w.gov, &[28, kind], vec![
            AccountMeta::new(b.book, false),
            AccountMeta::new_readonly(who.pubkey(), true),
            AccountMeta::new(mine, false),
            AccountMeta::new_readonly(mint, false),
            AccountMeta::new(vault, false),
            AccountMeta::new_readonly(b.authority, false),
            AccountMeta::new_readonly(token_program(), false),
        ])
    }

    fn book(&self, b: &Book, off: usize) -> u64 {
        word(&self.w.svm, &b.book, off)
    }

    fn stake(&self, t: &Trader, off: usize) -> u64 {
        word(&self.w.svm, &t.stake, off)
    }

    fn pass_last(&self, b: &Book) -> u64 {
        word(&self.w.svm, &b.decision, 56)
    }

    fn fail_last(&self, b: &Book) -> u64 {
        word(&self.w.svm, &b.decision, 72)
    }

    fn passed(&self, b: &Book) -> u8 {
        self.w.svm.get_account(&b.proposal).unwrap().data[4]
    }

    /// Read every ten slots to the end of the period, then read once more, decide and settle.
    fn run_to_decision(&mut self, b: &Book, from: u64) {
        let mut slot = from;
        while slot <= 200 {
            set_slot(&mut self.w.svm, slot);
            let ix = self.observe_ix(b);
            self.w.accepts(vec![ix], &[]);
            slot += 10;
        }
        set_slot(&mut self.w.svm, 201);
        // The reading after the end writes the close down; the decision needs it.
        let (o, d, s) = (self.observe_ix(b), self.decide_ix(b), self.settle_ix(b));
        self.w.accepts(vec![o, d, s], &[]);
    }
}

// Offsets in the book and the stake.
const COIN_TOTAL: usize = 232;
const MONEY_TOTAL: usize = 240;
const PASS_COIN: usize = 248;
const PASS_MONEY: usize = 256;
const FAIL_COIN: usize = 264;
const FAIL_MONEY: usize = 272;
const PASS_MARK: usize = 280;
const BENCH_LAST: usize = 336;
const PASS_BURNED: usize = 384;
const FAIL_BURNED: usize = 392;
const MARGIN: usize = 320;
const S_PASS_COIN: usize = 72;
const S_FAIL_COIN: usize = 80;
const S_PASS_MONEY: usize = 88;
const S_FAIL_MONEY: usize = 96;

/// Opening moves the lp's coin and money into vaults that only the program's address can move, and both pools start
/// with the same price. The old fill, where two signers named a price, does not exist in this program.
#[test]
fn opening_fills_the_vaults_and_no_instruction_names_a_price() {
    let mut l = Lab::new();
    let b = l.open();
    assert_eq!((l.balance(&b.coin_vault), l.balance(&b.money_vault)), (DEPTH, DEPTH));
    assert_eq!((l.balance(&b.lp_coin), l.balance(&b.lp_money)), (0, 0));
    assert_eq!((l.book(&b, PASS_COIN), l.book(&b, PASS_MONEY), l.book(&b, FAIL_COIN), l.book(&b, FAIL_MONEY)), (DEPTH, DEPTH, DEPTH, DEPTH));
    assert_eq!((l.pass_last(&b), l.fail_last(&b)), (PRICE, PRICE));

    let (a, c) = (l.trader(&b, 0, 0), l.trader(&b, 0, 0));
    let mut data = vec![10u8, 1];
    data.extend_from_slice(&1_000_000u64.to_le_bytes());
    data.extend_from_slice(&9_000_000u64.to_le_bytes());
    let fill = Instruction::new_with_bytes(l.w.gov, &data, vec![
        AccountMeta::new(b.book, false),
        AccountMeta::new(a.stake, false),
        AccountMeta::new(c.stake, false),
        AccountMeta::new_readonly(a.key.pubkey(), true),
        AccountMeta::new_readonly(c.key.pubkey(), true),
    ]);
    l.w.rejects(vec![fill], &[&a.key, &c.key], BAD_OP, "a fill with a named price");
}

/// Vaults somebody else could move, a vault that is not empty, and a token program with transfer fees are refused.
#[test]
fn vaults_the_program_does_not_control_are_refused() {
    let mut l = Lab::new();
    let (prop, dec, book) = (l.w.unused(l.w.gov, PROPOSAL_SIZE), l.w.unused(l.w.gov, DECISION_SIZE), l.w.unused(l.w.gov, BOOK_SIZE));
    let (authority, bump) = Address::find_program_address(&[b"PGBK", book.pubkey().as_ref()], &l.w.gov);
    let lp = l.w.wallet();
    let (coin_mint, money_mint) = (l.coin_mint, l.money_mint);
    let mut b = Book {
        proposal: prop.pubkey(),
        decision: dec.pubkey(),
        book: book.pubkey(),
        authority,
        coin_vault: l.holds(coin_mint, &lp.pubkey(), 0),
        money_vault: l.holds(money_mint, &authority, 0),
        lp_coin: l.holds(coin_mint, &lp.pubkey(), DEPTH),
        lp_money: l.holds(money_mint, &lp.pubkey(), DEPTH),
        lp,
    };
    let signers = [&prop, &dec, &book];
    let ix = l.open_ix(&b, DEPTH, DEPTH, bump, token_program());
    l.w.rejects(vec![ix], &[signers[0], signers[1], signers[2], &b.lp], BAD_VAULT, "a coin vault the lp can still move");

    b.coin_vault = l.holds(coin_mint, &authority, 5);
    let ix = l.open_ix(&b, DEPTH, DEPTH, bump, token_program());
    l.w.rejects(vec![ix], &[signers[0], signers[1], signers[2], &b.lp], BAD_VAULT, "a vault that already holds something");

    b.coin_vault = l.holds(coin_mint, &authority, 0);
    let ix = l.open_ix(&b, DEPTH, DEPTH, bump.wrapping_sub(1), token_program());
    assert!(l.w.send(vec![ix], &[signers[0], signers[1], signers[2], &b.lp]).is_err(), "another bump is another address");

    let other: Address = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb".parse().unwrap();
    let ix = l.open_ix(&b, DEPTH, DEPTH, bump, other);
    assert!(l.w.send(vec![ix], &[signers[0], signers[1], signers[2], &b.lp]).is_err(), "Token-2022 is not accepted");

    let ix = l.open_ix(&b, DEPTH, DEPTH, bump, token_program());
    l.w.accepts(vec![ix], &[signers[0], signers[1], signers[2], &b.lp]);
}

/// One person, two wallets. Whatever the two do, the price is what the pool holds: one buys, the other sells the
/// same coin back, and the next slot reads what the pool was left with, which is where it started.
#[test]
fn two_wallets_of_one_person_cannot_name_a_price() {
    let mut l = Lab::new();
    let b = l.open();
    let one = l.trader(&b, 0, 400_000_000);
    let two = l.trader(&b, 400_000_000, 0);
    set_slot(&mut l.w.svm, 110);
    let x = 300_000_000;
    let coin_out = out_for(DEPTH, DEPTH, x);
    let ixs = vec![
        l.deposit_ix(&b, &one, MONEY, 400_000_000),
        l.deposit_ix(&b, &two, COIN, 400_000_000),
        l.swap_ix(&b, &one, PASS, BUY, x),
        l.swap_ix(&b, &two, PASS, SELL, coin_out),
    ];
    l.w.accepts(ixs, &[&one.key, &two.key]);
    assert_eq!(l.book(&b, PASS_COIN), DEPTH, "the pool has its coin back");
    let money_back = out_for(DEPTH - coin_out, DEPTH + x, coin_out);
    assert_eq!(l.book(&b, PASS_MONEY), DEPTH + x - money_back);
    assert!(money_back <= x, "the pair of wallets got back no more than it paid: {money_back} of {x}");
    assert!(x - money_back <= 2, "and lost only the rounding");

    set_slot(&mut l.w.svm, 111);
    let ix = l.observe_ix(&b);
    l.w.accepts(vec![ix], &[]);
    let mark = l.book(&b, PASS_MARK);
    assert!(mark >= PRICE && mark - PRICE <= 1, "the pool's own price, back where it was: {mark}");
    assert_eq!(l.pass_last(&b), mark);
    assert_eq!(l.fail_last(&b), PRICE);
}

/// Borrowed money, one transaction. Five times the pool's money is pushed in, the reading is taken while the price
/// stands at 36 times what it was, the coin is sold back and the money leaves again. The reading does not move, and
/// the borrower gets back no more than he put in.
#[test]
fn a_one_slot_borrowed_push_moves_no_reading() {
    let mut l = Lab::new();
    let b = l.open();
    let loan = 5 * DEPTH;
    let t = l.trader(&b, 0, loan);
    set_slot(&mut l.w.svm, 120);
    let coin_out = out_for(DEPTH, DEPTH, loan);
    let money_back = out_for(DEPTH - coin_out, DEPTH + loan, coin_out);
    let ixs = vec![
        l.deposit_ix(&b, &t, MONEY, loan),
        l.swap_ix(&b, &t, PASS, BUY, loan),
        l.observe_ix(&b),
        l.swap_ix(&b, &t, PASS, SELL, coin_out),
        l.out_ix(&b, &t, 23, MONEY, money_back),
    ];
    l.w.accepts(ixs, &[&t.key]);
    assert_eq!(l.book(&b, PASS_MARK), PRICE, "the price written down for slot 120 is the one from before it");
    assert_eq!(l.pass_last(&b), PRICE, "governance counted the old price");
    assert_eq!(word(&l.w.svm, &b.decision, 64), PRICE * 20, "twenty slots at the old price");
    assert!(money_back <= loan && loan - money_back <= 40, "the loan comes back short by rounding only: {}", loan - money_back);
    assert_eq!(l.balance(&t.money), money_back);

    set_slot(&mut l.w.svm, 121);
    let ix = l.observe_ix(&b);
    l.w.accepts(vec![ix], &[]);
    let mark = l.book(&b, PASS_MARK);
    assert!(mark >= PRICE && mark - PRICE <= 1, "and the next slot reads the pool back where it was: {mark}");
}

/// A push that is left standing across a slot IS read, one step per reading. This is the limit of the defence: money
/// that stays is counted.
#[test]
fn a_push_left_across_a_slot_counts_one_step_at_a_time() {
    let mut l = Lab::new();
    let b = l.open();
    let t = l.trader(&b, 0, DEPTH);
    set_slot(&mut l.w.svm, 110);
    let ixs = vec![l.deposit_ix(&b, &t, MONEY, DEPTH), l.swap_ix(&b, &t, PASS, BUY, DEPTH)];
    l.w.accepts(ixs, &[&t.key]);
    for (slot, steps) in [(111u64, 1u64), (112, 2), (113, 3)] {
        set_slot(&mut l.w.svm, slot);
        let ix = l.observe_ix(&b);
        l.w.accepts(vec![ix], &[]);
        assert_eq!(l.pass_last(&b), PRICE + steps * STEP, "slot {slot}");
        assert_eq!(l.fail_last(&b), PRICE);
    }
    assert_eq!(l.book(&b, PASS_MARK), 4 * PRICE, "the pool itself says four times the price");
}

/// Liquidity is locked while the proposal is open, and only its owner takes it afterwards. A whole set is money the
/// whole time.
#[test]
fn liquidity_is_locked_until_the_decision() {
    let mut l = Lab::new();
    let b = l.open();
    let lp = b.lp.insecure_clone();
    let ix = l.lp_ix(&b, &lp, COIN);
    l.w.rejects(vec![ix], &[&lp], NOT_DECIDED, "the owner takes liquidity out while the proposal is open");

    let t = l.trader(&b, 0, 1_000);
    let ixs = vec![l.deposit_ix(&b, &t, MONEY, 1_000), l.out_ix(&b, &t, 23, MONEY, 400)];
    l.w.accepts(ixs, &[&t.key]);
    assert_eq!((l.balance(&t.money), l.stake(&t, S_PASS_MONEY), l.stake(&t, S_FAIL_MONEY)), (400, 600, 600));
    let ix = l.out_ix(&b, &t, 23, MONEY, 601);
    l.w.rejects(vec![ix], &[&t.key], INSUFFICIENT, "more than the stake holds");
    let ix = l.out_ix(&b, &t, 27, MONEY, 0);
    l.w.rejects(vec![ix], &[&t.key], NOT_DECIDED, "a payout before the decision");

    l.run_to_decision(&b, 110);
    assert_eq!(l.passed(&b), 3, "nobody traded, so pass did not beat fail");
    let ix = l.swap_ix(&b, &t, PASS, BUY, 100);
    l.w.rejects(vec![ix], &[&t.key], NOT_OPEN, "a trade after the decision");
    let stranger = l.w.wallet();
    let ix = l.lp_ix(&b, &stranger, COIN);
    l.w.rejects(vec![ix], &[&stranger], NOT_LP, "somebody else takes the liquidity");
    let ixs = vec![l.lp_ix(&b, &lp, COIN), l.lp_ix(&b, &lp, MONEY), l.out_ix(&b, &t, 27, MONEY, 0)];
    l.w.accepts(ixs, &[&lp, &t.key]);
    assert_eq!((l.balance(&b.lp_coin), l.balance(&b.lp_money)), (DEPTH, DEPTH));
    assert_eq!(l.balance(&t.money), 1_000);
    assert_eq!((l.balance(&b.coin_vault), l.balance(&b.money_vault)), (0, 0), "everything is paid and the vaults are empty");
    assert_eq!((l.book(&b, COIN_TOTAL), l.book(&b, MONEY_TOTAL)), (0, 0));
}

/// A whole life with a buyer on the pass side that stays. The proposal passes, the pass side is paid, and what the
/// vaults pay out is exactly what was paid in: the buyer's coin comes out of the pool owner's.
#[test]
fn a_proposal_passes_and_every_claim_is_paid_from_the_vaults() {
    let mut l = Lab::new();
    let b = l.open();
    let lp = b.lp.insecure_clone();
    let t = l.trader(&b, 0, 100_000_000);
    set_slot(&mut l.w.svm, 105);
    let x = 100_000_000;
    let coin_out = out_for(DEPTH, DEPTH, x);
    let ixs = vec![l.deposit_ix(&b, &t, MONEY, x), l.swap_ix(&b, &t, PASS, BUY, x)];
    l.w.accepts(ixs, &[&t.key]);
    assert_eq!((l.stake(&t, S_PASS_COIN), l.stake(&t, S_PASS_MONEY), l.stake(&t, S_FAIL_COIN), l.stake(&t, S_FAIL_MONEY)), (coin_out, 0, 0, x));
    // While open, each side's claims add up to what the vault owes.
    assert_eq!(l.book(&b, PASS_COIN) + l.stake(&t, S_PASS_COIN), l.book(&b, COIN_TOTAL));
    assert_eq!(l.book(&b, FAIL_COIN) + l.stake(&t, S_FAIL_COIN), l.book(&b, COIN_TOTAL));
    assert_eq!(l.book(&b, PASS_MONEY) + l.stake(&t, S_PASS_MONEY), l.book(&b, MONEY_TOTAL));
    assert_eq!(l.book(&b, FAIL_MONEY) + l.stake(&t, S_FAIL_MONEY), l.book(&b, MONEY_TOTAL));

    l.run_to_decision(&b, 110);
    assert_eq!(l.passed(&b), 1, "pass stood about 21% above fail for the period");
    let ixs = vec![l.out_ix(&b, &t, 27, COIN, 0), l.out_ix(&b, &t, 27, MONEY, 0), l.lp_ix(&b, &lp, COIN), l.lp_ix(&b, &lp, MONEY)];
    l.w.accepts(ixs, &[&t.key, &lp]);
    assert_eq!((l.balance(&t.coin), l.balance(&t.money)), (coin_out, 0), "the buyer has the coin he bought and no money");
    assert_eq!((l.balance(&b.lp_coin), l.balance(&b.lp_money)), (DEPTH - coin_out, DEPTH + x), "the pool owner has the rest");
    assert_eq!((l.balance(&b.coin_vault), l.balance(&b.money_vault)), (0, 0));
    let again = l.out_ix(&b, &t, 27, COIN, 0);
    l.w.accepts(vec![again], &[&t.key]);
    assert_eq!(l.balance(&t.coin), coin_out, "a second payout pays nothing");
}

/// The hole that was open: push the FAIL price down, let pass beat fail, get everything back because the fail side
/// is void. It no longer decides anything: the pass side never stood above the price the pools were opened at, so the
/// proposal fails, the fail side is the one that happened, and what he sold there stays sold (`PercGov.fail_side_alone_passes_nothing`).
#[test]
fn a_push_on_the_fail_side_alone_passes_nothing() {
    let mut l = Lab::new();
    let b = l.open();
    let t = l.trader(&b, 400_000_000, 0);
    set_slot(&mut l.w.svm, 105);
    let x = 400_000_000;
    let ixs = vec![l.deposit_ix(&b, &t, COIN, x), l.swap_ix(&b, &t, FAIL, SELL, x)];
    l.w.accepts(ixs, &[&t.key]);
    assert_eq!(l.stake(&t, S_FAIL_COIN), 0, "all his fail-side coin is sold into the fail pool");

    l.run_to_decision(&b, 110);
    assert!(word(&l.w.svm, &b.decision, 64) > word(&l.w.svm, &b.decision, 80), "the pass average does beat the pushed-down fail average");
    assert_eq!(l.passed(&b), 3, "and the proposal fails all the same: nothing was paid on the pass side");
    let ix = l.out_ix(&b, &t, 27, COIN, 0);
    l.w.accepts(vec![ix], &[&t.key]);
    assert_eq!(l.balance(&t.coin), 0, "the fail side happened, so the sale he made there is final");
}

/// The decision that looks at the two averages only (op 5 of the other programs) cannot be asked for here.
#[test]
fn the_old_decision_is_not_in_this_program() {
    let mut l = Lab::new();
    let b = l.open();
    set_slot(&mut l.w.svm, 201);
    let old = Instruction::new_with_bytes(l.w.gov, &[5], vec![
        AccountMeta::new(b.proposal, false),
        AccountMeta::new(b.decision, false),
        AccountMeta::new_readonly(l.w.realm, false),
    ]);
    l.w.rejects(vec![old], &[], BAD_OP, "the decision without the earned test");
    assert_eq!(l.passed(&b), 0);
}

/// A proposal nobody traded stays at the opening price on both sides and fails.
#[test]
fn an_untraded_proposal_fails() {
    let mut l = Lab::new();
    let b = l.open();
    l.run_to_decision(&b, 110);
    assert_eq!(l.passed(&b), 3);
}

/// Sold back before the close. A buyer lifts the pass price, holds it for almost the whole period so that both
/// averages say "pass", and sells everything back five slots before the end. The close is back at the opening price
/// and the proposal fails (`PercGov.sold_back_fails`).
#[test]
fn a_push_sold_back_before_the_close_passes_nothing() {
    let mut l = Lab::new();
    let b = l.open();
    let t = l.trader(&b, 0, 100_000_000);
    set_slot(&mut l.w.svm, 105);
    let x = 100_000_000;
    let ixs = vec![l.deposit_ix(&b, &t, MONEY, x), l.swap_ix(&b, &t, PASS, BUY, x)];
    l.w.accepts(ixs, &[&t.key]);
    let mut slot = 110;
    while slot <= 190 {
        set_slot(&mut l.w.svm, slot);
        let ix = l.observe_ix(&b);
        l.w.accepts(vec![ix], &[]);
        slot += 10;
    }
    set_slot(&mut l.w.svm, 195);
    let bought = l.stake(&t, S_PASS_COIN);
    let ix = l.swap_ix(&b, &t, PASS, SELL, bought);
    l.w.accepts(vec![ix], &[&t.key]);
    l.run_to_decision(&b, 196);
    let (pass_acc, fail_acc, slots) = (word(&l.w.svm, &b.decision, 64), word(&l.w.svm, &b.decision, 80), word(&l.w.svm, &b.decision, 48));
    assert!(pass_acc * 10_000 > fail_acc * 10_100, "the pass average beats the fail average by more than the margin");
    assert!(pass_acc * 10_000 > PRICE * slots * 10_100, "and stands above the opening price by more than the margin");
    assert!(l.book(&b, PASS_MARK) <= PRICE, "but the pass pool closed at the opening price or under it");
    assert_eq!(l.passed(&b), 3, "so the proposal fails");
}

/// From the end of the period nobody trades, so the close cannot be moved and a position cannot be sold back.
#[test]
fn nobody_trades_from_the_end_of_the_period() {
    let mut l = Lab::new();
    let b = l.open();
    let t = l.trader(&b, 0, 100_000_000);
    set_slot(&mut l.w.svm, 199);
    let x = 50_000_000;
    let ixs = vec![l.deposit_ix(&b, &t, MONEY, 2 * x), l.swap_ix(&b, &t, PASS, BUY, x)];
    l.w.accepts(ixs, &[&t.key]);
    set_slot(&mut l.w.svm, 200);
    let buy = l.swap_ix(&b, &t, PASS, BUY, x);
    l.w.rejects(vec![buy], &[&t.key], CLOSED, "a buy in the slot the period ends");
    let sell = l.swap_ix(&b, &t, PASS, SELL, 1);
    l.w.rejects(vec![sell], &[&t.key], CLOSED, "a sale in the slot the period ends");
}

/// The decision needs the close: until somebody has read the pools at or after the end, it is refused.
#[test]
fn no_decision_before_the_close_is_written_down() {
    let mut l = Lab::new();
    let b = l.open();
    set_slot(&mut l.w.svm, 190);
    let ix = l.observe_ix(&b);
    l.w.accepts(vec![ix], &[]);
    set_slot(&mut l.w.svm, 201);
    let ix = l.decide_ix(&b);
    l.w.rejects(vec![ix], &[], TOO_EARLY, "a decision on a book last written down before the end");
    let ixs = vec![l.observe_ix(&b), l.decide_ix(&b)];
    l.w.accepts(ixs, &[]);
    assert_eq!(l.passed(&b), 3);
}

/// A pool under the realm's minimum is refused, and so is a depth record the realm does not name.
#[test]
fn a_pool_under_the_minimum_is_refused() {
    let mut l = Lab::new();
    let (prop, dec, book) = (l.w.unused(l.w.gov, PROPOSAL_SIZE), l.w.unused(l.w.gov, DECISION_SIZE), l.w.unused(l.w.gov, BOOK_SIZE));
    let (authority, bump) = Address::find_program_address(&[b"PGBK", book.pubkey().as_ref()], &l.w.gov);
    let lp = l.w.wallet();
    let (coin_mint, money_mint) = (l.coin_mint, l.money_mint);
    let b = Book {
        proposal: prop.pubkey(),
        decision: dec.pubkey(),
        book: book.pubkey(),
        authority,
        coin_vault: l.holds(coin_mint, &authority, 0),
        money_vault: l.holds(money_mint, &authority, 0),
        lp_coin: l.holds(coin_mint, &lp.pubkey(), DEPTH),
        lp_money: l.holds(money_mint, &lp.pubkey(), DEPTH),
        lp,
    };
    let ix = l.open_ix(&b, MIN_MONEY - 1, MIN_MONEY - 1, bump, token_program());
    l.w.rejects(vec![ix], &[&prop, &dec, &book, &b.lp], TOO_THIN, "pools one unit under the minimum");

    // A laxer depth record of somebody's own making.
    let lax = l.w.unused(l.w.gov, DEPTH_SIZE);
    let ix = depth_ix(l.w.gov, lax.pubkey(), money_mint, [1, 1, 0], None, [0, 0]);
    l.w.accepts(vec![ix], &[&lax]);
    let real = l.depth;
    l.depth = lax.pubkey();
    let ix = l.open_ix(&b, MIN_MONEY - 1, MIN_MONEY - 1, bump, token_program());
    l.w.rejects(vec![ix], &[&prop, &dec, &book, &b.lp], TOO_THIN, "a depth record the realm does not name");
    l.depth = real;
    let ix = l.open_ix(&b, MIN_MONEY, MIN_MONEY, bump, token_program());
    l.w.accepts(vec![ix], &[&prop, &dec, &book, &b.lp]);
    assert_eq!(l.book(&b, MARGIN), 100 + THIN_BPS, "a thin pool is decided with the extra margin");
}

/// The same push, a tenth of the pool's money bought and held to the close: about 21% above the opening price. A
/// deep pool passes on the realm's 1%. A thin pool needs 21% and fails.
#[test]
fn a_thin_pool_needs_a_larger_margin() {
    for (depth, margin, outcome) in [(DEPTH, 100, 1u8), (DEPTH / 2, 100 + THIN_BPS, 3u8)] {
        let mut l = Lab::new();
        let b = l.open_with(depth);
        assert_eq!(l.book(&b, MARGIN), margin);
        let x = depth / 10;
        let t = l.trader(&b, 0, x);
        set_slot(&mut l.w.svm, 101);
        let ixs = vec![l.deposit_ix(&b, &t, MONEY, x), l.swap_ix(&b, &t, PASS, BUY, x)];
        l.w.accepts(ixs, &[&t.key]);
        l.run_to_decision(&b, 110);
        assert_eq!(l.passed(&b), outcome, "pools of {depth}");
    }
}

/// A falling market. The coin loses 1% every five slots on the reference market. The pass pool is sold 2% down and
/// the fail pool 10% down, so the proposal is the better of the two, and it still ends under its opening price.
/// `fall` says whether the reference really fell. Returns what was decided and the last rebased opening price.
fn falling_market(l: &mut Lab, fall: bool) -> (u8, u64) {
    let b = l.open();
    let t = l.trader(&b, 100_000_000, 0);
    set_slot(&mut l.w.svm, 101);
    let ixs = vec![l.deposit_ix(&b, &t, COIN, 64_250_000), l.swap_ix(&b, &t, PASS, SELL, 10_150_000), l.swap_ix(&b, &t, FAIL, SELL, 54_100_000)];
    l.w.accepts(ixs, &[&t.key]);
    let (mut slot, mut price) = (105, REF_PRICE);
    while slot <= 200 {
        set_slot(&mut l.w.svm, slot);
        if let Some(m) = l.reference {
            price = if fall { price - price / 100 } else { price + price / 200 };
            l.w.post(m, price);
        }
        let ix = l.observe_ix(&b);
        l.w.accepts(vec![ix], &[]);
        slot += 5;
    }
    set_slot(&mut l.w.svm, 201);
    let (o, d, s) = (l.observe_ix(&b), l.decide_ix(&b), l.settle_ix(&b));
    l.w.accepts(vec![o, d, s], &[]);
    let (pass_acc, fail_acc) = (word(&l.w.svm, &b.decision, 64), word(&l.w.svm, &b.decision, 80));
    assert!(pass_acc * 10_000 > fail_acc * 10_100, "pass beats fail by more than the margin");
    assert!(l.book(&b, PASS_MARK) < PRICE, "and the pass pool closed under its opening price");
    (l.passed(&b), l.book(&b, BENCH_LAST))
}

/// Without a reference, and with a reference that did not fall, the better proposal fails in a falling market. With a
/// reference that fell with the coin it passes: the opening price followed the reference down.
#[test]
fn a_falling_market_is_told_from_a_bad_proposal_by_the_reference() {
    let mut none = Lab::new();
    assert_eq!(falling_market(&mut none, true), (3, PRICE), "no reference: the opening price stands, the proposal fails");

    let mut rose = Lab::with_reference();
    assert_eq!(falling_market(&mut rose, false), (3, PRICE), "a reference that rose never lifts the opening price, and gives no relief");

    let mut fell = Lab::with_reference();
    let (passed, bench) = falling_market(&mut fell, true);
    assert_eq!(passed, 1, "a reference that fell about 18% lets the better proposal pass");
    assert!(bench < PRICE * 83 / 100 && bench > PRICE * 81 / 100, "the opening price followed it down, to {bench}");
}

/// The reference is the one market the realm names: another market of the same engine is refused, at opening and at
/// a reading, and a reference with no usable price at opening is refused.
#[test]
fn only_the_realms_reference_market_is_read() {
    let mut l = Lab::with_reference();
    let real = l.reference.unwrap();
    let other = l.w.market(1_000_000, 50);
    let b = l.open();
    set_slot(&mut l.w.svm, 110);
    l.w.post(real, REF_PRICE);
    l.reference = Some(other);
    let ix = l.observe_ix(&b);
    l.w.rejects(vec![ix], &[], BAD_REF, "a reading with another market as the reference");
    l.reference = Some(real);
    let ix = l.observe_ix(&b);
    l.w.accepts(vec![ix], &[]);

    // A stale reference gives no relief, and does not stop the reading.
    set_slot(&mut l.w.svm, 190);
    let ix = l.observe_ix(&b);
    l.w.accepts(vec![ix], &[]);
    assert_eq!(l.book(&b, BENCH_LAST), PRICE, "a price 80 slots old is not used");

    // And a new proposal cannot be opened on a stale reference.
    let (prop, dec, book) = (l.w.unused(l.w.gov, PROPOSAL_SIZE), l.w.unused(l.w.gov, DECISION_SIZE), l.w.unused(l.w.gov, BOOK_SIZE));
    let (authority, bump) = Address::find_program_address(&[b"PGBK", book.pubkey().as_ref()], &l.w.gov);
    let lp = l.w.wallet();
    let (coin_mint, money_mint) = (l.coin_mint, l.money_mint);
    let n = Book {
        proposal: prop.pubkey(),
        decision: dec.pubkey(),
        book: book.pubkey(),
        authority,
        coin_vault: l.holds(coin_mint, &authority, 0),
        money_vault: l.holds(money_mint, &authority, 0),
        lp_coin: l.holds(coin_mint, &lp.pubkey(), DEPTH),
        lp_money: l.holds(money_mint, &lp.pubkey(), DEPTH),
        lp,
    };
    let ix = l.open_ix(&n, DEPTH, DEPTH, bump, token_program());
    l.w.rejects(vec![ix], &[&prop, &dec, &book, &n.lp], BAD_REF, "a proposal opened on a reference with a stale price");
}

/// The fee of a buy, rounded up: the rule of `PercGov/Earned.lean`, `fee`.
fn fee_of(x: u64, bps: u64) -> u64 {
    x - (x as u128 * (10_000 - bps as u128) / 10_000) as u64
}

/// The hole that was left: a buyer lifts the pass price, holds it to the close and keeps the coin, and nobody trades
/// against him. Every test on prices says "pass". The realm asks for 2.000000 of fees on the pass side and his one
/// buy paid 1.000000, so the proposal fails (`PercGov.unpaid_fails`).
#[test]
fn an_unopposed_buyer_who_holds_to_the_close_must_have_paid() {
    let mut l = Lab::with_fee(100, 2_000_000);
    let b = l.open();
    let x = 100_000_000;
    let t = l.trader(&b, 0, x);
    set_slot(&mut l.w.svm, 105);
    let ixs = vec![l.deposit_ix(&b, &t, MONEY, x), l.swap_ix(&b, &t, PASS, BUY, x)];
    l.w.accepts(ixs, &[&t.key]);
    assert_eq!(fee_of(x, 100), 1_000_000);
    assert_eq!(l.book(&b, PASS_BURNED), 1_000_000, "one percent of the buy is nobody's from now on");
    assert_eq!(l.book(&b, PASS_MONEY), DEPTH + x - 1_000_000, "and the pool got the rest");
    assert_eq!(l.stake(&t, S_PASS_COIN), out_for(DEPTH, DEPTH, x - 1_000_000));
    l.run_to_decision(&b, 110);
    let (pass_acc, fail_acc, slots) = (word(&l.w.svm, &b.decision, 64), word(&l.w.svm, &b.decision, 80), word(&l.w.svm, &b.decision, 48));
    assert!(pass_acc * 10_000 > fail_acc * 10_100, "the pass average beats the fail average by more than the margin");
    assert!(pass_acc * 10_000 > PRICE * slots * 10_100, "it stands above the opening price by more than the margin");
    assert!(l.book(&b, PASS_MARK) * 10_000 > PRICE * 10_100, "and the pass pool closed above it");
    assert_eq!(l.passed(&b), 3, "but the pass side has cost less than the realm asks, so the proposal fails");
}

/// The pools' owner pushes his own pool: what he pays for the coin goes to himself. He buys, sells back and buys
/// again to reach the realm's minimum, holds to the close, and the proposal passes. When everybody is paid he has
/// all his coin back and all his money back except the fees, and those sit in the vault where no instruction takes
/// them. Passing cost him exactly what the book counted, and at least what the realm asks.
#[test]
fn the_pools_owner_pushing_his_own_pool_pays_the_fees_and_nobody_gets_them() {
    let min_burn = 1_500_000;
    let mut l = Lab::with_fee(100, min_burn);
    let b = l.open();
    let lp = b.lp.insecure_clone();
    let x = 100_000_000;
    let t = l.trader_of(&b, lp.insecure_clone(), 0, 2 * x);
    set_slot(&mut l.w.svm, 101);
    let ixs = vec![l.deposit_ix(&b, &t, MONEY, 2 * x), l.swap_ix(&b, &t, PASS, BUY, x)];
    l.w.accepts(ixs, &[&t.key]);
    let bought = l.stake(&t, S_PASS_COIN);
    let ix = l.swap_ix(&b, &t, PASS, SELL, bought);
    l.w.accepts(vec![ix], &[&t.key]);
    assert_eq!(l.book(&b, PASS_BURNED), 1_000_000, "selling back gives no fee back");
    let all = l.stake(&t, S_PASS_MONEY);
    let ix = l.swap_ix(&b, &t, PASS, BUY, all);
    l.w.accepts(vec![ix], &[&t.key]);
    let burned = l.book(&b, PASS_BURNED);
    assert_eq!(burned, 1_000_000 + fee_of(all, 100));
    assert!(burned >= min_burn);
    assert_eq!(l.book(&b, FAIL_BURNED), 0);
    // While open, each side's money claims and the fees taken there add up to what the vault owes.
    assert_eq!(l.book(&b, PASS_MONEY) + l.stake(&t, S_PASS_MONEY) + burned, l.book(&b, MONEY_TOTAL));
    assert_eq!(l.book(&b, FAIL_MONEY) + l.stake(&t, S_FAIL_MONEY), l.book(&b, MONEY_TOTAL));

    l.run_to_decision(&b, 110);
    assert_eq!(l.passed(&b), 1, "held to the close and paid for");
    let ixs = vec![l.out_ix(&b, &t, 27, COIN, 0), l.out_ix(&b, &t, 27, MONEY, 0), l.lp_ix(&b, &lp, COIN), l.lp_ix(&b, &lp, MONEY)];
    l.w.accepts(ixs, &[&lp]);
    assert_eq!(l.balance(&t.coin) + l.balance(&b.lp_coin), DEPTH, "he has every coin back");
    assert_eq!(l.balance(&t.money) + l.balance(&b.lp_money), DEPTH + 2 * x - burned, "and every unit of money except the fees");
    assert_eq!((l.balance(&b.coin_vault), l.balance(&b.money_vault)), (0, burned), "the fees are what is left in the vault");
    // Nobody has a claim on them: a second payout of either kind, to the owner or to the stake, pays nothing.
    let ixs = vec![l.out_ix(&b, &t, 27, MONEY, 0), l.lp_ix(&b, &lp, MONEY)];
    l.w.accepts(ixs, &[&lp]);
    assert_eq!(l.balance(&b.money_vault), burned);
    assert_eq!(l.book(&b, MONEY_TOTAL), burned, "the book still counts them, and no instruction pays them");
}

/// A fee on the side that does not happen comes back with the trade. A buyer pays the fee on the pass side and sells
/// back before the end; the proposal fails, the fail side is paid, and he has all his money.
#[test]
fn a_fee_on_the_side_that_does_not_happen_comes_back() {
    let mut l = Lab::with_fee(100, 0);
    let b = l.open();
    let lp = b.lp.insecure_clone();
    let x = 100_000_000;
    let t = l.trader(&b, 0, x);
    set_slot(&mut l.w.svm, 105);
    let ixs = vec![l.deposit_ix(&b, &t, MONEY, x), l.swap_ix(&b, &t, PASS, BUY, x)];
    l.w.accepts(ixs, &[&t.key]);
    set_slot(&mut l.w.svm, 150);
    let bought = l.stake(&t, S_PASS_COIN);
    let ix = l.swap_ix(&b, &t, PASS, SELL, bought);
    l.w.accepts(vec![ix], &[&t.key]);
    assert_eq!(l.book(&b, PASS_BURNED), 1_000_000);
    l.run_to_decision(&b, 151);
    assert_eq!(l.passed(&b), 3);
    let ixs = vec![l.out_ix(&b, &t, 27, MONEY, 0), l.lp_ix(&b, &lp, COIN), l.lp_ix(&b, &lp, MONEY)];
    l.w.accepts(ixs, &[&t.key, &lp]);
    assert_eq!(l.balance(&t.money), x, "the fail side happened: his pass-side trades and their fee are void");
    assert_eq!((l.balance(&b.coin_vault), l.balance(&b.money_vault)), (0, 0), "and nothing is left in the vaults");
}

/// A realm cannot ask for fees that no buy can pay, nor take more than a tenth.
#[test]
fn a_minimum_without_a_fee_and_a_fee_over_a_tenth_are_refused() {
    let mut l = Lab::new();
    let money_mint = l.money_mint;
    let d = l.w.unused(l.w.gov, DEPTH_SIZE);
    let ix = depth_ix(l.w.gov, d.pubkey(), money_mint, [MIN_MONEY, DEEP_MONEY, THIN_BPS], None, [0, 1]);
    l.w.rejects(vec![ix], &[&d], BAD_RULE, "a minimum with no fee");
    let ix = depth_ix(l.w.gov, d.pubkey(), money_mint, [MIN_MONEY, DEEP_MONEY, THIN_BPS], None, [1_001, 0]);
    l.w.rejects(vec![ix], &[&d], BAD_RULE, "a fee over a tenth");
    let ix = depth_ix(l.w.gov, d.pubkey(), money_mint, [MIN_MONEY, DEEP_MONEY, THIN_BPS], None, [1_000, 1]);
    l.w.accepts(vec![ix], &[&d]);
}

/// The slot comes from the Clock sysvar account and from nothing else: an account of somebody's own making that
/// says the period is not over is refused.
#[test]
fn only_the_real_clock_account_tells_the_slot() {
    let mut l = Lab::new();
    let b = l.open();
    let t = l.trader(&b, 0, 100_000_000);
    set_slot(&mut l.w.svm, 250);
    let fake = Address::new_unique();
    let mut data = vec![0u8; 40];
    data[0..8].copy_from_slice(&150u64.to_le_bytes());
    l.w.svm.set_account(fake, Account { lamports: 1_000_000_000, data, owner: Address::new_unique(), executable: false, rent_epoch: 0 }).unwrap();
    let dep = l.deposit_ix(&b, &t, MONEY, 100_000_000);
    let mut swap = l.swap_ix(&b, &t, PASS, BUY, 100_000_000);
    swap.accounts[3] = AccountMeta::new_readonly(fake, false);
    let err = l.w.send(vec![dep, swap], &[&t.key]).expect_err("a trade after the end, with a clock of the trader's own");
    assert!(err.contains("InvalidArgument"), "{err}");
    let mut read = l.observe_ix(&b);
    read.accounts[5] = AccountMeta::new_readonly(fake, false);
    let err = l.w.send(vec![read], &[]).expect_err("a reading with a clock of somebody's own");
    assert!(err.contains("InvalidArgument"), "{err}");
}
