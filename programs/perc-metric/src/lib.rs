//! PERC metric feeds: an oracle module for Percolator markets on numbers that are not coin prices.
//!
//! The Percolator engine reads a "Custom FEED" account: 32 bytes, magic "FEED" at 0, price (USD, six decimals) at 8,
//! confidence at 16 and the slot it was published in at 24. The engine pins the account and its owner program when a
//! market is created, and refuses a price older than the market's limit.
//!
//! A metric is a number somebody has to compute off the chain: how many wallets hold a coin, how much was traded.
//! No program can check it. What this program does check, for every feed, for good:
//!
//! * **what is measured.** A feed's address comes from the hash of its terms: the SHA-256 of its public definition
//!   text, the price of one unit, the largest move of one post and the least wait between two posts. The same
//!   address always has the same terms, so nobody can open a feed under another's name with looser ones, and the
//!   terms can never change.
//! * **how fast it can move.** A post may move the price by at most `max_move_bps` of the last one, and not sooner
//!   than `min_slots` after the last move. A wrong or stolen post is one step, not any number. Posting the same
//!   price again only renews its slot.
//! * **what it was computed from.** Every post carries the SHA-256 of the data snapshot the poster used. The poster
//!   publishes the snapshot; anybody can hash it and recompute the number.
//!
//! Trust, plainly: one fixed `POSTER` key decides every number, within those limits. This is not a decentralised
//! oracle. There is no admin, no close and no way to change the poster or a feed's terms.

use solana_program::{
    account_info::{next_account_info, AccountInfo},
    clock::Clock,
    entrypoint::ProgramResult,
    hash::hashv,
    program::invoke_signed,
    program_error::ProgramError,
    pubkey,
    pubkey::Pubkey,
    rent::Rent,
    system_instruction, system_program,
    sysvar::Sysvar,
};

/// The only key that can post. Derived by the site from its sealed seed (tag `perc-metric-poster-v1`); public
/// address only. It is not the key that posts coin prices.
pub const POSTER: Pubkey = pubkey!("8KDtVSKHyuznTUkypcoJhfATFfNzoBKPzYwZU4JneFPa");
/// "FEED", as the engine expects it at offset 0.
pub const FEED_MAGIC: u32 = 0x4445_4546;
pub const FEED_SIZE: usize = 32;
/// "PMSP".
pub const SPEC_MAGIC: u32 = 0x5053_4d50;
pub const SPEC_SIZE: usize = 160;
/// The engine refuses prices above this (USD with six decimals).
pub const MAX_PRICE: u64 = 1_000_000_000_000;
/// One post moves a price by at most this, whatever a feed's terms ask for: a quarter.
pub const MAX_MOVE_CAP_BPS: u64 = 2_500;
pub const FEED_SEED: &[u8] = b"feed";
pub const SPEC_SEED: &[u8] = b"spec";

pub const ERR_NOT_POSTER: u32 = 1;
pub const ERR_BAD_FEED: u32 = 2;
pub const ERR_BAD_VALUE: u32 = 3;
pub const ERR_ALREADY_OPEN: u32 = 4;
pub const ERR_BAD_TERMS: u32 = 5;
pub const ERR_TOO_FAR: u32 = 6;
pub const ERR_TOO_SOON: u32 = 7;

// The spec account.
const O_BUMP: usize = 4;
const O_FEED_BUMP: usize = 5;
const O_ID: usize = 8;
const O_DEFINITION: usize = 40;
const O_UNIT: usize = 72;
const O_MAX_MOVE: usize = 80;
const O_MIN_SLOTS: usize = 88;
const O_PRICE: usize = 96;
const O_SLOT: usize = 104;
const O_POSTS: usize = 112;
const O_VALUE: usize = 120;
const O_EVIDENCE: usize = 128;

#[cfg(not(feature = "no-entrypoint"))]
solana_program::entrypoint!(process);

pub fn process(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    match data.split_first() {
        Some((0, rest)) => open(program_id, accounts, rest),
        Some((1, rest)) => post(program_id, accounts, rest),
        _ => Err(ProgramError::InvalidInstructionData),
    }
}

fn word(b: &[u8], at: usize) -> u64 {
    u64::from_le_bytes(b[at..at + 8].try_into().unwrap())
}

/// A feed's name: the hash of everything that is fixed about it.
pub fn feed_id(definition: &[u8; 32], unit: u64, max_move_bps: u64, min_slots: u64) -> [u8; 32] {
    hashv(&[b"perc-metric-v1", definition, &unit.to_le_bytes(), &max_move_bps.to_le_bytes(), &min_slots.to_le_bytes()]).to_bytes()
}

