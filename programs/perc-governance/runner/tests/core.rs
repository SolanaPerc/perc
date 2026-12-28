//! The compiled program `PercChain.Core.dispatch` on the real virtual machine, with the engine's own Core beside
//! it: the two markets of a proposal are real 464-byte market accounts that the engine created and the engine
//! prices. These are spot checks of single calls. Nothing here is proved by them.
mod common;
use common::*;
use solana_account::Account;
use solana_address::Address;
use solana_signer::Signer;

const PRICE: u64 = 1_000_000;
const STEP: u64 = 4_000;
const MIN_SIZE: u64 = 10_000;

/// Two traders with 1,000,000 lamports each in the pair.
fn two_traders(w: &mut World, p: &Prop) -> ((solana_keypair::Keypair, Address), (solana_keypair::Keypair, Address)) {
    let (a, b) = (w.wallet(), w.wallet());
    let (pa, pb) = (w.join(p, &a), w.join(p, &b));
    w.deposit(p, pa, &a, 1_000_000);
    w.deposit(p, pb, &b, 1_000_000);
    ((a, pa), (b, pb))
}

/// The engine made the two market accounts, and the program reads them.
#[test]
fn a_reading_of_two_engine_markets_is_counted() {
    let mut w = World::new(100, 50, STEP);
    let p = w.propose(2, 5000, Address::new_unique(), PRICE, MIN_SIZE, 150);
    for m in [p.pass, p.fail] {
        let account = w.svm.get_account(&m).unwrap();
        assert_eq!(account.owner, w.core, "the engine owns the market");
        assert_eq!(account.data.len(), MARKET_SIZE);
        assert_eq!(&account.data[0..4], b"MKTP");
        assert_eq!(&account.data[16..48], w.dex.as_ref(), "the exchange");
        assert_eq!(&account.data[48..80], w.keeper.pubkey().as_ref(), "the price key");
        assert_eq!(word(&w.svm, &m, 80), PRICE, "the mark the engine wrote");
        assert_eq!(word(&w.svm, &m, 88), 100, "set in slot 100");
    }
    assert_eq!(&w.svm.get_account(&p.pair).unwrap().data[136..168], p.pass.as_ref());
    assert_eq!(&w.svm.get_account(&p.pair).unwrap().data[168..200], p.fail.as_ref());
    assert_eq!((w.pass_mark(&p), w.fail_mark(&p)), (PRICE, PRICE));

    set_slot(&mut w.svm, 110);
    w.accepts(vec![w.observe_ix(&p)], &[]);
    assert_eq!(word(&w.svm, &p.decision, 40), 110, "seen in slot 110");
    assert_eq!(word(&w.svm, &p.decision, 48), 10, "ten slots counted");
    assert_eq!(word(&w.svm, &p.decision, 64), PRICE * 10, "pass: the old reading times ten slots");
    assert_eq!(word(&w.svm, &p.decision, 80), PRICE * 10, "fail: the same");
}

