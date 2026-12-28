//! Local research program. No production address. See README.md for the ABI and trust boundaries.
//! A farm is never recycled: its PDA remains after the sponsor recovers the unallocated reserve.
mod state;
pub use state::reward;

use solana_program::{
    account_info::AccountInfo,
    clock::Clock,
    entrypoint::ProgramResult,
    program::{invoke, invoke_signed},
    program_error::ProgramError as Error,
    program_pack::Pack,
    pubkey,
    pubkey::Pubkey,
    rent::Rent,
    sysvar::Sysvar,
};
use solana_system_interface::{instruction as system, program as system_program};
use spl_token::{
    instruction as token,
    state::{Account as Token, AccountState, Mint},
};
use state::{Farm, FARM_LEN, POSITION_LEN};

pub const MINT: Pubkey = pubkey!("2egvfkeDNvEShcRkRCyWitcm7eR5pRxJaarHyyXRperc");
pub const DECIMALS: u8 = 6;

#[cfg(not(feature = "no-entrypoint"))]
solana_program::entrypoint!(process);

#[derive(Debug, PartialEq)]
enum Action {
    Init {
        id: u64,
        budget: u64,
        start: u64,
        end: u64,
    },
    Join(u64),
    Exit,
    Reclaim,
}

impl Action {
    fn decode(data: &[u8]) -> Result<Self, Error> {
        let int = |i: usize| -> Result<u64, Error> {
            let bytes = data.get(i..i + 8).ok_or(Error::InvalidInstructionData)?;
            Ok(u64::from_le_bytes(
                bytes
                    .try_into()
                    .map_err(|_| Error::InvalidInstructionData)?,
            ))
        };
        match data {
            [0, ..] if data.len() == 33 => Ok(Self::Init {
                id: int(1)?,
                budget: int(9)?,
                start: int(17)?,
                end: int(25)?,
            }),
            [1, ..] if data.len() == 9 => Ok(Self::Join(int(1)?)),
            [2] => Ok(Self::Exit),
            [3] => Ok(Self::Reclaim),
            _ => Err(Error::InvalidInstructionData),
        }
    }

    fn check_accounts(&self, accounts: &[AccountInfo]) -> ProgramResult {
        let count = match self {
            Self::Init { .. } | Self::Exit => 7,
            Self::Join(_) => 8,
            Self::Reclaim => 6,
        };
        if accounts.len() != count {
            return Err(Error::InvalidArgument);
        }
        if !accounts[0].is_signer {
            return Err(Error::MissingRequiredSignature);
        }
        for (index, account) in accounts.iter().enumerate() {
            if accounts[..index].iter().any(|a| a.key == account.key) {
                return Err(Error::InvalidArgument);
            }
            if (index < 4 || (index == 6 && matches!(self, Self::Join(_) | Self::Exit)))
                && !account.is_writable
            {
                return Err(Error::InvalidArgument);
            }
        }
        let mint = &accounts[4];
        if mint.key != &MINT
            || mint.owner != &spl_token::ID
            || accounts[5].key != &spl_token::ID
            || !accounts[5].executable
        {
            return Err(Error::IncorrectProgramId);
        }
        let meta = Mint::unpack(&mint.try_borrow_data()?)?;
        if meta.decimals != DECIMALS || meta.freeze_authority.is_some() {
            return Err(Error::InvalidAccountData);
        }
        check_token(&accounts[1], accounts[0].key, false)?;
        Ok(())
    }
}

fn check_token(account: &AccountInfo, authority: &Pubkey, escrow: bool) -> Result<u64, Error> {
    if account.owner != &spl_token::ID {
        return Err(Error::IllegalOwner);
    }
    let value = Token::unpack(&account.try_borrow_data()?)?;
    if value.mint != MINT
        || value.owner != *authority
        || value.state != AccountState::Initialized
        || value.is_native.is_some()
        || escrow && (value.delegate.is_some() || value.close_authority.is_some())
    {
        return Err(Error::InvalidAccountData);
    }
    Ok(value.amount)
}

fn pda(program: &Pubkey, account: &AccountInfo, seeds: &[&[u8]]) -> Result<u8, Error> {
    let (expected, bump) = Pubkey::find_program_address(seeds, program);
    if account.key != &expected {
        return Err(Error::InvalidSeeds);
    }
    Ok(bump)
}