/// The price a post may write: `target`, or as far towards it as one post may go from `last`. A post may always
/// move by one unit, so a small price is never stuck where its share rounds to nothing.
pub fn step(last: u64, target: u64, max_move_bps: u64) -> u64 {
    let room = (((last as u128 * max_move_bps as u128) / 10_000) as u64).max(1);
    if target > last { target.min(last.saturating_add(room)) } else { target.max(last - room) }
}

fn create<'a>(payer: &AccountInfo<'a>, account: &AccountInfo<'a>, system: &AccountInfo<'a>, size: usize, seeds: &[&[u8]], program_id: &Pubkey) -> ProgramResult {
    if account.owner == program_id { return Err(ProgramError::Custom(ERR_ALREADY_OPEN)); }
    if !system_program::check_id(account.owner) || !account.data_is_empty() { return Err(ProgramError::Custom(ERR_BAD_FEED)); }
    // Someone may have sent lamports to the address first; top up, then allocate and assign, so that cannot block it.
    let need = Rent::get()?.minimum_balance(size).saturating_sub(account.lamports());
    if need > 0 {
        invoke_signed(&system_instruction::transfer(payer.key, account.key, need), &[payer.clone(), account.clone(), system.clone()], &[])?;
    }
    invoke_signed(&system_instruction::allocate(account.key, size as u64), &[account.clone(), system.clone()], &[seeds])?;
    invoke_signed(&system_instruction::assign(account.key, program_id), &[account.clone(), system.clone()], &[seeds])
}

/// 0 Open: [payer (signer, writable), feed (writable), spec (writable), system program].
/// Data: definition hash (32), unit (u64: millionths of a dollar per one unit of the metric), max_move_bps (u64),
/// min_slots (u64), feed bump (1), spec bump (1). Anyone can open a feed and pays its rent; the addresses follow from
/// the terms, so the terms cannot differ from what the address says.
fn open(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    if data.len() != 58 { return Err(ProgramError::InvalidInstructionData); }
    let it = &mut accounts.iter();
    let (payer, feed, spec, system) = (next_account_info(it)?, next_account_info(it)?, next_account_info(it)?, next_account_info(it)?);
    if !payer.is_signer { return Err(ProgramError::MissingRequiredSignature); }
    if !system_program::check_id(system.key) { return Err(ProgramError::IncorrectProgramId); }
    let definition: [u8; 32] = data[..32].try_into().unwrap();
    let (unit, max_move, min_slots) = (word(data, 32), word(data, 40), word(data, 48));
    if unit == 0 || unit > MAX_PRICE || max_move == 0 || max_move > MAX_MOVE_CAP_BPS || min_slots == 0 {
        return Err(ProgramError::Custom(ERR_BAD_TERMS));
    }
    let id = feed_id(&definition, unit, max_move, min_slots);
    let feed_seeds: &[&[u8]] = &[FEED_SEED, &id, &data[56..57]];
    let spec_seeds: &[&[u8]] = &[SPEC_SEED, &id, &data[57..58]];
    if Pubkey::create_program_address(feed_seeds, program_id).map_err(|_| ProgramError::InvalidSeeds)? != *feed.key { return Err(ProgramError::InvalidSeeds); }
    if Pubkey::create_program_address(spec_seeds, program_id).map_err(|_| ProgramError::InvalidSeeds)? != *spec.key { return Err(ProgramError::InvalidSeeds); }
    create(payer, feed, system, FEED_SIZE, feed_seeds, program_id)?;
    create(payer, spec, system, SPEC_SIZE, spec_seeds, program_id)?;
    feed.try_borrow_mut_data()?[..4].copy_from_slice(&FEED_MAGIC.to_le_bytes());
    let mut s = spec.try_borrow_mut_data()?;
    s[..4].copy_from_slice(&SPEC_MAGIC.to_le_bytes());
    s[O_BUMP] = data[57];
    s[O_FEED_BUMP] = data[56];
    s[O_ID..O_ID + 32].copy_from_slice(&id);
    s[O_DEFINITION..O_DEFINITION + 32].copy_from_slice(&definition);
    s[O_UNIT..O_UNIT + 8].copy_from_slice(&unit.to_le_bytes());
    s[O_MAX_MOVE..O_MAX_MOVE + 8].copy_from_slice(&max_move.to_le_bytes());
    s[O_MIN_SLOTS..O_MIN_SLOTS + 8].copy_from_slice(&min_slots.to_le_bytes());
    Ok(())
}

