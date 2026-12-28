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

const BOOK_SIZE: usize = 312;
const STAKE_SIZE: usize = 104;
const BAD_OP: u32 = 805;
const BAD_VAULT: u32 = 820;
const NOT_LP: u32 = 823;
const COIN: u8 = 1;
const MONEY: u8 = 2;
const BUY: u8 = 1;
const SELL: u8 = 2;
const PRICE: u64 = 1_000_000;
const STEP: u64 = 4_000;
const DEPTH: u64 = 1_000_000_000;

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
}

impl Lab {
    /// A realm: pass must beat fail by 1%, 50 slots of readings, one step is 0.4%, the period is 100 slots, and the
    /// clock starts at slot 100.
    fn new() -> Self {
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
        let realm = w.unused(w.gov, REALM_SIZE);
        w.realm = realm.pubkey();
        let mut data = vec![0u8];
        for n in [100u64, 50, STEP, 100] {
            data.extend_from_slice(&n.to_le_bytes());
        }
        let ix = Instruction::new_with_bytes(w.gov, &data, vec![AccountMeta::new(w.realm, true), AccountMeta::new_readonly(Address::new_unique(), false)]);
        w.accepts(vec![ix], &[&realm]);
        Lab { w, coin_mint, money_mint }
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
        ])
    }

    /// A proposal whose two pools start with `DEPTH` of each kind: price 1.000000 on both sides.
    fn open(&mut self) -> Book {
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
            lp_coin: self.holds(self.coin_mint, &lp.pubkey(), DEPTH),
            lp_money: self.holds(self.money_mint, &lp.pubkey(), DEPTH),
            lp,
        };
        let ix = self.open_ix(&b, DEPTH, DEPTH, bump, token_program());
        self.w.accepts(vec![ix], &[&prop, &dec, &book, &b.lp]);
        b
    }

    fn trader(&mut self, b: &Book, coin: u64, money: u64) -> Trader {
        let key = self.w.wallet();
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
        ])
    }

    fn observe_ix(&self, b: &Book) -> Instruction {
        Instruction::new_with_bytes(self.w.gov, &[25], vec![
            AccountMeta::new_readonly(b.proposal, false),
            AccountMeta::new(b.decision, false),
            AccountMeta::new_readonly(self.w.realm, false),
            AccountMeta::new(b.book, false),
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

    /// Read every ten slots to the end of the period, then decide and settle.
    fn run_to_decision(&mut self, b: &Book, from: u64) {
        let mut slot = from;
        while slot <= 200 {
            set_slot(&mut self.w.svm, slot);
            let ix = self.observe_ix(b);
            self.w.accepts(vec![ix], &[]);
            slot += 10;
        }
        set_slot(&mut self.w.svm, 201);
        let (d, s) = (self.decide_ix(b), self.settle_ix(b));
        self.w.accepts(vec![d, s], &[]);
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
