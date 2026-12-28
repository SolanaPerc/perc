//! TEST ONLY. A private chain loads this at the price program's address, so the copied price account (still owned
//! by that address) can be rewritten by a rehearsal: `[offset: u32 LE][bytes]` overwrites account 0 from `offset`.
//! It has no checks at all and must never be deployed to a real network.
use solana_program::{account_info::AccountInfo, entrypoint, entrypoint::ProgramResult, program_error::ProgramError, pubkey::Pubkey};
entrypoint!(process);
fn process(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let account = accounts.first().ok_or(ProgramError::NotEnoughAccountKeys)?;
    if account.owner != program_id { return Err(ProgramError::IllegalOwner); }
    if data.len() < 4 { return Err(ProgramError::InvalidInstructionData); }
    let offset = u32::from_le_bytes([data[0], data[1], data[2], data[3]]) as usize;
    let bytes = &data[4..];
    let mut target = account.try_borrow_mut_data()?;
    let end = offset.checked_add(bytes.len()).ok_or(ProgramError::InvalidInstructionData)?;
    if end > target.len() { return Err(ProgramError::AccountDataTooSmall); }
    target[offset..end].copy_from_slice(bytes);
    Ok(())
}