/// What is refused: other accounts, markets of another program, exchange or price key, a market that is not
/// active, a mark out of range, a mark that is too old, and a mark that the pair's own fills do not give.
#[test]
fn mismatched_stale_and_invalid_markets_are_refused() {
    let mut w = World::new(100, 50, STEP);
    let p = w.propose(2, 5000, Address::new_unique(), PRICE, MIN_SIZE, 20);
    set_slot(&mut w.svm, 110);

    w.rejects(vec![w.observe_with(&p, p.pair, p.fail, p.pass)], &[], WRONG_MARKET, "the two markets swapped");
    let other = w.market(PRICE, 200);
    w.rejects(vec![w.observe_with(&p, p.pair, other, p.fail)], &[], WRONG_MARKET, "another market of the same exchange");
    let q = w.propose(2, 5000, Address::new_unique(), PRICE, MIN_SIZE, 20);
    w.rejects(vec![w.observe_with(&p, q.pair, p.pass, p.fail)], &[], WRONG_PAIR, "the pair of another proposal");

    // A proposal cannot be opened on one market twice, on markets of two exchanges, of two price keys, of another
    // program, or on the stand-in accounts of the older program.
    let open = |w: &mut World, pass: Address, fail: Address, code: u32, why: &str| {
        let (a, b, c) = (w.unused(w.gov, PROPOSAL_SIZE), w.unused(w.gov, DECISION_SIZE), w.unused(w.gov, PAIR_SIZE));
        let r = Prop { proposal: a.pubkey(), decision: b.pubkey(), pair: c.pubkey(), pass, fail };
        let ix = w.propose_ix(&r, 2, 1, Address::new_unique(), PRICE, MIN_SIZE, 20);
        w.rejects(vec![ix], &[&a, &b, &c], code, why);
    };
    let good = w.market(PRICE, 200);
    open(&mut w, good, good, 800, "one market for both sides");
    let dex2 = w.new_dex();
    let elsewhere = w.market_on(dex2, w.keeper.pubkey(), PRICE, 200);
    open(&mut w, good, elsewhere, WRONG_MARKET, "markets of two exchanges");
    let other_key = w.market_on(w.dex, Address::new_unique(), PRICE, 200);
    open(&mut w, good, other_key, WRONG_MARKET, "markets with two price keys");
    let copy = Address::new_unique();
    let foreign = Account { owner: Address::new_unique(), ..w.svm.get_account(&good).unwrap() };
    w.svm.set_account(copy, foreign).unwrap();
    open(&mut w, good, copy, WRONG_MARKET, "a market account of another program");
    let standin = Address::new_unique();
    let mut data = vec![0u8; 48];
    data[0..4].copy_from_slice(b"PGMK");
    w.svm.set_account(standin, Account { lamports: 10_000_000, data, owner: w.core, executable: false, rent_epoch: 0 }).unwrap();
    open(&mut w, good, standin, WRONG_MARKET, "a 48-byte stand-in market");

    // From here the test edits the bytes of the engine's market account by hand, to show what the reader refuses.
    let real = w.svm.get_account(&p.pass).unwrap();
    let edit = |w: &mut World, change: &dyn Fn(&mut Account), code: u32, why: &str| {
        let mut changed = real.clone();
        change(&mut changed);
        w.svm.set_account(p.pass, changed).unwrap();
        w.rejects(vec![w.observe_ix(&p)], &[], code, why);
        w.svm.set_account(p.pass, real.clone()).unwrap();
    };
    edit(&mut w, &|a| a.owner = Address::new_unique(), WRONG_MARKET, "the market given to another program");
    edit(&mut w, &|a| a.data[0] ^= 1, WRONG_MARKET, "another first word");
    edit(&mut w, &|a| a.data.push(0), WRONG_MARKET, "465 bytes");
    edit(&mut w, &|a| a.data[16] ^= 1, WRONG_MARKET, "another exchange");
    edit(&mut w, &|a| a.data[48] ^= 1, WRONG_MARKET, "another price key");
    edit(&mut w, &|a| a.data[4] = 1, MARK_REFUSED, "a market that is not active");
    edit(&mut w, &|a| a.data[80..88].copy_from_slice(&0u64.to_le_bytes()), MARK_REFUSED, "a mark of 0");
    edit(&mut w, &|a| a.data[80..88].copy_from_slice(&((1u64 << 24) + 1).to_le_bytes()), MARK_REFUSED, "a mark over 2^24");
    edit(&mut w, &|a| a.data[88..96].copy_from_slice(&111u64.to_le_bytes()), MARK_REFUSED, "a mark set in a later slot");
    edit(&mut w, &|a| a.data[112..120].copy_from_slice(&5u64.to_le_bytes()), MARK_REFUSED, "older than the market's own limit");
    edit(&mut w, &|a| a.data[80..88].copy_from_slice(&(PRICE + 1).to_le_bytes()), MARK_MISMATCH, "a mark the fills do not give");
    w.accepts(vec![w.observe_ix(&p)], &[]);

    // Too old, without any edit: the pair's limit is 20 slots and the engine set the marks in slot 100.
    set_slot(&mut w.svm, 121);
    w.rejects(vec![w.observe_ix(&p)], &[], MARK_REFUSED, "marks of 21 slots ago");
    w.post(p.pass, PRICE);
    w.rejects(vec![w.observe_ix(&p)], &[], MARK_REFUSED, "one market fresh, the other still old");
    w.post(p.fail, PRICE);
    w.accepts(vec![w.observe_ix(&p)], &[]);
    assert_eq!(word(&w.svm, &p.decision, 48), 21);
}

