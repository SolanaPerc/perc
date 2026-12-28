use super::*;
use solana_program::{
    instruction::Instruction,
    program_stubs::{set_syscall_stubs, SyscallStubs},
};
use std::str::FromStr;
const PROGRAM: Pubkey = Pubkey::new_from_array([1; 32]);
const SPONSOR: Pubkey = Pubkey::new_from_array([2; 32]);
const STAKER: Pubkey = Pubkey::new_from_array([3; 32]);
const ID: u64 = 0x0102030405060708;

fn payload(tag: u8, words: &[u64]) -> Vec<u8> {
    let mut bytes = vec![tag];
    for w in words {
        bytes.extend_from_slice(&w.to_le_bytes());
    }
    bytes
}

#[test]
fn strict_instruction_encoding() {
    assert_eq!(
        Action::decode(&payload(0, &[ID, 100, 10, 20])),
        Ok(Action::Init {
            id: ID,
            budget: 100,
            start: 10,
            end: 20
        })
    );
    assert_eq!(Action::decode(&payload(1, &[9])), Ok(Action::Join(9)));
    for bad in [
        vec![],
        vec![0; 32],
        vec![1; 10],
        vec![2, 0],
        vec![3, 0],
        vec![4],
    ] {
        assert_eq!(Action::decode(&bad), Err(Error::InvalidInstructionData));
    }
}

#[test]
fn pda_parity_with_typescript() {
    let (farm, a) =
        Pubkey::find_program_address(&[b"farm", SPONSOR.as_ref(), &ID.to_le_bytes()], &PROGRAM);
    let (escrow, b) = Pubkey::find_program_address(&[b"escrow", farm.as_ref()], &PROGRAM);
    let (position, c) =
        Pubkey::find_program_address(&[b"position", farm.as_ref(), STAKER.as_ref()], &PROGRAM);
    assert_eq!(
        farm,
        Pubkey::from_str("CqMF7Bk7Kr4qAgKdhdZEKooydkmXZrsJ1ZF2Tw5mAbi4").unwrap()
    );
    assert_eq!(
        escrow,
        Pubkey::from_str("53bsFDeVTTn9fkvkaFN5RvSYyQoEmPZquKtWMdNZE2KZ").unwrap()
    );
    assert_eq!(
        position,
        Pubkey::from_str("Aq9TZMNZ1YhcvGJt8fcukRvc7JmV6h8nHRyVtaMsSkiz").unwrap()
    );
    assert_eq!((a, b, c), (248, 254, 252));
}

#[test]
fn rejects_bad_windows_and_missing_budget() {
    for (budget, start, end) in [(0, 10, 11), (1, 9, 11), (1, 10, 10), (1, 11, 10)] {
        assert!(Farm::init(SPONSOR, ID, budget, start, end, 9).is_err());
    }
}

#[test]
fn cancel_before_cutoff_and_rejoin() {
    let initial = Farm::init(SPONSOR, ID, 103, 10, 20, 9).unwrap();
    let joined = initial.enroll(5, 9).unwrap();
    assert_eq!(joined.exit(5, 9), Ok((initial, 5)));
    assert!(initial.enroll(0, 9).is_err());
    assert!(initial.enroll(5, 10).is_err());
    assert_eq!(initial.enroll(6, 9).unwrap().exit(6, 10).unwrap().1, 6);
}

#[test]
fn both_floors_and_frozen_denominator() {
    let farm = Farm::init(SPONSOR, ID, 11, 10, 20, 9)
        .unwrap()
        .enroll(1, 9)
        .unwrap()
        .enroll(2, 9)
        .unwrap();
    // floor(floor(11/3)*6/10) = 1, whereas rounding just once would give 2.
    let (farm, first) = farm.exit(1, 16).unwrap();
    assert_eq!(first, 2);
    assert_eq!(farm.denominator, 3);
    assert_eq!(farm.outstanding, 2);
    assert!(farm.reclaim(SPONSOR, 21).is_err());
    let (farm, second) = farm.exit(2, 200).unwrap();
    assert_eq!(second, 9);
    assert!(farm.reclaim(STAKER, 200).is_err());
    let (done, refund) = farm.reclaim(SPONSOR, 200).unwrap();
    assert_eq!(refund, 3);
    assert_eq!(first + second + refund, 11 + 3);
    assert_eq!(done.backing(), Ok(0));
    assert!(done.reclaim(SPONSOR, 201).is_err());
}

#[test]
fn unused_pool_refund_and_integer_limits() {
    let empty = Farm::init(SPONSOR, ID, 100, 10, 20, 0).unwrap();
    assert!(empty.reclaim(SPONSOR, 19).is_err());
    assert_eq!(empty.reclaim(SPONSOR, 20).unwrap().1, 100);
    assert!(empty.enroll(u64::MAX, 1).is_err());
    assert_eq!(
        reward(u64::MAX, u64::MAX, u64::MAX, 0, u64::MAX, u64::MAX),
        Ok(u64::MAX)
    );
    assert_eq!(reward(1, 1, 0, 1, 1, 1), Ok(0));
    assert_eq!(reward(1, 1, 1, 1, 0, 1), Ok(0));
}

