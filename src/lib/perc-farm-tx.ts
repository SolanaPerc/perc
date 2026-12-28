/**
 * Unsigned instructions for the local prototype in programs/perc-farm-solana.
 * The caller supplies the program ID. Amounts are PERC base units and times are
 * absolute slots. The program checks the clock, balances and token ownership.
 */
import { Buffer } from "buffer";
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { PERC_MARGIN_PERC } from "./perp-network";

const MINT = new PublicKey(PERC_MARGIN_PERC);
const TOKEN = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const MAX_U64 = (1n << 64n) - 1n;
const writable = (pubkey: PublicKey, isSigner = false) => ({ pubkey, isSigner, isWritable: true });
const readOnly = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: false });

function u64(value: bigint, field: string, min: 0n | 1n = 0n): Buffer {
  if (typeof value !== "bigint" || value < min || value > MAX_U64) {
    throw new RangeError(`${field} must be a bigint between ${min} and ${MAX_U64}.`);
  }
  const bytes = Buffer.alloc(8);
  new DataView(bytes.buffer, bytes.byteOffset, 8).setBigUint64(0, value, true);
  return bytes;
}

export const percFarmAddress = (program: PublicKey, sponsor: PublicKey, id: bigint) =>
  PublicKey.findProgramAddressSync([Buffer.from("farm"), sponsor.toBuffer(), u64(id, "Farm ID")], program);
export const percFarmEscrow = (program: PublicKey, farm: PublicKey) =>
  PublicKey.findProgramAddressSync([Buffer.from("escrow"), farm.toBuffer()], program);
export const percFarmPosition = (program: PublicKey, farm: PublicKey, owner: PublicKey) =>
  PublicKey.findProgramAddressSync([Buffer.from("position"), farm.toBuffer(), owner.toBuffer()], program);

type Sponsor = { sponsor: PublicKey; sponsorToken: PublicKey; id: bigint };
type Participant = { farm: PublicKey; owner: PublicKey; ownerToken: PublicKey };

function farmKeys(program: PublicKey, farm: PublicKey, actor: PublicKey, token: PublicKey) {
  const [escrow] = percFarmEscrow(program, farm);
  return [writable(actor, true), writable(token), writable(farm), writable(escrow), readOnly(MINT), readOnly(TOKEN)];
}

function participantKeys(program: PublicKey, a: Participant) {
  const [position] = percFarmPosition(program, a.farm, a.owner);
  return [...farmKeys(program, a.farm, a.owner, a.ownerToken), writable(position)];
}

/** Prefund a round and create its escrow. */
export function percFarmInit(program: PublicKey, a: Sponsor & { budget: bigint; start: bigint; end: bigint }) {
  const [farm] = percFarmAddress(program, a.sponsor, a.id);
  const data = Buffer.concat([
    Buffer.from([0]), u64(a.id, "Farm ID"), u64(a.budget, "Budget", 1n),
    u64(a.start, "Start slot", 1n), u64(a.end, "End slot", 1n),
  ]);
  if (a.end <= a.start) throw new RangeError("End slot must be after start slot.");
  const keys = [...farmKeys(program, farm, a.sponsor, a.sponsorToken), readOnly(SystemProgram.programId)];
  return new TransactionInstruction({ programId: program, data, keys });
}

/** Join before the start slot. */
export function percFarmJoin(program: PublicKey, a: Participant & { stake: bigint }) {
  const data = Buffer.concat([Buffer.from([1]), u64(a.stake, "Stake", 1n)]);
  const keys = [...participantKeys(program, a), readOnly(SystemProgram.programId)];
  return new TransactionInstruction({ programId: program, data, keys });
}

/** Close the entire position and receive principal plus earned rewards. */
export function percFarmExit(program: PublicKey, a: Participant) {
  return new TransactionInstruction({ programId: program, data: Buffer.from([2]), keys: participantKeys(program, a) });
}

/** Reclaim leftovers once the round has ended and all positions have exited. */
export function percFarmReclaim(program: PublicKey, a: Sponsor) {
  const [farm] = percFarmAddress(program, a.sponsor, a.id);
  const keys = farmKeys(program, farm, a.sponsor, a.sponsorToken);
  return new TransactionInstruction({ programId: program, data: Buffer.from([3]), keys });
}