/// A whole life that passes. Money in, fills on the pass side, the price key follows the pair's mark on the engine,
/// readings, the decision, the pair takes it, and everybody is paid their pass side.
#[test]
fn a_pair_from_money_in_to_payout_when_the_proposal_passes() {
    let mut w = World::new(100, 50, STEP);
    let p = w.propose(2, 5000, Address::new_unique(), PRICE, MIN_SIZE, 150);
    let base = lamports(&w.svm, &p.pair);
    let ((a, pa), (b, pb)) = two_traders(&mut w, &p);
    assert_eq!(w.vault(&p), 2_000_000);
    assert_eq!(lamports(&w.svm, &p.pair), base + 2_000_000, "the vault is lamports of the pair account");
    assert_eq!(w.claims(&pa), (1_000_000, 1_000_000), "money in gives the same claim on each side");
    w.rejects(vec![w.own_ix(8, None, p.pair, pa, a.pubkey())], &[&a], NOTHING_IN, "money in without money");

    set_slot(&mut w.svm, 110);
    // A fill below the least size moves the claims and not the mark.
    let small = w.trade_ix(&p, pa, pb, a.pubkey(), b.pubkey(), PASS, MIN_SIZE - 1, 2_000_000);
    w.accepts(vec![small], &[&a, &b]);
    assert_eq!(w.pass_mark(&p), PRICE);
    let back = w.trade_ix(&p, pb, pa, b.pubkey(), a.pubkey(), PASS, MIN_SIZE - 1, 2_000_000);
    w.accepts(vec![back], &[&b, &a]);
    // A fill of the least size moves the pass mark by one step, and the fail mark not at all.
    let fill = w.trade_ix(&p, pa, pb, a.pubkey(), b.pubkey(), PASS, MIN_SIZE, 2_000_000);
    w.accepts(vec![fill], &[&a, &b]);
    assert_eq!((w.pass_mark(&p), w.fail_mark(&p)), (PRICE + STEP, PRICE));
    assert_eq!(w.claims(&pa), (990_000, 1_000_000));
    assert_eq!(w.claims(&pb), (1_010_000, 1_000_000));
    assert_eq!(w.vault(&p), 2_000_000, "a fill moves no money");

    // The engine's market still shows the old mark: no reading. The price key posts the pair's mark: a reading.
    w.rejects(vec![w.observe_ix(&p)], &[], MARK_MISMATCH, "the engine's mark is not the pair's mark");
    w.post(p.pass, PRICE + STEP);
    assert_eq!(word(&w.svm, &p.pass, 80), PRICE + STEP, "the engine took the mark");
    w.accepts(vec![w.observe_ix(&p)], &[]);
    assert_eq!(word(&w.svm, &p.decision, 56), PRICE + STEP, "the pass reading followed by one step");
    assert_eq!(word(&w.svm, &p.decision, 72), PRICE, "the fail reading did not move");

    // Refused fills.
    let c = w.wallet();
    let theirs = w.trade_ix(&p, pa, pb, c.pubkey(), b.pubkey(), PASS, 1, PRICE);
    w.rejects(vec![theirs], &[&c, &b], NOT_OWNER, "a fill from somebody else's account");
    let much = w.trade_ix(&p, pa, pb, a.pubkey(), b.pubkey(), PASS, 990_001, PRICE);
    w.rejects(vec![much], &[&a, &b], INSUFFICIENT, "more than the payer holds");
    let high = w.trade_ix(&p, pa, pb, a.pubkey(), b.pubkey(), PASS, MIN_SIZE, (1 << 24) + 1);
    w.rejects(vec![high], &[&a, &b], BAD_PARAMS, "a price over 2^24");
    let side = w.trade_ix(&p, pa, pb, a.pubkey(), b.pubkey(), 3, MIN_SIZE, PRICE);
    w.rejects(vec![side], &[&a, &b], BAD_PARAMS, "a third side");

    // Money out while open: a whole set is money.
    let before = lamports(&w.svm, &a.pubkey());
    w.accepts(vec![w.own_ix(9, Some(90_000), p.pair, pa, a.pubkey())], &[&a]);
    assert_eq!(lamports(&w.svm, &a.pubkey()), before + 90_000);
    assert_eq!(w.claims(&pa), (900_000, 910_000));
    assert_eq!(w.vault(&p), 1_910_000);
    w.rejects(vec![w.own_ix(9, Some(900_001), p.pair, pa, a.pubkey())], &[&a], INSUFFICIENT, "more than both sides hold");
    w.rejects(vec![w.own_ix(9, Some(1), p.pair, pa, b.pubkey())], &[&b], NOT_OWNER, "money out of somebody else's account");

    // Eight more rounds, then the decision.
    let (mut last, mut acc) = (PRICE + STEP, PRICE * 10);
    for round in 2..10u64 {
        set_slot(&mut w.svm, 100 + 10 * round);
        let fill = w.trade_ix(&p, pa, pb, a.pubkey(), b.pubkey(), PASS, MIN_SIZE, 2_000_000);
        w.accepts(vec![fill], &[&a, &b]);
        w.post(p.pass, w.pass_mark(&p));
        w.accepts(vec![w.observe_ix(&p)], &[]);
        acc += last * 10;
        last += STEP;
        assert_eq!(word(&w.svm, &p.decision, 56), last);
        assert_eq!(word(&w.svm, &p.decision, 64), acc);
    }
    w.rejects(vec![w.settle_ix(&p)], &[], NOT_DECIDED, "the pair before the decision");
    w.rejects(vec![w.own_ix(12, None, p.pair, pa, a.pubkey())], &[&a], NOT_DECIDED, "a payout before the decision");
    w.rejects(vec![w.finalize_ix(&p)], &[], TOO_EARLY, "a decision before the end");
    set_slot(&mut w.svm, 200);
    w.accepts(vec![w.finalize_ix(&p)], &[]);
    assert_eq!(word(&w.svm, &p.decision, 64), 101_800_000, "the pass sum");
    assert_eq!(word(&w.svm, &p.decision, 80), 100_000_000, "the fail sum");
    assert_eq!(w.passed(&p), 1, "passed: more than 1% above");
    assert_eq!(word(&w.svm, &p.proposal, 128), 0, "snapshotSupply stays 0");
    assert_eq!(word(&w.svm, &p.proposal, 136), 0, "yesVotes stays 0");

    w.accepts(vec![w.settle_ix(&p)], &[]);
    assert_eq!(w.svm.get_account(&p.pair).unwrap().data[4], 1);
    w.rejects(vec![w.settle_ix(&p)], &[], NOT_OPEN, "a second settlement");
    let late = w.trade_ix(&p, pa, pb, a.pubkey(), b.pubkey(), PASS, 1, PRICE);
    w.rejects(vec![late], &[&a, &b], NOT_OPEN, "a fill after the decision");
    w.rejects(vec![w.own_ix(9, Some(1), p.pair, pa, a.pubkey())], &[&a], NOT_OPEN, "money out as a whole set after the decision");

    // Everybody is paid the pass side: a holds 900,000 - 8 * 10,000, b holds 1,010,000 + 8 * 10,000.
    assert_eq!(w.claims(&pa), (820_000, 910_000));
    assert_eq!(w.claims(&pb), (1_090_000, 1_000_000));
    let (a0, b0) = (lamports(&w.svm, &a.pubkey()), lamports(&w.svm, &b.pubkey()));
    w.accepts(vec![w.own_ix(12, None, p.pair, pa, a.pubkey())], &[&a]);
    w.accepts(vec![w.own_ix(12, None, p.pair, pb, b.pubkey())], &[&b]);
    assert_eq!(lamports(&w.svm, &a.pubkey()), a0 + 820_000);
    assert_eq!(lamports(&w.svm, &b.pubkey()), b0 + 1_090_000);
    assert_eq!(w.claims(&pa), (0, 0));
    assert_eq!(w.vault(&p), 0, "the vault is empty when all are paid");
    assert_eq!(lamports(&w.svm, &p.pair), base, "and the pair account holds what it held before any money came in");
    w.accepts(vec![w.own_ix(12, None, p.pair, pa, a.pubkey())], &[&a]);
    assert_eq!(lamports(&w.svm, &a.pubkey()), a0 + 820_000, "a second payout pays nothing");
}

