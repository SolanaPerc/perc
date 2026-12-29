//! Differential test: the compiled programs against the Lean model.
//!
//! `programs/perc-oracle/vectors/oracle.txt` is printed by the Lean definitions (`scripts/Vectors.lean`): for
//! generated and boundary inputs, what the model says each instruction does. This test replays every `feed`,
//! `post` and `coin` line against the compiled bytes in LiteSVM and requires the same outcome and the same
//! stored words. The bytes are `build/perc_metric.so` and `../perc-feed/build/perc_feed.so`, whose SHA-256 the
//! test checks against the fingerprints recorded for mainnet before it runs anything.
//!
//! Signature checking is switched off in this machine (`with_sigverify(false)`), so the poster's account can be
//! marked as a signer without its key. What is exercised is the program's own check (`is_signer` and the fixed
//! address), not ed25519: that a signer flag means a valid signature is the Solana runtime's rule.
//!
//! A passing run is agreement on these inputs. It is not a proof about the compiled bytes.
use litesvm::LiteSVM;
use sha2::{Digest, Sha256};
use solana_address::Address;
use solana_clock::Clock;
use solana_instruction::{AccountMeta, Instruction};
use solana_keypair::Keypair;
use solana_message::Message;
use solana_signer::Signer;
use solana_transaction::Transaction;
use std::str::FromStr;

const METRIC_POSTER: &str = "8KDtVSKHyuznTUkypcoJhfATFfNzoBKPzYwZU4JneFPa";
const COIN_POSTER: &str = "Bi93Z9NYnbF4pKaM9LoW4rJk1tw9mhJ6CaSsgBBDw2xQ";
const METRIC_SHA: &str = "e17bfcac88745fcc727c2ff7ef5d94abb2bf305270e3e513a6675d64cb330881";
const COIN_SHA: &str = "1c8e2864e8392515a980c9983b3e0dc90878017aea2bd2ecb8b2fe112f843d6f";

fn vectors() -> String {
    let path = std::env::var("PERC_ORACLE_VECTORS").unwrap_or_else(|_| "../../perc-oracle/vectors/oracle.txt".into());
    std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{path} missing ({e})"))
}

fn program(env: &str, default: &str, sha: &str) -> Vec<u8> {
    let path = std::env::var(env).unwrap_or_else(|_| default.into());
    let bytes = std::fs::read(&path).unwrap_or_else(|e| panic!("{path} missing ({e})"));
    let got: String = Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect();
    assert_eq!(got, sha, "{path} is not the build recorded for mainnet");
    bytes
}

struct Lab {
    svm: LiteSVM,
    program: Address,
    payer: Keypair,
}

impl Lab {
    fn new(bytes: &[u8]) -> Self {
        let mut svm = LiteSVM::new().with_sigverify(false);
        let (program, payer) = (Address::new_unique(), Keypair::new());
        svm.add_program(program, bytes).unwrap();
        svm.airdrop(&payer.pubkey(), 1_000_000_000_000).unwrap();
        Lab { svm, program, payer }
    }

    fn slot(&mut self, slot: u64) {
        let mut clock: Clock = self.svm.get_sysvar();
        clock.slot = slot;
        self.svm.set_sysvar(&clock);
    }

    /// The custom error code, or 0 when the transaction succeeded.
    fn send(&mut self, ix: Instruction) -> u32 {
        let msg = Message::new_with_blockhash(&[ix], Some(&self.payer.pubkey()), &self.svm.latest_blockhash());
        let sent = self.svm.send_transaction(Transaction::new_unsigned(msg));
        self.svm.expire_blockhash();
        match sent {
            Ok(_) => 0,
            Err(e) => {
                let text = format!("{:?}", e.err);
                let at = text.find("Custom(").unwrap_or_else(|| panic!("an error that is not the program's: {text} {:?}", e.meta.logs));
                text[at + 7..].split(')').next().unwrap().parse().unwrap()
            }
        }
    }

    fn word(&self, a: &Address, off: usize) -> u64 {
        u64::from_le_bytes(self.svm.get_account(a).unwrap().data[off..off + 8].try_into().unwrap())
    }
}

fn code(name: &str) -> u32 {
    match name {
        "ok" => 0,
        "notPoster" => 1,
        "badFeed" => 2,
        "badValue" | "badPrice" => 3,
        "alreadyOpen" => 4,
        "badTerms" => 5,
        "tooFar" => 6,
        "tooSoon" => 7,
        other => panic!("the model printed {other}, which no reachable post should give"),
    }
}

