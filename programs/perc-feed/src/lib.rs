//! PERC price accounts.
//!
//! The Percolator engine reads a "Custom FEED" account: 32 bytes, magic "FEED" at 0, price (USD, six decimals) at 8,
//! confidence at 16 and the slot it was published in at 24. The engine pins the account and its owner program when a
//! market is created, and refuses a price older than the market's limit.
//!
//! This program owns one such account per coin, at the address derived from ["feed", coin]. Anyone can open a coin's
//! account (they pay its rent); only the fixed `POSTER` key can write a price into it, and the slot is always the
//! current one, never caller-supplied. There is no admin, no close and no way to change the poster.
//!
//! Trust: whoever holds the poster key decides the price every market on these accounts trades at.

use solana_program::{
    account_info::{next_account_info, AccountInfo},
    clock::Clock,
    entrypoint::ProgramResult,
    program::invoke_signed,
    program_error::ProgramError,
    pubkey,
    pubkey::Pubkey,
    rent::Rent,
    system_instruction, system_program,
    sysvar::Sysvar,
};

/// The only key that can post a price. Derived by the site from its sealed seed; public address only.
pub const POSTER: Pubkey = pubkey!("Bi93Z9NYnbF4pKaM9LoW4rJk1tw9mhJ6CaSsgBBDw2xQ");
/// "FEED", as the engine expects it at offset 0.
pub const MAGIC: u32 = 0x4445_4546;
pub const FEED_SIZE: usize = 32;
/// The engine refuses prices above this (USD with six decimals).
pub const MAX_PRICE: u64 = 1_000_000_000_000;
pub const SEED: &[u8] = b"feed";

pub const ERR_NOT_POSTER: u32 = 1;
pub const ERR_BAD_FEED: u32 = 2;
pub const ERR_BAD_PRICE: u32 = 3;
pub const ERR_ALREADY_OPEN: u32 = 4;

#[cfg(not(feature = "no-entrypoint"))]
solana_program::entrypoint!(process);

pub fn process(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    match data.split_first() {
        Some((0, rest)) => open(program_id, accounts, rest),
        Some((1, rest)) => post(program_id, accounts, rest),
        _ => Err(ProgramError::InvalidInstructionData),
    }
}

/// 0 Open: [payer (signer, writable), feed (writable), system program], data = coin mint (32 bytes) + bump (1).
fn open(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    if data.len() != 33 { return Err(ProgramError::InvalidInstructionData); }
    let it = &mut accounts.iter();
    let (payer, feed, system) = (next_account_info(it)?, next_account_info(it)?, next_account_info(it)?);
    if !payer.is_signer { return Err(ProgramError::MissingRequiredSignature); }
    if !system_program::check_id(system.key) { return Err(ProgramError::IncorrectProgramId); }
    let seeds: &[&[u8]] = &[SEED, &data[..32], &data[32..33]];
    let expected = Pubkey::create_program_address(seeds, program_id).map_err(|_| ProgramError::InvalidSeeds)?;
    if expected != *feed.key { return Err(ProgramError::InvalidSeeds); }
    if feed.owner == program_id { return Err(ProgramError::Custom(ERR_ALREADY_OPEN)); }
    if !system_program::check_id(feed.owner) || !feed.data_is_empty() { return Err(ProgramError::Custom(ERR_BAD_FEED)); }
    // Someone may have sent lamports to the address first; top up, then allocate and assign, so that cannot block it.
    let need = Rent::get()?.minimum_balance(FEED_SIZE).saturating_sub(feed.lamports());
    if need > 0 {
        invoke_signed(&system_instruction::transfer(payer.key, feed.key, need), &[payer.clone(), feed.clone(), system.clone()], &[])?;
    }
    invoke_signed(&system_instruction::allocate(feed.key, FEED_SIZE as u64), &[feed.clone(), system.clone()], &[seeds])?;
    invoke_signed(&system_instruction::assign(feed.key, program_id), &[feed.clone(), system.clone()], &[seeds])?;
    feed.try_borrow_mut_data()?[..4].copy_from_slice(&MAGIC.to_le_bytes());
    Ok(())
}

/// 1 Post: [poster (signer), feed (writable)], data = price (u64 LE) + confidence (u64 LE).
fn post(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    if data.len() != 16 { return Err(ProgramError::InvalidInstructionData); }
    let it = &mut accounts.iter();
    let (poster, feed) = (next_account_info(it)?, next_account_info(it)?);
    if !poster.is_signer || *poster.key != POSTER { return Err(ProgramError::Custom(ERR_NOT_POSTER)); }
    if feed.owner != program_id || feed.data_len() != FEED_SIZE { return Err(ProgramError::Custom(ERR_BAD_FEED)); }
    let price = u64::from_le_bytes(data[..8].try_into().unwrap());
    let conf = u64::from_le_bytes(data[8..16].try_into().unwrap());
    if price == 0 || price > MAX_PRICE || conf > price { return Err(ProgramError::Custom(ERR_BAD_PRICE)); }
    let slot = Clock::get()?.slot;
    let mut bytes = feed.try_borrow_mut_data()?;
    if bytes[..4] != MAGIC.to_le_bytes() { return Err(ProgramError::Custom(ERR_BAD_FEED)); }
    bytes[8..16].copy_from_slice(&price.to_le_bytes());
    bytes[16..24].copy_from_slice(&conf.to_le_bytes());
    bytes[24..32].copy_from_slice(&slot.to_le_bytes());
    Ok(())
}