/// Nobody reads the markets: the proposal fails, the fail side is paid, and what was traded on the pass side counts
/// for nothing.
#[test]
fn an_unread_proposal_fails_and_pays_the_fail_side() {
    let mut w = World::new(100, 50, STEP);
    let p = w.propose(2, 5000, Address::new_unique(), PRICE, MIN_SIZE, 150);
    let base = lamports(&w.svm, &p.pair);
    let ((a, pa), (b, pb)) = two_traders(&mut w, &p);
    let fill = w.trade_ix(&p, pa, pb, a.pubkey(), b.pubkey(), PASS, 400_000, 2_000_000);
    w.accepts(vec![fill], &[&a, &b]);
    set_slot(&mut w.svm, 200);
    w.accepts(vec![w.finalize_ix(&p)], &[]);
    assert_eq!(w.passed(&p), 3, "failed");
    w.accepts(vec![w.settle_ix(&p)], &[]);
    assert_eq!(w.svm.get_account(&p.pair).unwrap().data[4], 3);
    let (a0, b0) = (lamports(&w.svm, &a.pubkey()), lamports(&w.svm, &b.pubkey()));
    w.accepts(vec![w.own_ix(12, None, p.pair, pa, a.pubkey())], &[&a]);
    w.accepts(vec![w.own_ix(12, None, p.pair, pb, b.pubkey())], &[&b]);
    assert_eq!(lamports(&w.svm, &a.pubkey()), a0 + 1_000_000);
    assert_eq!(lamports(&w.svm, &b.pubkey()), b0 + 1_000_000);
    assert_eq!((w.vault(&p), lamports(&w.svm, &p.pair)), (0, base));
}