// The native test harness supplies preallocated buffers instead of invoking the system program.
// AccountInfo::resize requires the validator's original memory layout.
trait PdaLifecycle {
    fn create<'a>(
        payer: &AccountInfo<'a>,
        target: &AccountInfo<'a>,
        sys: &AccountInfo<'a>,
        size: usize,
        owner: &Pubkey,
        seeds: &[&[u8]],
    ) -> ProgramResult;
    fn retire(position: &AccountInfo) -> ProgramResult;
}
struct Chain;
impl PdaLifecycle for Chain {
    // A pre-funded system account at the PDA must be empty. Allocate and assign instead of
    // create_account, so an unsolicited lamport transfer doesn't prevent enrollment.
    fn create<'a>(
        payer: &AccountInfo<'a>,
        target: &AccountInfo<'a>,
        sys: &AccountInfo<'a>,
        size: usize,
        owner: &Pubkey,
        seeds: &[&[u8]],
    ) -> ProgramResult {
        if sys.key != &system_program::ID || !sys.executable {
            return Err(Error::IncorrectProgramId);
        }
        if target.owner != &system_program::ID || !target.data_is_empty() {
            return Err(Error::AccountAlreadyInitialized);
        }
        let needed = Rent::get()?
            .minimum_balance(size)
            .saturating_sub(target.lamports());
        if needed > 0 {
            invoke(
                &system::transfer(payer.key, target.key, needed),
                &[payer.clone(), target.clone(), sys.clone()],
            )?;
        }
        invoke_signed(
            &system::allocate(target.key, size as u64),
            &[target.clone(), sys.clone()],
            &[seeds],
        )?;
        invoke_signed(
            &system::assign(target.key, owner),
            &[target.clone(), sys.clone()],
            &[seeds],
        )
    }

    fn retire(position: &AccountInfo) -> ProgramResult {
        position.resize(0)?;
        position.assign(&system_program::ID);
        Ok(())
    }
}
fn transfer<'a>(
    from: &AccountInfo<'a>,
    to: &AccountInfo<'a>,
    owner: &AccountInfo<'a>,
    mint: &AccountInfo<'a>,
    program: &AccountInfo<'a>,
    amount: u64,
    seeds: &[&[&[u8]]],
) -> ProgramResult {
    let ix = token::transfer_checked(
        &spl_token::ID,
        from.key,
        mint.key,
        to.key,
        owner.key,
        &[],
        amount,
        DECIMALS,
    )?;
    invoke_signed(
        &ix,
        &[
            from.clone(),
            mint.clone(),
            to.clone(),
            owner.clone(),
            program.clone(),
        ],
        seeds,
    )
}

pub fn process(program: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    apply::<Chain>(program, accounts, data, Clock::get()?.slot)
}

fn apply<R: PdaLifecycle>(
    program: &Pubkey,
    accounts: &[AccountInfo],
    data: &[u8],
    slot: u64,
) -> ProgramResult {
    let action = Action::decode(data)?;
    action.check_accounts(accounts)?;
    let [actor, wallet, pool, escrow, mint, token_program, ..] = accounts else {
        return Err(Error::NotEnoughAccountKeys);
    };
    let state = if let Action::Init {
        id,
        budget,
        start,
        end,
    } = action
    {
        Farm::init(*actor.key, id, budget, start, end, slot)?
    } else {
        if pool.owner != program {
            return Err(Error::IllegalOwner);
        }
        Farm::read(&pool.try_borrow_data()?)?
    };
    let id = state.id.to_le_bytes();
    let bump = pda(program, pool, &[b"farm", state.sponsor.as_ref(), &id])?;
    let signer: &[&[u8]] = &[b"farm", state.sponsor.as_ref(), &id, &[bump]];
    let escrow_bump = pda(program, escrow, &[b"escrow", pool.key.as_ref()])?;

    if matches!(action, Action::Init { .. }) {
        R::create(actor, pool, &accounts[6], FARM_LEN, program, signer)?;
        R::create(
            actor,
            escrow,
            &accounts[6],
            Token::LEN,
            &spl_token::ID,
            &[b"escrow", pool.key.as_ref(), &[escrow_bump]],
        )?;
        let init = token::initialize_account3(&spl_token::ID, escrow.key, mint.key, pool.key)?;
        invoke(
            &init,
            &[escrow.clone(), mint.clone(), token_program.clone()],
        )?;
    } else if check_token(escrow, pool.key, true)? < state.backing()? {
        return Err(Error::InsufficientFunds);
    }

    let next = match action {
        Action::Init { .. } => {
            transfer(
                wallet,
                escrow,
                actor,
                mint,
                token_program,
                state.budget,
                &[],
            )?;
            state
        }
        Action::Join(stake) => {
            let next = state.enroll(stake, slot)?;
            let position = &accounts[6];
            let bump = pda(
                program,
                position,
                &[b"position", pool.key.as_ref(), actor.key.as_ref()],
            )?;
            R::create(
                actor,
                position,
                &accounts[7],
                POSITION_LEN,
                program,
                &[b"position", pool.key.as_ref(), actor.key.as_ref(), &[bump]],
            )?;
            transfer(wallet, escrow, actor, mint, token_program, stake, &[])?;
            state::write_position(
                &mut position.try_borrow_mut_data()?,
                pool.key,
                actor.key,
                stake,
            )?;
            next
        }
        Action::Exit => {
            let position = &accounts[6];
            pda(
                program,
                position,
                &[b"position", pool.key.as_ref(), actor.key.as_ref()],
            )?;
            if position.owner != program {
                return Err(Error::IllegalOwner);
            }
            let stake = state::read_position(&position.try_borrow_data()?, pool.key, actor.key)?;
            let (next, amount) = state.exit(stake, slot)?;
            transfer(escrow, wallet, pool, mint, token_program, amount, &[signer])?;
            // Return position rent only to the original signed wallet and invalidate the position.
            let refunded = actor
                .lamports()
                .checked_add(position.lamports())
                .ok_or(Error::ArithmeticOverflow)?;
            **actor.try_borrow_mut_lamports()? = refunded;
            **position.try_borrow_mut_lamports()? = 0;
            R::retire(position)?;
            next
        }
        Action::Reclaim => {
            let (next, amount) = state.reclaim(*actor.key, slot)?;
            if amount > 0 {
                transfer(escrow, wallet, pool, mint, token_program, amount, &[signer])?;
            }
            next
        }
    };
    // Unsolicited tokens are ignored; sponsor recovery never includes them or unpaid principal.
    if check_token(escrow, pool.key, true)? < next.backing()? {
        return Err(Error::InsufficientFunds);
    }
    next.write(&mut pool.try_borrow_mut_data()?)
}

#[cfg(test)]
mod tests;