#[test]
fn the_metric_program_agrees_with_the_lean_model() {
    let mut l = Lab::new(&program("PERC_METRIC_SO", "../build/perc_metric.so", METRIC_SHA));
    let (poster, stranger) = (Address::from_str(METRIC_POSTER).unwrap(), Address::new_unique());
    let (mut feeds, mut posts, mut accepted, mut moved) = (0u32, 0u32, 0u32, 0u32);
    let mut open: Option<(Address, Address)> = None;
    for (n, line) in vectors().lines().enumerate() {
        let f: Vec<&str> = line.split(' ').collect();
        let num = |i: usize| f[i].parse::<u64>().unwrap_or_else(|_| panic!("line {}: {line}", n + 1));
        match f[0] {
            "feed" => {
                feeds += 1;
                let definition: [u8; 32] = Sha256::digest(format!("differential feed {feeds}")).into();
                let (unit, max_move, min_slots) = (num(1), num(2), num(3));
                let mut h = Sha256::new();
                h.update(b"perc-metric-v1");
                h.update(definition);
                for w in [unit, max_move, min_slots] {
                    h.update(w.to_le_bytes());
                }
                let id: [u8; 32] = h.finalize().into();
                let (feed, fb) = Address::find_program_address(&[b"feed", &id], &l.program);
                let (spec, sb) = Address::find_program_address(&[b"spec", &id], &l.program);
                let mut data = vec![0u8];
                data.extend_from_slice(&definition);
                for w in [unit, max_move, min_slots] {
                    data.extend_from_slice(&w.to_le_bytes());
                }
                data.extend_from_slice(&[fb, sb]);
                let ix = Instruction::new_with_bytes(l.program, &data, vec![
                    AccountMeta::new(l.payer.pubkey(), true),
                    AccountMeta::new(feed, false),
                    AccountMeta::new(spec, false),
                    AccountMeta::new_readonly(Address::default(), false),
                ]);
                assert_eq!(l.send(ix), code(f[4]), "line {}: {line}", n + 1);
                open = (f[4] == "ok").then_some((feed, spec));
                if let Some((_, spec)) = open {
                    assert_eq!((l.word(&spec, 72), l.word(&spec, 80), l.word(&spec, 88), l.word(&spec, 112)), (unit, max_move, min_slots, 0), "line {}", n + 1);
                }
            }
            "post" => {
                posts += 1;
                let (feed, spec) = open.expect("a post line after a feed that opened");
                let (value, slot) = (num(2), num(3));
                let before = l.word(&spec, 96);
                let terms = l.svm.get_account(&spec).unwrap().data[..96].to_vec();
                l.slot(slot);
                let mut data = vec![1u8];
                data.extend_from_slice(&value.to_le_bytes());
                data.extend_from_slice(&[(value % 251) as u8; 32]);
                let by = if f[1] == "1" { poster } else { stranger };
                let ix = Instruction::new_with_bytes(l.program, &data, vec![AccountMeta::new_readonly(by, true), AccountMeta::new(feed, false), AccountMeta::new(spec, false)]);
                assert_eq!(l.send(ix), code(f[4]), "line {}: {line}", n + 1);
                let got = (l.word(&spec, 96), l.word(&spec, 104), l.word(&spec, 112), l.word(&spec, 120), l.word(&feed, 24));
                assert_eq!(got, (num(5), num(6), num(7), num(8), num(9)), "line {}: {line}", n + 1);
                assert_eq!(l.word(&feed, 8), got.0, "line {}: the engine's account holds the same price", n + 1);
                assert_eq!(l.svm.get_account(&spec).unwrap().data[..96], terms[..], "line {}: a post changed the feed's terms", n + 1);
                if f[4] == "ok" {
                    accepted += 1;
                    assert_eq!(l.svm.get_account(&spec).unwrap().data[128..160], [(value % 251) as u8; 32], "line {}: the stored hash is the post's", n + 1);
                    assert_eq!(l.word(&feed, 16), 1, "line {}: confidence one", n + 1);
                    if got.0 != before {
                        moved += 1;
                    }
                }
            }
            _ => {}
        }
    }
    assert!(feeds > 20 && posts > 900 && accepted > 300 && moved > 150, "too few lines ran: {feeds} feeds, {posts} posts, {accepted} accepted, {moved} moved");
    println!("metric program: {feeds} feed lines, {posts} post lines, {accepted} accepted, {moved} changed the price; all agree with the Lean model");
}

#[test]
fn the_coin_price_program_agrees_with_the_lean_model() {
    let mut l = Lab::new(&program("PERC_FEED_SO", "../../perc-feed/build/perc_feed.so", COIN_SHA));
    let (poster, stranger, mint) = (Address::from_str(COIN_POSTER).unwrap(), Address::new_unique(), Address::new_unique());
    let (feed, bump) = Address::find_program_address(&[b"feed", mint.as_ref()], &l.program);
    let mut data = vec![0u8];
    data.extend_from_slice(mint.as_ref());
    data.push(bump);
    let ix = Instruction::new_with_bytes(l.program, &data, vec![AccountMeta::new(l.payer.pubkey(), true), AccountMeta::new(feed, false), AccountMeta::new_readonly(Address::default(), false)]);
    assert_eq!(l.send(ix), 0, "opening the coin's price account");
    let (mut lines, mut accepted) = (0u32, 0u32);
    for (n, line) in vectors().lines().enumerate() {
        let f: Vec<&str> = line.split(' ').collect();
        if f[0] != "coin" {
            continue;
        }
        lines += 1;
        let num = |i: usize| f[i].parse::<u64>().unwrap_or_else(|_| panic!("line {}: {line}", n + 1));
        let (price, conf, slot) = (num(2), num(3), num(4));
        let before = (l.word(&feed, 8), l.word(&feed, 16), l.word(&feed, 24));
        l.slot(slot);
        let mut data = vec![1u8];
        data.extend_from_slice(&price.to_le_bytes());
        data.extend_from_slice(&conf.to_le_bytes());
        let by = if f[1] == "1" { poster } else { stranger };
        let ix = Instruction::new_with_bytes(l.program, &data, vec![AccountMeta::new_readonly(by, true), AccountMeta::new(feed, false)]);
        assert_eq!(l.send(ix), code(f[5]), "line {}: {line}", n + 1);
        let after = (l.word(&feed, 8), l.word(&feed, 16), l.word(&feed, 24));
        if f[5] == "ok" {
            accepted += 1;
            assert_eq!(after, (price, conf, slot), "line {}: {line}", n + 1);
        } else {
            assert_eq!(after, before, "line {}: a refused post changed the account", n + 1);
        }
    }
    assert!(lines >= 300 && accepted > 100, "too few lines ran: {lines}, {accepted} accepted");
    println!("coin price program: {lines} lines, {accepted} accepted; all agree with the Lean model");
}