/// The fail side has its own mark: fills on the fail side move it and leave the pass mark alone, and then the
/// proposal fails although the pass side never moved.
#[test]
fn the_two_sides_are_priced_apart() {
    let mut w = World::new(100, 50, STEP);
    let p = w.propose(2, 5000, Address::new_unique(), PRICE, MIN_SIZE, 150);
    let ((a, pa), (b, pb)) = two_traders(&mut w, &p);
    for round in 1..10u64 {
        set_slot(&mut w.svm, 100 + 10 * round);
        let fill = w.trade_ix(&p, pa, pb, a.pubkey(), b.pubkey(), FAIL, MIN_SIZE, 2_000_000);
        w.accepts(vec![fill], &[&a, &b]);
        assert_eq!((w.pass_mark(&p), w.fail_mark(&p)), (PRICE, PRICE + STEP * round));
        w.post(p.fail, w.fail_mark(&p));
        w.accepts(vec![w.observe_ix(&p)], &[]);
    }
    set_slot(&mut w.svm, 200);
    w.accepts(vec![w.finalize_ix(&p)], &[]);
    assert_eq!(word(&w.svm, &p.decision, 64), 100_000_000, "the pass sum");
    assert_eq!(word(&w.svm, &p.decision, 80), 101_800_000, "the fail sum");
    assert_eq!(w.passed(&p), 3, "failed");
}