#[test]
fn reject_malformed_records() {
    let mut farm = [0u8; FARM_LEN];
    let current = Farm::init(SPONSOR, ID, 100, 10, 20, 1).unwrap();
    current.write(&mut farm).unwrap();
    assert_eq!(Farm::read(&farm), Ok(current));
    farm[96] = 2;
    assert!(Farm::read(&farm).is_err());
    farm[96] = 0;
    farm[88] = 101;
    assert!(Farm::read(&farm).is_err());
    let mut pos = [0u8; POSITION_LEN];
    state::write_position(&mut pos, &SPONSOR, &STAKER, 10).unwrap();
    assert!(state::read_position(&pos, &STAKER, &SPONSOR).is_err());
    assert!(state::read_position(&pos[..79], &SPONSOR, &STAKER).is_err());
}

#[test]
fn exhaustive_small_two_staker_rounds() {
    for budget in 1..=16 {
        for a in 1..=7 {
            for b in 1..=7 {
                let f = Farm::init(SPONSOR, ID, budget, 10, 15, 1)
                    .unwrap()
                    .enroll(a, 2)
                    .unwrap()
                    .enroll(b, 5)
                    .unwrap();
                for t1 in 10..=16 {
                    for t2 in t1..=16 {
                        let (one, x) = f.exit(a, t1).unwrap();
                        let (two, y) = one.exit(b, t2).unwrap();
                        assert!(x >= a && y >= b);
                        assert_eq!(one.backing().unwrap() + x, f.backing().unwrap());
                        assert_eq!(two.backing().unwrap() + x + y, budget + a + b);
                        assert_eq!(two.outstanding, 0);
                    }
                }
            }
        }
    }
}

// Host-only harness. No RPC, signing, system account allocation, rent sysvar or validator.
// The account buffers and slots are fixtures. SPL transfer_checked uses the native SPL processor.
struct Host;
impl PdaLifecycle for Host {
    fn create<'a>(
        _: &AccountInfo<'a>,
        target: &AccountInfo<'a>,
        sys: &AccountInfo<'a>,
        size: usize,
        owner: &Pubkey,
        seeds: &[&[u8]],
    ) -> ProgramResult {
        assert_eq!(sys.key, &system_program::ID);
        assert_eq!(
            *target.key,
            Pubkey::create_program_address(seeds, &PROGRAM).unwrap()
        );
        assert_eq!(target.owner, owner);
        assert_eq!(target.data_len(), size);
        if target.try_borrow_data()?.iter().any(|b| *b != 0) {
            return Err(Error::AccountAlreadyInitialized);
        }
        Ok(())
    }
    fn retire(position: &AccountInfo) -> ProgramResult {
        position.try_borrow_mut_data()?.fill(0);
        Ok(())
    }
}

impl SyscallStubs for Host {
    fn sol_invoke_signed(
        &self,
        ix: &Instruction,
        accounts: &[AccountInfo],
        seeds: &[&[&[u8]]],
    ) -> ProgramResult {
        assert_eq!(ix.program_id, spl_token::ID);
        let mut metas = accounts[..ix.accounts.len()].to_vec();
        for (a, m) in metas.iter_mut().zip(&ix.accounts) {
            assert_eq!(*a.key, m.pubkey);
            assert!(!m.is_writable || a.is_writable);
            if m.is_signer && !a.is_signer {
                assert!(seeds
                    .iter()
                    .any(|s| Pubkey::create_program_address(s, &PROGRAM).unwrap() == *a.key));
                a.is_signer = true;
            }
        }
        // Supply the initialized SPL account that the runtime would create after checking rent.
        match token::TokenInstruction::unpack(&ix.data)? {
            token::TokenInstruction::InitializeAccount3 { owner } => {
                assert_eq!(*metas[1].key, MINT);
                put_token(&metas[0], owner, 0)
            }
            token::TokenInstruction::TransferChecked { .. } => {
                spl_token::processor::Processor::process(&ix.program_id, &metas, &ix.data)
            }
            _ => panic!("unexpected CPI"),
        }
    }
}

fn account(key: Pubkey, owner: Pubkey, len: usize, signer: bool) -> AccountInfo<'static> {
    let executable = key == spl_token::ID || key == system_program::ID;
    AccountInfo::new(
        Box::leak(Box::new(key)),
        signer,
        !executable && key != MINT,
        Box::leak(Box::new(100)),
        Box::leak(vec![0; len].into_boxed_slice()),
        Box::leak(Box::new(owner)),
        executable,
        0,
    )
}
fn put_token(a: &AccountInfo, owner: Pubkey, amount: u64) -> ProgramResult {
    Token::pack(
        Token {
            mint: MINT,
            owner,
            amount,
            state: AccountState::Initialized,
            ..Token::default()
        },
        &mut a.try_borrow_mut_data()?,
    )
}

