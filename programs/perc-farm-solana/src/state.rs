//! Accounting only. The caller authenticates the position and obtains the slot from Clock.

use solana_program::{program_error::ProgramError as Error, pubkey::Pubkey};

pub const FARM_LEN: usize = 97;
pub const POSITION_LEN: usize = 80;
const FARM_TAG: &[u8; 8] = b"PERCFARM";
const POSITION_TAG: &[u8; 8] = b"PERCPOS1";

#[derive(Copy, Clone, Debug, PartialEq)]
pub struct Farm {
    pub sponsor: Pubkey,
    pub id: u64,
    pub budget: u64,
    pub start: u64,
    pub end: u64,
    pub denominator: u64,
    pub outstanding: u64,
    pub reserve: u64,
    pub closed: bool,
}

// Addressed once the corresponding farm/position size has been checked.
fn word(bytes: &[u8], at: usize) -> Result<u64, Error> {
    Ok(u64::from_le_bytes(
        bytes[at..at + 8]
            .try_into()
            .map_err(|_| Error::InvalidAccountData)?,
    ))
}

pub fn reward(
    budget: u64,
    stake: u64,
    total: u64,
    start: u64,
    duration: u64,
    slot: u64,
) -> Result<u64, Error> {
    if total == 0 || duration == 0 {
        return Ok(0);
    }
    if stake > total {
        return Err(Error::InvalidAccountData);
    }
    let cap = (budget as u128) * (stake as u128) / (total as u128);
    let elapsed = slot.saturating_sub(start).min(duration);
    // cap <= budget, elapsed <= duration: both products of u64 values fit u128.
    u64::try_from(cap * (elapsed as u128) / (duration as u128))
        .map_err(|_| Error::ArithmeticOverflow)
}

impl Farm {
    pub fn init(
        sponsor: Pubkey,
        id: u64,
        budget: u64,
        start: u64,
        end: u64,
        slot: u64,
    ) -> Result<Self, Error> {
        if budget == 0 || slot >= start || start >= end {
            return Err(Error::InvalidArgument);
        }
        Ok(Self {
            sponsor,
            id,
            budget,
            start,
            end,
            denominator: 0,
            outstanding: 0,
            reserve: budget,
            closed: false,
        })
    }

    pub fn backing(&self) -> Result<u64, Error> {
        self.outstanding
            .checked_add(self.reserve)
            .ok_or(Error::ArithmeticOverflow)
    }

    fn validate(&self) -> Result<(), Error> {
        if self.start >= self.end
            || self.budget == 0
            || self.reserve > self.budget
            || self.outstanding > self.denominator
            || self.denominator.checked_add(self.budget).is_none()
            || self.closed && self.backing()? != 0
        {
            return Err(Error::InvalidAccountData);
        }
        Ok(())
    }

    pub fn enroll(self, stake: u64, slot: u64) -> Result<Self, Error> {
        if self.closed
            || slot >= self.start
            || stake == 0
            || self.denominator != self.outstanding
            || self.reserve != self.budget
        {
            return Err(Error::InvalidArgument);
        }
        let total = self
            .denominator
            .checked_add(stake)
            .ok_or(Error::ArithmeticOverflow)?;
        total
            .checked_add(self.budget)
            .ok_or(Error::ArithmeticOverflow)?;
        Ok(Self {
            denominator: total,
            outstanding: total,
            ..self
        })
    }

    pub fn exit(self, stake: u64, slot: u64) -> Result<(Self, u64), Error> {
        if self.closed || stake == 0 || stake > self.outstanding {
            return Err(Error::InvalidArgument);
        }
        let earned = reward(
            self.budget,
            stake,
            self.denominator,
            self.start,
            self.end - self.start,
            slot,
        )?;
        let outstanding = self.outstanding - stake;
        let denominator = if slot < self.start {
            outstanding
        } else {
            self.denominator
        };
        let reserve = self
            .reserve
            .checked_sub(earned)
            .ok_or(Error::InsufficientFunds)?;
        let payout = stake.checked_add(earned).ok_or(Error::ArithmeticOverflow)?;
        Ok((
            Self {
                denominator,
                outstanding,
                reserve,
                ..self
            },
            payout,
        ))
    }

    pub fn reclaim(self, actor: Pubkey, slot: u64) -> Result<(Self, u64), Error> {
        if self.closed || actor != self.sponsor || slot < self.end || self.outstanding != 0 {
            return Err(Error::InvalidArgument);
        }
        Ok((
            Self {
                closed: true,
                reserve: 0,
                ..self
            },
            self.reserve,
        ))
    }

    pub fn read(bytes: &[u8]) -> Result<Self, Error> {
        if bytes.len() != FARM_LEN || &bytes[..8] != FARM_TAG || bytes[96] > 1 {
            return Err(Error::InvalidAccountData);
        }
        let farm = Self {
            sponsor: Pubkey::new_from_array(
                bytes[8..40]
                    .try_into()
                    .map_err(|_| Error::InvalidAccountData)?,
            ),
            id: word(bytes, 40)?,
            budget: word(bytes, 48)?,
            start: word(bytes, 56)?,
            end: word(bytes, 64)?,
            denominator: word(bytes, 72)?,
            outstanding: word(bytes, 80)?,
            reserve: word(bytes, 88)?,
            closed: bytes[96] == 1,
        };
        farm.validate()?;
        Ok(farm)
    }

    pub fn write(&self, bytes: &mut [u8]) -> Result<(), Error> {
        self.validate()?;
        if bytes.len() != FARM_LEN {
            return Err(Error::InvalidAccountData);
        }
        bytes[..8].copy_from_slice(FARM_TAG);
        bytes[8..40].copy_from_slice(self.sponsor.as_ref());
        for (out, item) in bytes[40..96].chunks_exact_mut(8).zip([
            self.id,
            self.budget,
            self.start,
            self.end,
            self.denominator,
            self.outstanding,
            self.reserve,
        ]) {
            out.copy_from_slice(&item.to_le_bytes());
        }
        bytes[96] = self.closed.into();
        Ok(())
    }
}

pub fn write_position(
    bytes: &mut [u8],
    farm: &Pubkey,
    owner: &Pubkey,
    stake: u64,
) -> Result<(), Error> {
    if bytes.len() != POSITION_LEN || stake == 0 {
        return Err(Error::InvalidAccountData);
    }
    bytes[..8].copy_from_slice(POSITION_TAG);
    bytes[8..40].copy_from_slice(farm.as_ref());
    bytes[40..72].copy_from_slice(owner.as_ref());
    bytes[72..].copy_from_slice(&stake.to_le_bytes());
    Ok(())
}

pub fn read_position(bytes: &[u8], farm: &Pubkey, owner: &Pubkey) -> Result<u64, Error> {
    if bytes.len() != POSITION_LEN
        || &bytes[..8] != POSITION_TAG
        || &bytes[8..40] != farm.as_ref()
        || &bytes[40..72] != owner.as_ref()
    {
        return Err(Error::InvalidAccountData);
    }
    let stake = word(bytes, 72)?;
    if stake == 0 {
        return Err(Error::InvalidAccountData);
    }
    Ok(stake)
}
