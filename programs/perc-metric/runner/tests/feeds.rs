//! The compiled metric-feed program on the real virtual machine. Single transactions; nothing is proved by them.
//!
//! The program has one fixed poster key. Stories that need its signature read the key's 32-byte seed, in hex, from
//! `PERC_METRIC_POSTER_SEED`; without it they say so and stop, and only the stories about everybody else run.
use litesvm::LiteSVM;
use sha2::{Digest, Sha256};
use solana_address::Address;
use solana_clock::Clock;
use solana_instruction::{AccountMeta, Instruction};
use solana_keypair::Keypair;
use solana_message::Message;
use solana_signer::Signer;
use solana_transaction::Transaction;

const POSTER: &str = "8KDtVSKHyuznTUkypcoJhfATFfNzoBKPzYwZU4JneFPa";
const NOT_POSTER: u32 = 1;
const BAD_FEED: u32 = 2;
const BAD_VALUE: u32 = 3;
const ALREADY_OPEN: u32 = 4;
const BAD_TERMS: u32 = 5;
const TOO_FAR: u32 = 6;
const TOO_SOON: u32 = 7;

#[derive(Clone, Copy)]
struct Terms {
    definition: [u8; 32],
    unit: u64,
    max_move: u64,
    min_slots: u64,
}

impl Terms {
    fn id(&self) -> [u8; 32] {
        let mut h = Sha256::new();
        h.update(b"perc-metric-v1");
        h.update(self.definition);
        for n in [self.unit, self.max_move, self.min_slots] {
            h.update(n.to_le_bytes());
        }
        h.finalize().into()
    }
}

struct Lab {
    svm: LiteSVM,
    program: Address,
    payer: Keypair,
}

struct Feed {
    feed: Address,
    spec: Address,
}

fn poster() -> Option<Keypair> {
    let hex = std::env::var("PERC_METRIC_POSTER_SEED").ok()?;
    let bytes: Vec<u8> = (0..hex.len() / 2).map(|i| u8::from_str_radix(&hex[2 * i..2 * i + 2], 16).unwrap()).collect();
    let key = Keypair::new_from_array(bytes.try_into().ok()?);
    assert_eq!(key.pubkey().to_string(), POSTER, "the seed is not the poster's");
    Some(key)
}

impl Lab {
    fn new() -> Self {
        let mut svm = LiteSVM::new();
        let (program, payer) = (Address::new_unique(), Keypair::new());
        let path = std::env::var("PERC_METRIC_SO").unwrap_or_else(|_| "../build/perc_metric.so".into());
        svm.add_program(program, &std::fs::read(&path).unwrap_or_else(|e| panic!("{path} missing ({e})"))).unwrap();
        svm.airdrop(&payer.pubkey(), 100_000_000_000).unwrap();
        let mut l = Lab { svm, program, payer };
        l.slot(100);
        l
    }

    fn slot(&mut self, slot: u64) {
        let mut clock: Clock = self.svm.get_sysvar();
        clock.slot = slot;
        self.svm.set_sysvar(&clock);
        self.svm.expire_blockhash();
    }

    fn send(&mut self, ix: Instruction, signer: Option<&Keypair>) -> Result<(), String> {
        let mut all = vec![&self.payer];
        all.extend(signer);
        let msg = Message::new(&[ix], Some(&self.payer.pubkey()));
        let tx = Transaction::new(&all, msg, self.svm.latest_blockhash());
        let sent = self.svm.send_transaction(tx).map(|_| ()).map_err(|e| format!("{:?} {:?}", e.err, e.meta.logs));
        self.svm.expire_blockhash();
        sent
    }

    fn refused(&mut self, ix: Instruction, signer: Option<&Keypair>, code: u32, why: &str) {
        let err = self.send(ix, signer).expect_err(why);
        assert!(err.contains(&format!("Custom({code})")), "{why}: {err}");
    }

    fn addresses(&self, t: &Terms) -> (Feed, u8, u8) {
        let id = t.id();
        let (feed, fb) = Address::find_program_address(&[b"feed", &id], &self.program);
        let (spec, sb) = Address::find_program_address(&[b"spec", &id], &self.program);
        (Feed { feed, spec }, fb, sb)
    }