#[test]
fn local_instruction_lifecycle() {
    let farm =
        Pubkey::find_program_address(&[b"farm", SPONSOR.as_ref(), &ID.to_le_bytes()], &PROGRAM).0;
    let vault = Pubkey::find_program_address(&[b"escrow", farm.as_ref()], &PROGRAM).0;
    let position =
        Pubkey::find_program_address(&[b"position", farm.as_ref(), STAKER.as_ref()], &PROGRAM).0;
    let mint = account(MINT, spl_token::ID, Mint::LEN, false);
    Mint::pack(
        Mint {
            decimals: DECIMALS,
            is_initialized: true,
            supply: 1000,
            ..Mint::default()
        },
        &mut mint.try_borrow_mut_data().unwrap(),
    )
    .unwrap();
    let mut init = vec![
        account(SPONSOR, system_program::ID, 0, true),
        account(Pubkey::new_unique(), spl_token::ID, Token::LEN, false),
        account(farm, PROGRAM, FARM_LEN, false),
        account(vault, spl_token::ID, Token::LEN, false),
        mint,
        account(spl_token::ID, system_program::ID, 0, false),
        account(system_program::ID, system_program::ID, 0, false),
    ];
    put_token(&init[1], SPONSOR, 100).unwrap();

    let saved = set_syscall_stubs(Box::new(Host));
    let init_data = payload(0, &[ID, 100, 10, 20]);
    let mut alias = init.clone();
    alias[3] = alias[1].clone();
    assert_eq!(
        apply::<Host>(&PROGRAM, &alias, &init_data, 1),
        Err(Error::InvalidArgument)
    );

    apply::<Host>(&PROGRAM, &init, &payload(0, &[ID, 100, 10, 20]), 1).unwrap();
    assert_eq!(check_token(&init[1], &SPONSOR, false), Ok(0));
    assert_eq!(check_token(&init[3], &farm, true), Ok(100));
    let mut join = init.clone();
    join[0] = account(STAKER, system_program::ID, 0, true);
    join[1] = account(Pubkey::new_unique(), spl_token::ID, Token::LEN, false);
    join.insert(6, account(position, PROGRAM, POSITION_LEN, false));
    put_token(&join[1], STAKER, 500).unwrap();
    let enroll = payload(1, &[200]);
    join[0].is_signer = false;
    assert_eq!(
        apply::<Host>(&PROGRAM, &join, &enroll, 2),
        Err(Error::MissingRequiredSignature)
    );
    join[0].is_signer = true;
    assert!(apply::<Host>(&PROGRAM, &join, &enroll, 10).is_err());
    apply::<Host>(&PROGRAM, &join, &enroll, 2).unwrap();
    assert_eq!(
        apply::<Host>(&PROGRAM, &join, &enroll, 3),
        Err(Error::AccountAlreadyInitialized)
    );
    assert_eq!(check_token(&join[3], &farm, true), Ok(300));
    init.pop();
    join.pop();
    assert!(apply::<Host>(&PROGRAM, &init, &[3], 12).is_err());

    let mut wrong_owner = join.clone();
    wrong_owner[1] = init[1].clone();
    assert_eq!(
        apply::<Host>(&PROGRAM, &wrong_owner, &[2], 15),
        Err(Error::InvalidAccountData)
    );
    assert_eq!(check_token(&join[3], &farm, true), Ok(300));
    apply::<Host>(&PROGRAM, &join, &[2], 15).unwrap();
    assert_eq!(check_token(&join[1], &STAKER, false), Ok(550));
    assert_eq!(check_token(&join[3], &farm, true), Ok(50));
    assert_eq!(join[0].lamports(), 200);
    assert!(apply::<Host>(&PROGRAM, &join, &[2], 15).is_err());
    assert!(apply::<Host>(&PROGRAM, &init, &[3], 19).is_err());
    // Seven unrelated tokens have arrived before the sponsor recovers its 50.
    put_token(&init[3], farm, 57).unwrap();
    apply::<Host>(&PROGRAM, &init, &[3], 20).unwrap();
    assert!(apply::<Host>(&PROGRAM, &init, &[3], 21).is_err());
    assert_eq!(check_token(&init[1], &SPONSOR, false), Ok(50));
    assert_eq!(check_token(&init[3], &farm, true), Ok(7));
    assert!(
        Farm::read(&init[2].try_borrow_data().unwrap())
            .unwrap()
            .closed
    );
    set_syscall_stubs(saved);
}
