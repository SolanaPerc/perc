//! Limit orders beside a pool: percolator-lean's own LimitBook program in LiteSVM, a Solana machine in memory.
//!
//! Three compiled programs run here, built by `build.sh` from the engine's public source: Core, which holds the money
//! and the positions; PropAmm, the pool; and LimitBook, a book of up to eight orders that belongs to one trader.
//! Prices are set with Core's own Op 4 and the test's key. Offsets are those of the engine's `Records.lean` files.
#![cfg(test)]

use litesvm::LiteSVM;
use sha2::{Digest, Sha256};
use solana_account::Account;
use solana_address::Address;
use solana_clock::Clock;
use solana_instruction::error::InstructionError::{self, Custom, InvalidArgument};
use solana_instruction::{AccountMeta, Instruction};
use solana_keypair::Keypair;
use solana_message::Message;
use solana_signer::Signer;
use solana_transaction::Transaction;

const TOKEN: Address = Address::from_str_const("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const SYSTEM: Address = Address::from_str_const("11111111111111111111111111111111");
const INSTRUCTIONS: Address = Address::from_str_const("Sysvar1nstructions1111111111111111111111111");
const NOBODY: Address = Address::new_from_array([0; 32]);

/// One dollar, and one contract: both have six decimals.
const U: u64 = 1_000_000;
/// The first price of every market here.
const PRICE: u64 = 100 * U;

// ---- made-up, round market terms ----
const IM_BPS: u64 = 1_000;
const MM_BPS: u64 = 600;
const FEE_BPS: u64 = 10;
const MOVE_BPS: u64 = 100;
/// The pool quotes this far from the price.
const HALF_SPREAD_BPS: u64 = 30;
/// Contracts that may be open on each side of the first market.
const ROOM: u64 = 1_000 * U;

// ---- sizes and places in the accounts ----
const DEX_SIZE: usize = 80;
const MARKET_SIZE: usize = 472;
const PORTFOLIO_HEAD: usize = 136;
const LEG_SIZE: usize = 96;
const PORTFOLIO_SIZE: usize = PORTFOLIO_HEAD + 8 * LEG_SIZE;
const POOL_SIZE: usize = 776;
const BOOK_SIZE: usize = 896;
const M_ID: usize = 8;
const M_PRICE: usize = 280;
const M_OI_LONG: usize = 320;
const M_OI_SHORT: usize = 328;
/// The four pots of a market: realized gains, cross-margin buffer, bankruptcy buffer, collected fees.
const M_POTS: [usize; 4] = [360, 368, 392, M_FEES];
const M_FEES: usize = 400;
const P_FREE: usize = 104;
const P_LOCKED: usize = 112;

// ---- orders of a book ----
const LIMIT: u8 = 0;
const STOP: u8 = 1;
const TAKE_PROFIT: u8 = 2;
const REDUCE_ONLY: u8 = 4;
const NO_LINK: u8 = 0xFF;

// ---- refusals ----
const OWNER_MISMATCH: InstructionError = Custom(111);
const TOO_MUCH_OPEN: InstructionError = Custom(114);
const NO_MATCHING_ORDER: InstructionError = Custom(301);
/// The price is worse than the taker's limit.
const WORSE_THAN_ASKED: InstructionError = InvalidArgument;

#[derive(Clone, Copy)]
struct Order { place: u8, kind: u8, buys: bool, flags: u8, link: u8, limit: u64, trigger: u64, qty: u64, slip_bps: u64 }

fn limit(place: u8, buys: bool, qty: u64, limit: u64) -> Order {
    Order { place, kind: LIMIT, buys, flags: 0, link: NO_LINK, limit, trigger: 0, qty, slip_bps: 0 }
}
/// An order that waits for a price and then only closes. It gives up to `slip_bps` from the price of that moment.
fn waits(place: u8, kind: u8, buys: bool, qty: u64, trigger: u64, slip_bps: u64) -> Order {
    Order { place, kind, buys, flags: REDUCE_ONLY, link: NO_LINK, limit: 0, trigger, qty, slip_bps }
}

struct User { key: Keypair, account: Address }
/// Whoever stands on the other side of a trade: a trading account, and the program and account that answer for it.
#[derive(Clone, Copy)]
struct Maker { account: Address, program: Address, context: Address }

struct World {
    svm: LiteSVM, core: Address, book_program: Address,
    payer: Keypair, admin: Keypair, mint: Address, dex: Address, vault: Address,
    markets: Vec<Address>, accounts: Vec<Address>,
}

fn w(a: Address) -> AccountMeta { AccountMeta::new(a, false) }
fn ws(a: Address) -> AccountMeta { AccountMeta::new(a, true) }
fn r(a: Address) -> AccountMeta { AccountMeta::new_readonly(a, false) }
fn rs(a: Address) -> AccountMeta { AccountMeta::new_readonly(a, true) }
fn words(data: &mut Vec<u8>, v: &[u64]) { for x in v { data.extend(x.to_le_bytes()) } }
fn word(data: &[u8], at: usize) -> u64 { u64::from_le_bytes(data[at..at + 8].try_into().unwrap()) }

/// A program that `build.sh` built, if it has the fingerprint in `SHA256SUMS`.
fn program(name: &str) -> Vec<u8> {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("built").join(name);
    let bytes = std::fs::read(&path).unwrap_or_else(|e| panic!("{}: {e}. Run build.sh first", path.display()));
    let sum: String = Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect();
    assert!(include_str!("../SHA256SUMS").lines().any(|l| l == format!("{sum}  {name}")), "{name} is another program: {sum}");
    bytes
}

/// LiteSVM set up as in the engine's own test runner. Taken from its `svm-runner/src/lib.rs`, Apache-2.0.
fn machine() -> LiteSVM {
    use agave_feature_set::*;
    let mut features = LiteSVM::mainnet_feature_set();
    for (gate, slot) in [
        (virtual_address_space_adjustments::ID, 473_472_000u64),
        (account_data_direct_mapping::ID, 473_904_000),
        (direct_account_pointers_in_program_input::ID, 476_064_000),
        (enable_sha512_syscall::ID, 476_496_000),
        (set_lamports_per_byte_to_2575::ID, 479_520_000),
        (disable_sbpf_v0_v1_v2_deployment::ID, 479_952_000),
    ] {
        features.activate(&gate, slot);
    }
    LiteSVM::default().with_feature_set(features).with_builtins().with_lamports(1_000_000_000_000_000).with_sysvars()
        .with_feature_accounts().with_default_programs().with_sigverify(true).with_blockhash_check(true)
}

/// The bytes of a transaction as it is sent.
fn wire(tx: &Transaction) -> usize {
    let short = |n: usize| if n < 128 { 1 } else { 2 };
    let m = &tx.message;
    let calls: usize = m.instructions.iter()
        .map(|i| 1 + short(i.accounts.len()) + i.accounts.len() + short(i.data.len()) + i.data.len()).sum();
    1 + 64 * tx.signatures.len() + 3 + short(m.account_keys.len()) + 32 * m.account_keys.len() + 32
        + short(m.instructions.len()) + calls
}

impl World {
    fn new() -> World {
        let mut svm = machine();
        let (core, book_program) = (Address::new_unique(), Address::new_unique());
        svm.add_program(core, &program("percolator.so")).unwrap();
        svm.add_program(book_program, &program("limit_book.so")).unwrap();
        let (payer, admin) = (Keypair::new(), Keypair::new());
        svm.airdrop(&payer.pubkey(), 100_000_000_000).unwrap();
        // a dollar coin of the test, six decimals
        let mint = Address::new_unique();
        let mut d = vec![0u8; 82];
        d[0] = 1; d[4..36].copy_from_slice(admin.pubkey().as_ref()); d[44] = 6; d[45] = 1;
        svm.set_account(mint, Account { lamports: 10_000_000, data: d, owner: TOKEN, executable: false, rent_epoch: 0 }).unwrap();
        let mut t = World { svm, core, book_program, payer, admin, mint, dex: NOBODY, vault: NOBODY, markets: vec![], accounts: vec![] };
        t.wait(100);
        let dex = t.empty(core, DEX_SIZE);
        t.dex = dex.pubkey();
        t.vault = Address::find_program_address(&[b"dvlt", t.dex.as_ref()], &core).0;
        let open = t.core_ix(vec![0, 0], vec![ws(t.dex), ws(t.payer.pubkey()), r(mint), w(t.vault), r(TOKEN), r(SYSTEM)]);
        t.send(&[open], &[&dex]).unwrap();
        t
    }

    fn core_ix(&self, data: Vec<u8>, accounts: Vec<AccountMeta>) -> Instruction { Instruction { program_id: self.core, accounts, data } }

    /// An empty account of a program, as the System program would make it.
    fn empty(&mut self, owner: Address, size: usize) -> Keypair {
        let key = Keypair::new();
        let lamports = self.svm.minimum_balance_for_rent_exemption(size);
        self.svm.set_account(key.pubkey(), Account { lamports, data: vec![0; size], owner, executable: false, rent_epoch: 0 }).unwrap();
        key
    }

    /// Sends one transaction. After each accepted one the money is counted (`count`). A refusal gives the number of the
    /// instruction and its error.
    fn send(&mut self, calls: &[Instruction], keys: &[&Keypair]) -> Result<(usize, u64), (u8, InstructionError)> {
        self.svm.expire_blockhash();
        let message = Message::new(calls, Some(&self.payer.pubkey()));
        let tx = Transaction::new(&[&[&self.payer], keys].concat(), message, self.svm.latest_blockhash());
        let bytes = wire(&tx);
        assert!(bytes <= 1_232, "{bytes} bytes: Solana takes no such transaction");
        match self.svm.send_transaction(tx) {
            Ok(done) => { self.count(); Ok((bytes, done.compute_units_consumed)) }
            Err(e) => match e.err {
                solana_transaction::TransactionError::InstructionError(at, why) => Err((at, why)),
                other => panic!("not a refusal of an instruction: {other:?}"),
            },
        }
    }
    fn ok(&mut self, what: &str, calls: &[Instruction], keys: &[&Keypair]) {
        let (bytes, units) = self.send(calls, keys).unwrap_or_else(|e| panic!("{what}: {e:?}"));
        println!("  done     {what} ({bytes} bytes, {units} compute units)");
    }
    /// Refused with this error by the last instruction, and no trading account, market or book is another one after it.
    fn no(&mut self, what: &str, calls: &[Instruction], keys: &[&Keypair], error: InstructionError) {
        let all: Vec<Address> = calls.iter().flat_map(|c| c.accounts.iter().map(|a| a.pubkey)).filter(|a| *a != self.payer.pubkey()).collect();
        let before: Vec<_> = all.iter().map(|a| self.svm.get_account(a)).collect();
        assert_eq!(self.send(calls, keys), Err((calls.len() as u8 - 1, error.clone())), "{what}");
        assert!(all.iter().map(|a| self.svm.get_account(a)).eq(before), "{what}: refused, but something changed");
        println!("  refused  {what} ({error:?})");
    }

    /// The vault holds exactly what the trading accounts and the markets say, and there are as many longs as shorts.
    fn count(&self) {
        let accounts: u64 = self.accounts.iter().map(|a| self.read(*a, P_FREE) + self.read(*a, P_LOCKED)).sum();
        let pots: u64 = self.markets.iter().flat_map(|m| M_POTS.map(|p| self.read(*m, p))).sum();
        if self.svm.get_account(&self.vault).is_some_and(|v| v.data.len() == 165) {
            assert_eq!(self.read(self.vault, 64), accounts + pots, "the money in the vault");
        }
        for m in &self.markets { assert_eq!(self.read(*m, M_OI_LONG), self.read(*m, M_OI_SHORT), "longs and shorts") }
    }

    fn data(&self, at: Address) -> Vec<u8> { self.svm.get_account(&at).unwrap().data }
    fn read(&self, at: Address, place: usize) -> u64 { word(&self.data(at), place) }
    fn money(&self, u: &User) -> u64 { self.read(u.account, P_FREE) + self.read(u.account, P_LOCKED) }
    fn price(&self, m: Address) -> u64 { self.read(m, M_PRICE) }
    /// Contracts that this account holds in the market: above 0 long, below 0 short.
    fn holds(&self, account: Address, m: Address) -> i64 {
        self.data(account)[PORTFOLIO_HEAD..].chunks(LEG_SIZE).find(|l| l[0] != 0 && l[16..48] == *m.as_ref())
            .map_or(0, |l| if l[1] == 2 { -(word(l, 48) as i64) } else { word(l, 48) as i64 })
    }
    /// What is left of the order in this place of the book.
    fn left(&self, b: Maker, place: usize) -> u64 { self.read(b.context, 256 + 80 * place + 32) }

    fn slot(&self) -> u64 { self.svm.get_sysvar::<Clock>().slot }
    fn wait(&mut self, slots: u64) {
        let mut c: Clock = self.svm.get_sysvar();
        c.slot += slots;
        self.svm.set_sysvar(&c);
    }

    /// A new market. Nobody holds the keys of its two buffers.
    fn market(&mut self, room: u64) -> Address {
        let key = self.empty(self.core, MARKET_SIZE);
        let admin = self.admin.pubkey();
        let mut d = vec![2u8];
        // margins, liquidation fee, trade fee, largest step, room, longest age of a price, least margin, funding, lending
        words(&mut d, &[IM_BPS, MM_BPS, 50, FEE_BPS, MOVE_BPS, room, 1_000, 1, 0, 5_000]);
        for a in [admin, NOBODY, NOBODY, admin] { d.extend(a.as_ref()) }
        words(&mut d, &[10_000]);
        let make = self.core_ix(d, vec![w(self.dex), ws(key.pubkey()), r(self.mint), r(admin)]);
        self.send(&[make], &[&key]).unwrap();
        self.markets.push(key.pubkey());
        self.set_price(key.pubkey(), PRICE);
        key.pubkey()
    }

    /// Brings the market to this price, by steps that it allows, and settles everybody after each.
    fn set_price(&mut self, m: Address, goal: u64) {
        let admin = self.admin.insecure_clone();
        while self.price(m) != goal {
            self.wait(2);
            let (old, step) = (self.price(m), self.price(m) * MOVE_BPS / 10_000);
            let new = if old == 0 { goal } else { goal.clamp(old - step, old + step) };
            let call = self.core_ix([&[4u8][..], &new.to_le_bytes()].concat(), vec![w(m), rs(admin.pubkey())]);
            self.send(&[call], &[&admin]).unwrap();
            for _ in 0..2 { for a in self.accounts.clone() { let s = self.settle(a, m); if !s.is_empty() { self.send(&s, &[]).unwrap(); } } }
        }
    }

    /// Op 10, which brings a trading account to the newest price. Nothing for one without a position.
    fn settle(&self, account: Address, m: Address) -> Vec<Instruction> {
        if self.holds(account, m) == 0 { return vec![] }
        vec![self.core_ix(vec![10], vec![r(self.dex), w(account), w(m)])]
    }

    /// Somebody with a trading account and this much money in it.
    fn user(&mut self, money: u64) -> User {
        let key = Keypair::new();
        let tokens = Address::new_unique();
        let mut d = vec![0u8; 165];
        d[..32].copy_from_slice(self.mint.as_ref()); d[32..64].copy_from_slice(key.pubkey().as_ref());
        d[64..72].copy_from_slice(&money.to_le_bytes()); d[108] = 1;
        self.svm.set_account(tokens, Account { lamports: 10_000_000, data: d, owner: TOKEN, executable: false, rent_epoch: 0 }).unwrap();
        let account = self.empty(self.core, PORTFOLIO_SIZE);
        let at = account.pubkey();
        let open = self.core_ix(vec![5], vec![r(self.dex), ws(at), rs(key.pubkey())]);
        let pay = self.core_ix([&[6u8][..], &money.to_le_bytes()].concat(),
            vec![r(self.dex), w(at), rs(key.pubkey()), w(tokens), r(self.mint), w(self.vault), r(TOKEN)]);
        self.accounts.push(at);
        self.send(&[open, pay], &[&account, &key]).unwrap();
        User { key, account: at }
    }

    /// The owner says who answers for this trading account.
    fn answers(&self, u: &User, context: Address) -> Instruction {
        self.core_ix(vec![22], vec![w(u.account), rs(u.key.pubkey()), r(context)])
    }

    /// A book of this trader. Everybody can make one for himself; nobody else has to agree.
    fn book(&mut self, u: &User) -> Maker {
        let context = self.empty(self.book_program, BOOK_SIZE);
        let at = context.pubkey();
        let make = Instruction { program_id: self.book_program, data: vec![0],
            accounts: vec![ws(at), rs(u.key.pubkey()), r(self.core), r(self.dex)] };
        let calls = [make, self.answers(u, at)];
        self.send(&calls, &[&context, &u.key]).unwrap();
        Maker { account: u.account, program: self.book_program, context: at }
    }
    fn place(&self, b: Maker, who: &User, m: Address, o: Order) -> Instruction {
        let mut d = vec![1, o.place, o.kind, o.buys as u8, o.flags, o.link];
        words(&mut d, &[self.read(m, M_ID), o.limit, o.trigger, o.qty, 0, o.slip_bps]);
        Instruction { program_id: b.program, accounts: vec![w(b.context), rs(who.key.pubkey())], data: d }
    }
    fn cancel(&self, b: Maker, who: &User, place: u8) -> Instruction {
        Instruction { program_id: b.program, accounts: vec![w(b.context), rs(who.key.pubkey())], data: vec![3, place] }
    }

    /// The engine's pool program for this market, with a price record that the test writes itself.
    fn pool(&mut self, m: Address, money: u64) -> Pool {
        let program_id = Address::new_unique();
        self.svm.add_program(program_id, &program("propamm.so")).unwrap();
        let owner = self.user(money);
        let context = self.empty(program_id, POOL_SIZE);
        let (at, prices, record) = (context.pubkey(), Address::new_unique(), Address::new_unique());
        let mut d = vec![0u8; 404];
        d[2] = 1;
        for (place, v) in [(4, HALF_SPREAD_BPS), (20, ROOM), (28, self.read(m, M_ID)), (92, 100)] {
            d[place..place + 8].copy_from_slice(&v.to_le_bytes());
        }
        d[116..148].copy_from_slice(prices.as_ref());
        d[148..180].copy_from_slice(record.as_ref());
        let make = Instruction { program_id, accounts: vec![ws(at), rs(owner.key.pubkey())], data: d };
        let calls = [make, self.answers(&owner, at)];
        self.send(&calls, &[&context, &owner.key]).unwrap();
        Pool { maker: Maker { account: owner.account, program: program_id, context: at }, prices, record }
    }
    /// The pool takes note of the market's price, out of a record as the engine's price adapter keeps one.
    fn note(&mut self, p: &Pool, m: Address) -> Instruction {
        let mut d = vec![0u8; 464];
        d[..4].copy_from_slice(b"OADP");
        for (at, v) in [(320, 1), (336, self.price(m)), (352, self.slot()), (456, self.read(m, M_ID))] {
            d[at..at + 8].copy_from_slice(&v.to_le_bytes());
        }
        self.svm.set_account(p.record, Account { lamports: 10_000_000, data: d, owner: p.prices, executable: false, rent_epoch: 0 }).unwrap();
        Instruction { program_id: p.maker.program, accounts: vec![w(p.maker.context), r(p.record)], data: vec![3, 0] }
    }

    /// Op 23: one trade with a book or a pool, at `worst` or better. Only the taker signs.
    fn trade(&self, who: &User, with: Maker, m: Address, buys: bool, qty: u64, worst: u64) -> Instruction {
        let mut d = vec![23, 0, buys as u8];
        words(&mut d, &[qty, worst]);
        self.core_ix(d, vec![r(self.dex), w(who.account), rs(who.key.pubkey()), w(with.account), r(with.program),
            w(with.context), r(INSTRUCTIONS), w(m)])
    }
}

struct Pool { maker: Maker, prices: Address, record: Address }

/// Two traders with 1,000 dollars each, a market, and a book of the first one.
fn start() -> (World, Address, User, User, Maker) {
    let mut t = World::new();
    let m = t.market(ROOM);
    let (ann, bob) = (t.user(1_000 * U), t.user(1_000 * U));
    let book = t.book(&ann);
    (t, m, ann, bob, book)
}

fn bps(v: u64, n: u64) -> u64 { v * n / 10_000 }

#[test]
fn limit_orders_are_filled_in_part_and_in_full() {
    let (mut t, m, ann, bob, book) = start();
    let (bid, ask) = (PRICE - PRICE / 200, PRICE + PRICE / 200);
    let (at, k) = (|t: &World, u: &User| t.holds(u.account, m), (&ann.key, &bob.key));
    let both = [t.place(book, &ann, m, limit(0, true, 10 * U, bid)), t.place(book, &ann, m, limit(1, false, 10 * U, ask))];
    t.ok("Ann offers to buy 10 at 99.50 and to sell 10 at 100.50", &both, &[k.0]);

    t.no("Bob wants to pay 100.49 at most", &[t.trade(&bob, book, m, true, 4 * U, ask - 10_000)], &[k.1], WORSE_THAN_ASKED);
    let (a, b) = (t.money(&ann), t.money(&bob));
    t.ok("Bob buys 4 of her 10", &[t.trade(&bob, book, m, true, 4 * U, ask)], &[k.1]);
    assert_eq!((at(&t, &ann), at(&t, &bob), t.left(book, 1)), (-4 * U as i64, 4 * U as i64, 6 * U));
    t.ok("Bob asks for 100 and gets the 6 that are left", &[t.trade(&bob, book, m, true, 100 * U, ask)], &[k.1]);
    assert_eq!((at(&t, &ann), at(&t, &bob), t.left(book, 1)), (-10 * U as i64, 10 * U as i64, 0));
    // The price was Ann's: 10 times 0.50 above the market's. Both opened a position, so both paid 0.1% of 1,000 dollars.
    let result = |t: &World| (t.money(&ann) as i64 - a as i64, t.money(&bob) as i64 - b as i64, t.read(m, M_FEES));
    assert_eq!(result(&t), (4_000_000, -6_000_000, 2_000_000));

    t.ok("Bob sells 3 into her buy order", &[t.trade(&bob, book, m, false, 3 * U, bid)], &[k.1]);
    t.ok("Bob sells the other 7", &[t.trade(&bob, book, m, false, 7 * U, bid)], &[k.1]);
    assert_eq!((at(&t, &ann), at(&t, &bob), t.left(book, 0)), (0, 0, 0));
    // Another 10 times 0.50 for Ann. Closing costs no fee.
    assert_eq!(result(&t), (9_000_000, -11_000_000, 2_000_000));
    t.no("the book is empty now", &[t.trade(&bob, book, m, false, U, 1)], &[k.1], NO_MATCHING_ORDER);
}

#[test]
fn only_its_owner_cancels_an_order() {
    let (mut t, m, ann, bob, book) = start();
    t.ok("Ann offers to sell 10 at the market's price", &[t.place(book, &ann, m, limit(0, false, 10 * U, PRICE))], &[&ann.key]);
    t.no("Bob cancels it", &[t.cancel(book, &bob, 0)], &[&bob.key], OWNER_MISMATCH);
    t.no("Bob writes another order over it", &[t.place(book, &bob, m, limit(0, false, 10 * U, U))], &[&bob.key], OWNER_MISMATCH);
    assert_eq!(t.left(book, 0), 10 * U);
    t.ok("Ann cancels it", &[t.cancel(book, &ann, 0)], &[&ann.key]);
    t.no("Bob wants to buy from it", &[t.trade(&bob, book, m, true, U, 2 * PRICE)], &[&bob.key], NO_MATCHING_ORDER);
}

#[test]
fn a_stop_and_a_take_profit_end_each_other() {
    for (goal, filled) in [(95 * U, "stop"), (105 * U, "take-profit")] {
        let (mut t, m, ann, bob, book) = start();
        t.send(&[t.place(book, &ann, m, limit(0, true, 10 * U, PRICE))], &[&ann.key]).unwrap();
        t.ok("Ann is long 10, bought from Bob", &[t.trade(&bob, book, m, false, 10 * U, 1)], &[&bob.key]);
        let pair = [
            t.place(book, &ann, m, waits(1, STOP, false, 10 * U, 95 * U, 50)),
            t.place(book, &ann, m, Order { link: 1, ..waits(2, TAKE_PROFIT, false, 10 * U, 105 * U, 50) }),
        ];
        t.ok("Ann: sell at 95 or at 105, whichever comes first", &pair, &[&ann.key]);
        t.no("at 100 nobody can fill either", &[t.trade(&bob, book, m, true, 10 * U, 2 * PRICE)], &[&bob.key], NO_MATCHING_ORDER);
        t.set_price(m, if goal < PRICE { goal + U } else { goal - U });
        t.no("one dollar before it neither", &[t.trade(&bob, book, m, true, 10 * U, 2 * PRICE)], &[&bob.key], NO_MATCHING_ORDER);
        t.set_price(m, goal);
        t.ok(&format!("the price is {}: Bob fills the {filled}", goal / U), &[t.trade(&bob, book, m, true, 10 * U, 2 * PRICE)], &[&bob.key]);
        assert_eq!((t.holds(ann.account, m), t.holds(bob.account, m)), (0, 0), "both are out");
        assert_eq!((t.left(book, 1), t.left(book, 2)), (0, 0), "the other order is gone too");
    }
}

#[test]
fn two_books_and_the_pool_in_one_transaction() {
    let (mut t, m, ann, bob, book) = start();
    let eve = t.user(1_000 * U);
    let second = t.book(&eve);
    let pool = t.pool(m, 10_000 * U);
    t.ok("Ann offers to sell 5 at 100.10", &[t.place(book, &ann, m, limit(0, false, 5 * U, PRICE + bps(PRICE, 10)))], &[&ann.key]);
    t.ok("Eve offers to sell 5 at 100.20", &[t.place(second, &eve, m, limit(0, false, 5 * U, PRICE + bps(PRICE, 20)))], &[&eve.key]);
    let note = t.note(&pool, m);
    let worst = PRICE + bps(PRICE, HALF_SPREAD_BPS);
    let calls = |t: &World, last: u64| [note.clone(), t.trade(&bob, book, m, true, 5 * U, worst), t.trade(&bob, second, m, true, 5 * U, worst),
        t.trade(&bob, pool.maker, m, true, 10 * U, last)];
    t.no("Bob buys 5, 5 and 10, but the pool's price is above his limit: he gets nothing at all", &calls(&t, worst - 1), &[&bob.key], WORSE_THAN_ASKED);
    assert_eq!((t.holds(bob.account, m), t.left(book, 0), t.left(second, 0)), (0, 5 * U, 5 * U));
    t.ok("Bob buys 5 from Ann, 5 from Eve and 10 from the pool at 100.30", &calls(&t, worst), &[&bob.key]);
    let held = [ann.account, eve.account, pool.maker.account, bob.account].map(|a| t.holds(a, m) / U as i64);
    assert_eq!(held, [-5, -5, -10, 20]);
}

#[test]
fn a_robot_fills_a_stop_and_closes_into_the_pool() {
    let (mut t, m, ann, bob, book) = start();
    let pool = t.pool(m, 10_000 * U);
    let robot = t.user(1_000 * U);
    t.send(&[t.place(book, &ann, m, limit(0, true, 10 * U, PRICE))], &[&ann.key]).unwrap();
    t.ok("Ann is long 10, bought from Bob", &[t.trade(&bob, book, m, false, 10 * U, 1)], &[&bob.key]);
    t.ok("Ann: sell at 95, up to 1% below the price of that moment", &[t.place(book, &ann, m, waits(1, STOP, false, 10 * U, 95 * U, 100))], &[&ann.key]);
    let calls = |t: &mut World| { let mut v = vec![t.note(&pool, m)];
        v.push(t.trade(&robot, book, m, true, 10 * U, 2 * PRICE)); v.push(t.trade(&robot, pool.maker, m, false, 10 * U, 1)); v };
    t.set_price(m, 96 * U);
    let early = calls(&mut t);
    t.no("at 96 the robot can do nothing", &early[..2], &[&robot.key], NO_MATCHING_ORDER);
    t.set_price(m, 95 * U);
    let before = t.money(&robot);
    let now = calls(&mut t);
    t.ok("at 95 the robot buys from Ann's stop and sells to the pool", &now, &[&robot.key]);
    assert_eq!((t.holds(ann.account, m), t.holds(robot.account, m), t.holds(pool.maker.account, m)), (0, 0, 10 * U as i64));
    // Bought 1% below 95, sold 0.3% below 95, 10 contracts, and 0.1% of 950 dollars paid as the fee for opening.
    assert_eq!(t.money(&robot) - before, 6_650_000 - 950_000);
}

#[test]
fn a_larger_second_market_beside_the_first() {
    let (mut t, small, _, _, _) = start();
    let large = t.market(100 * ROOM);
    let (ann, bob) = (t.user(1_000_000 * U), t.user(1_000_000 * U));
    let book = t.book(&ann);
    let much = 2 * ROOM;
    for m in [small, large] {
        let o = limit(if m == small { 0 } else { 1 }, false, much, PRICE);
        t.send(&[t.place(book, &ann, m, o)], &[&ann.key]).unwrap();
    }
    t.no("200,000 dollars through a book in the first market, which has room for 100,000", &[t.trade(&bob, book, small, true, much, PRICE)], &[&bob.key], TOO_MUCH_OPEN);
    t.ok("the same in the second market, which has a hundred times the room", &[t.trade(&bob, book, large, true, much, PRICE)], &[&bob.key]);
    assert_eq!((t.read(small, M_OI_LONG), t.read(large, M_OI_LONG)), (0, much));
}