    /// Op 0 with these terms, at the addresses `at` (the terms' own, unless a story says otherwise).
    fn open_ix(&self, t: &Terms, at: &Feed, bumps: (u8, u8)) -> Instruction {
        let mut data = vec![0u8];
        data.extend_from_slice(&t.definition);
        for n in [t.unit, t.max_move, t.min_slots] {
            data.extend_from_slice(&n.to_le_bytes());
        }
        data.extend_from_slice(&[bumps.0, bumps.1]);
        Instruction::new_with_bytes(self.program, &data, vec![
            AccountMeta::new(self.payer.pubkey(), true),
            AccountMeta::new(at.feed, false),
            AccountMeta::new(at.spec, false),
            AccountMeta::new_readonly(Address::default(), false),
        ])
    }

    fn open(&mut self, t: &Terms) -> Feed {
        let (f, fb, sb) = self.addresses(t);
        let ix = self.open_ix(t, &f, (fb, sb));
        self.send(ix, None).unwrap();
        f
    }

    fn post_ix(&self, by: Address, f: &Feed, value: u64, evidence: [u8; 32]) -> Instruction {
        let mut data = vec![1u8];
        data.extend_from_slice(&value.to_le_bytes());
        data.extend_from_slice(&evidence);
        Instruction::new_with_bytes(self.program, &data, vec![AccountMeta::new_readonly(by, true), AccountMeta::new(f.feed, false), AccountMeta::new(f.spec, false)])
    }

    fn word(&self, a: &Address, off: usize) -> u64 {
        u64::from_le_bytes(self.svm.get_account(a).unwrap().data[off..off + 8].try_into().unwrap())
    }
}

/// Holders of a coin: one holder is a cent, a post moves the price by 5% at most, one post per 150 slots.
fn holders() -> Terms {
    Terms { definition: Sha256::digest(b"holders of a coin, as its definition text says").into(), unit: 10_000, max_move: 500, min_slots: 150 }
}

/// A feed's address is its terms. Opening it again is refused; so is opening it with looser terms at its address,
/// and terms the program does not allow.
#[test]
fn a_feed_is_its_terms() {
    let mut l = Lab::new();
    let t = holders();
    let f = l.open(&t);
    let feed = l.svm.get_account(&f.feed).unwrap();
    assert_eq!((feed.owner, feed.data.len(), &feed.data[..4]), (l.program, 32, &b"FEED"[..]));
    assert_eq!(l.word(&f.feed, 8), 0, "no price before the first post");
    let spec = l.svm.get_account(&f.spec).unwrap();
    assert_eq!(spec.data.len(), 160);
    assert_eq!(&spec.data[8..40], &t.id());
    assert_eq!(&spec.data[40..72], &t.definition);
    assert_eq!((l.word(&f.spec, 72), l.word(&f.spec, 80), l.word(&f.spec, 88)), (t.unit, t.max_move, t.min_slots));

    let (_, fb, sb) = l.addresses(&t);
    let again = l.open_ix(&t, &f, (fb, sb));
    l.refused(again, None, ALREADY_OPEN, "the same feed a second time");

    // Looser terms under the same addresses: the addresses do not follow from them.
    let loose = Terms { max_move: 2_500, ..t };
    let ix = l.open_ix(&loose, &f, (fb, sb));
    let err = l.send(ix, None).expect_err("looser terms at another feed's address");
    assert!(err.contains("InvalidSeeds"), "{err}");
    // The looser terms are a different feed, at its own address.
    let other = l.open(&loose);
    assert_ne!(other.feed, f.feed);

    for bad in [Terms { unit: 0, ..t }, Terms { max_move: 0, ..t }, Terms { max_move: 2_501, ..t }, Terms { min_slots: 0, ..t }] {
        let (at, fb, sb) = l.addresses(&bad);
        let ix = l.open_ix(&bad, &at, (fb, sb));
        l.refused(ix, None, BAD_TERMS, "terms the program does not allow");
    }
}

/// Nobody but the poster writes a number.
#[test]
fn a_stranger_posts_nothing() {
    let mut l = Lab::new();
    let f = l.open(&holders());
    let stranger = Keypair::new();
    let ix = l.post_ix(stranger.pubkey(), &f, 5_000, [1; 32]);
    l.refused(ix, Some(&stranger), NOT_POSTER, "a stranger's post");
    assert_eq!(l.word(&f.feed, 8), 0);
}