/// 1 Post: [poster (signer), feed (writable), spec (writable)].
/// Data: value (u64, the metric in its own units), evidence (32: SHA-256 of the published snapshot it was computed
/// from). The price is `value * unit`. The first post is free. A later post of the same price only renews the
/// feed's slot and is always allowed; one that moves the price is refused if it comes sooner than the feed's wait
/// after the last move, or moves further than the feed's step. The feed's slot is always the current one.
fn post(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    if data.len() != 40 { return Err(ProgramError::InvalidInstructionData); }
    let it = &mut accounts.iter();
    let (poster, feed, spec) = (next_account_info(it)?, next_account_info(it)?, next_account_info(it)?);
    if !poster.is_signer || *poster.key != POSTER { return Err(ProgramError::Custom(ERR_NOT_POSTER)); }
    if feed.owner != program_id || feed.data_len() != FEED_SIZE || spec.owner != program_id || spec.data_len() != SPEC_SIZE {
        return Err(ProgramError::Custom(ERR_BAD_FEED));
    }
    let mut s = spec.try_borrow_mut_data()?;
    let mut f = feed.try_borrow_mut_data()?;
    if s[..4] != SPEC_MAGIC.to_le_bytes() || f[..4] != FEED_MAGIC.to_le_bytes() { return Err(ProgramError::Custom(ERR_BAD_FEED)); }
    // The feed is the one this spec describes.
    let feed_seeds: &[&[u8]] = &[FEED_SEED, &s[O_ID..O_ID + 32], &s[O_FEED_BUMP..O_FEED_BUMP + 1]];
    if Pubkey::create_program_address(feed_seeds, program_id).map_err(|_| ProgramError::Custom(ERR_BAD_FEED))? != *feed.key {
        return Err(ProgramError::Custom(ERR_BAD_FEED));
    }
    let value = word(data, 0);
    let price = value.checked_mul(word(&s, O_UNIT)).ok_or(ProgramError::Custom(ERR_BAD_VALUE))?;
    if price == 0 || price > MAX_PRICE { return Err(ProgramError::Custom(ERR_BAD_VALUE)); }
    let slot = Clock::get()?.slot;
    let (posts, last, last_slot) = (word(&s, O_POSTS), word(&s, O_PRICE), word(&s, O_SLOT));
    // Posting the same price again only renews its slot, and is always allowed: the engine refuses an old price, so
    // an order can carry a fresh post. A post that moves the price waits since the last move, and moves one step.
    let moves = posts == 0 || price != last;
    if posts > 0 && moves {
        if slot < last_slot.saturating_add(word(&s, O_MIN_SLOTS)) { return Err(ProgramError::Custom(ERR_TOO_SOON)); }
        if step(last, price, word(&s, O_MAX_MOVE)) != price { return Err(ProgramError::Custom(ERR_TOO_FAR)); }
    }
    s[O_PRICE..O_PRICE + 8].copy_from_slice(&price.to_le_bytes());
    if moves { s[O_SLOT..O_SLOT + 8].copy_from_slice(&slot.to_le_bytes()); }
    s[O_POSTS..O_POSTS + 8].copy_from_slice(&(posts + 1).to_le_bytes());
    s[O_VALUE..O_VALUE + 8].copy_from_slice(&value.to_le_bytes());
    s[O_EVIDENCE..O_EVIDENCE + 32].copy_from_slice(&data[8..40]);
    f[8..16].copy_from_slice(&price.to_le_bytes());
    f[16..24].copy_from_slice(&1u64.to_le_bytes());
    f[24..32].copy_from_slice(&slot.to_le_bytes());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_step_goes_no_further_than_its_share_of_the_last_price() {
        assert_eq!(step(1_000_000, 5_000_000, 500), 1_050_000);
        assert_eq!(step(1_000_000, 10, 500), 950_000);
        assert_eq!(step(1_000_000, 1_020_000, 500), 1_020_000);
        assert_eq!(step(1_000_000, 990_000, 500), 990_000);
        assert_eq!(step(u64::MAX, u64::MAX, 2_500), u64::MAX);
        // A price too small for its share to be one unit still moves, by one unit.
        assert_eq!(step(10, 20, 500), 11);
        assert_eq!(step(10, 0, 500), 9);
        assert_eq!(step(0, 5, 500), 1);
    }

    #[test]
    fn an_id_changes_with_every_term() {
        let d = [7u8; 32];
        let id = feed_id(&d, 1_000, 500, 150);
        assert_ne!(id, feed_id(&[8u8; 32], 1_000, 500, 150));
        assert_ne!(id, feed_id(&d, 1_001, 500, 150));
        assert_ne!(id, feed_id(&d, 1_000, 501, 150));
        assert_ne!(id, feed_id(&d, 1_000, 500, 151));
    }
}
