"""Replay the compiled PERC Farm locally with solders==0.29.0.

Run python scripts/replay-perc-farm.py path/to/perc_farm_solana.so.
All keys and token balances are disposable. No wallet files or RPC are used.
"""

import sys
from pathlib import Path
from struct import pack

from solders.account import Account
from solders.instruction import AccountMeta, Instruction
from solders.keypair import Keypair
from solders.litesvm import LiteSVM
from solders.pubkey import Pubkey
from solders.system_program import ID as SYSTEM
from solders.token import ID as TOKEN
from solders.token.state import Mint, TokenAccount, TokenAccountState
from solders.transaction import Transaction
from solders.transaction_metadata import FailedTransactionMetadata
from solders.transaction_status import InstructionErrorFieldless, TransactionErrorInstructionError

MINT = Pubkey.from_string("2egvfkeDNvEShcRkRCyWitcm7eR5pRxJaarHyyXRperc")
UNIT = 1_000_000


def replay(binary: Path) -> None:
    vm = LiteSVM()
    program = Pubkey.new_unique()
    vm.add_program_from_file(program, binary)
    sponsor, early, mature = Keypair(), Keypair(), Keypair()
    wallets = {}

    def seed(address, state):
        data = bytes(state)
        rent = vm.minimum_balance_for_rent_exemption(len(data))
        vm.set_account(address, Account(rent, data, TOKEN))

    # Only the test bank has these balances. The program creates its own PDAs.
    seed(MINT, Mint(None, 140 * UNIT, 6, True))
    for actor, amount in [(sponsor, 100), (early, 10), (mature, 30)]:
        owner = actor.pubkey()
        result = vm.airdrop(owner, 1_000_000_000)
        assert not isinstance(result, FailedTransactionMetadata), result
        wallets[owner] = Pubkey.new_unique()
        seed(wallets[owner], TokenAccount(
            MINT, owner, amount * UNIT, None, TokenAccountState.Initialized, None, 0,
        ))

    def pda(*seeds):
        return Pubkey.find_program_address(list(seeds), program)[0]

    round_id = 7
    start = vm.get_clock().slot + 100
    end = start + 100
    farm = pda(b"farm", bytes(sponsor.pubkey()), pack("<Q", round_id))
    escrow = pda(b"escrow", bytes(farm))

    def position(actor):
        return pda(b"position", bytes(farm), bytes(actor.pubkey()))

    def run(actor, data, *, refused=False):
        owner = actor.pubkey()
        keys = [
            AccountMeta(owner, True, True), AccountMeta(wallets[owner], False, True),
            AccountMeta(farm, False, True), AccountMeta(escrow, False, True),
            AccountMeta(MINT, False, False), AccountMeta(TOKEN, False, False),
        ]
        if data[0] in (1, 2):
            keys.append(AccountMeta(position(actor), False, True))
        if data[0] in (0, 1):
            keys.append(AccountMeta(SYSTEM, False, False))
        # Retrying a refused reclaim must execute again, with a fresh signature.
        vm.expire_blockhash()
        instruction = Instruction(program, data, keys)
        tx = Transaction.new_signed_with_payer([instruction], owner, [actor], vm.latest_blockhash())
        result = vm.send_transaction(tx)
        if refused:
            assert isinstance(result, FailedTransactionMetadata), "Unexpected successful reclaim"
            assert result.err() == TransactionErrorInstructionError(
                0, InstructionErrorFieldless.InvalidArgument
            ), result
        elif isinstance(result, FailedTransactionMetadata):
            raise RuntimeError(f"Instruction {data[0]} failed: {result.err()}\n{result.meta().pretty_logs()}")
        return result

    def exit_position(actor, stake):
        account = vm.get_account(position(actor))
        assert account.owner == program
        assert account.data == b"PERCPOS1" + bytes(farm) + bytes(actor.pubkey()) + pack("<Q", stake)
        balance = vm.get_balance(actor.pubkey())
        result = run(actor, b"\x02")
        assert vm.get_account(position(actor)) is None
        assert vm.get_balance(actor.pubkey()) == balance + account.lamports - result.fee()

    def check(sponsor_amount, early_amount, mature_amount, outstanding, reserve, closed=False):
        state = vm.get_account(farm)
        assert state.owner == program
        denominator = 40 * UNIT if vm.get_clock().slot >= start else outstanding
        assert state.data == b"PERCFARM" + bytes(sponsor.pubkey()) + pack(
            "<7QB", round_id, 100 * UNIT, start, end, denominator, outstanding, reserve, closed,
        )
        balances = []
        for owner, address in [*wallets.items(), (farm, escrow)]:
            account = vm.get_account(address)
            token = TokenAccount.from_bytes(account.data)
            assert account.owner == TOKEN and token.mint == MINT and token.owner == owner
            balances.append(token.amount)
        assert balances == [sponsor_amount, early_amount, mature_amount, outstanding + reserve], balances
        assert sum(balances) == 140 * UNIT

    run(sponsor, pack("<B4Q", 0, round_id, 100 * UNIT, start, end))
    check(0, 10 * UNIT, 30 * UNIT, 0, 100 * UNIT)
    run(early, pack("<BQ", 1, 10 * UNIT))
    check(0, 0, 30 * UNIT, 10 * UNIT, 100 * UNIT)
    run(mature, pack("<BQ", 1, 30 * UNIT))
    check(0, 0, 0, 40 * UNIT, 100 * UNIT)

    # A quarter of the stake, held for half the round, earns 12.5 PERC.
    vm.warp_to_slot(start + 50)
    exit_position(early, 10 * UNIT)
    check(0, 22_500_000, 0, 30 * UNIT, 87_500_000)
    vm.warp_to_slot(end)
    run(sponsor, b"\x03", refused=True)  # Remaining principal blocks recovery.
    check(0, 22_500_000, 0, 30 * UNIT, 87_500_000)
    exit_position(mature, 30 * UNIT)
    check(0, 22_500_000, 105 * UNIT, 0, 12_500_000)
    run(early, b"\x03", refused=True)  # Only the sponsor may reclaim leftovers.
    run(sponsor, b"\x03")
    run(sponsor, b"\x03", refused=True)  # A closed round cannot pay twice.
    check(12_500_000, 22_500_000, 105 * UNIT, 0, 0, closed=True)
    print("LiteSVM passed. Simulated PERC payouts: early 22.5, mature 105, sponsor 12.5, escrow 0.")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O so all replay checks are enabled.")
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python scripts/replay-perc-farm.py path/to/perc_farm_solana.so")
    replay(Path(sys.argv[1]))