/// The poster's numbers, inside the feed's limits: the first post is free, the next waits, and a post moves the
/// price by one step at most. A number far away is reached in steps, and every post leaves the hash of its data.
#[test]
fn the_poster_moves_a_feed_one_step_at_a_time() {
    let Some(poster) = poster() else {
        eprintln!("PERC_METRIC_POSTER_SEED is not set: the poster's stories did not run");
        return;
    };
    let mut l = Lab::new();
    let t = holders();
    let f = l.open(&t);
    let by = poster.pubkey();

    let ix = l.post_ix(by, &f, 0, [1; 32]);
    l.refused(ix, Some(&poster), BAD_VALUE, "a value of nothing");
    let ix = l.post_ix(by, &f, 100_000_001, [1; 32]);
    l.refused(ix, Some(&poster), BAD_VALUE, "a price above what the engine takes");

    let ix = l.post_ix(by, &f, 5_000, [1; 32]);
    l.send(ix, Some(&poster)).unwrap();
    assert_eq!((l.word(&f.feed, 8), l.word(&f.feed, 16), l.word(&f.feed, 24)), (50_000_000, 1, 100), "5,000 holders at a cent: $50, at the current slot");
    assert_eq!((l.word(&f.spec, 96), l.word(&f.spec, 104), l.word(&f.spec, 112), l.word(&f.spec, 120)), (50_000_000, 100, 1, 5_000));
    assert_eq!(&l.svm.get_account(&f.spec).unwrap().data[128..160], &[1u8; 32]);

    // The same number again only renews the slot, at any time; it does not start the wait over.
    l.slot(180);
    let ix = l.post_ix(by, &f, 5_000, [9; 32]);
    l.send(ix, Some(&poster)).unwrap();
    assert_eq!((l.word(&f.feed, 8), l.word(&f.feed, 24), l.word(&f.spec, 104), l.word(&f.spec, 112)), (50_000_000, 180, 100, 2), "renewed at slot 180, last moved at slot 100");
    l.slot(249);
    let ix = l.post_ix(by, &f, 5_100, [2; 32]);
    l.refused(ix, Some(&poster), TOO_SOON, "a move one slot before the wait is over");
    l.slot(250);
    let ix = l.post_ix(by, &f, 5_251, [2; 32]);
    l.refused(ix, Some(&poster), TOO_FAR, "a post one holder past 5% up");
    let ix = l.post_ix(by, &f, 4_749, [2; 32]);
    l.refused(ix, Some(&poster), TOO_FAR, "a post one holder past 5% down");
    let ix = l.post_ix(by, &f, 5_250, [2; 32]);
    l.send(ix, Some(&poster)).unwrap();
    assert_eq!((l.word(&f.feed, 8), l.word(&f.feed, 24), l.word(&f.spec, 112)), (52_500_000, 250, 3));
    assert_eq!(&l.svm.get_account(&f.spec).unwrap().data[128..160], &[2u8; 32]);

    // The real number is 10,000. It takes fourteen more posts, 150 slots apart, to get there.
    let (mut slot, mut posts, mut value) = (250u64, 0, 5_250u64);
    while value < 10_000 {
        slot += 150;
        l.slot(slot);
        value = (value + value * 500 / 10_000).min(10_000);
        let ix = l.post_ix(by, &f, value, [3; 32]);
        l.send(ix, Some(&poster)).unwrap();
        posts += 1;
    }
    assert_eq!((posts, l.word(&f.feed, 8)), (14, 100_000_000));
}

/// A post names the feed its terms belong to: the spec of one feed does not write another feed.
#[test]
fn a_spec_writes_only_its_own_feed() {
    let Some(poster) = poster() else {
        eprintln!("PERC_METRIC_POSTER_SEED is not set: the poster's stories did not run");
        return;
    };
    let mut l = Lab::new();
    let tight = l.open(&holders());
    let loose = l.open(&Terms { max_move: 2_500, min_slots: 1, ..holders() });
    let mixed = Feed { feed: tight.feed, spec: loose.spec };
    let ix = l.post_ix(poster.pubkey(), &mixed, 5_000, [1; 32]);
    l.refused(ix, Some(&poster), BAD_FEED, "the loose feed's terms on the tight feed");
}
