/**
 * The two instructions PERC's burn wallet signs besides a swap: claiming a burn market's trade fees from the engine
 * and burning PERC. Pure builders, checked byte for byte against the engine's own client and the token library in
 * `src/test/perp-fees.test.ts`. Load only by dynamic import.
 */
import { Buffer } from "buffer";
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { PERC_PROGRAM } from "./perp-launch";
import { percHolder, percVault } from "./perp-launch-tx";

const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"), ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const meta = (pubkey: PublicKey, isWritable: boolean, isSigner = false) => ({ pubkey, isWritable, isSigner });

/**
 * Engine op 21: pays `units` of a market's unclaimed trade fees (all of them at 0) to `recipient`'s own token account
 * of the margin coin. Only the key the market was created with may sign it.
 */
export function percClaimFees(a: { dex: PublicKey; market: PublicKey; recipient: PublicKey; coin: PublicKey; units: bigint }): TransactionInstruction {
  if (a.units < 0n) throw new Error("The claimed amount cannot be negative.");
  const d = Buffer.alloc(9); d.writeUInt8(21, 0); d.writeBigUInt64LE(a.units, 1);
  return new TransactionInstruction({ programId: new PublicKey(PERC_PROGRAM), data: d, keys: [meta(a.dex, true), meta(a.market, true), meta(a.recipient, false, true), meta(a.coin, false), meta(percVault(a.dex)[0], true), meta(percHolder(a.coin, a.recipient), true), meta(TOKEN_PROGRAM_ID, false)] });
}
/** Token program Burn: destroys `units` of `coin` held by `owner`, lowering the coin's supply. */
export function percBurnCoins(a: { coin: PublicKey; owner: PublicKey; units: bigint }): TransactionInstruction {
  if (a.units <= 0n) throw new Error("The burned amount must be above zero.");
  const d = Buffer.alloc(9); d.writeUInt8(8, 0); d.writeBigUInt64LE(a.units, 1);
  return new TransactionInstruction({ programId: TOKEN_PROGRAM_ID, data: d, keys: [meta(percHolder(a.coin, a.owner), true), meta(a.coin, true), meta(a.owner, false, true)] });
}
/** Opens `owner`'s token account for `coin`, paid by `owner`; does nothing when it exists. */
export const percOpenOwnHolder = (owner: PublicKey, coin: PublicKey) => new TransactionInstruction({ programId: ATA_PROGRAM, data: Buffer.from([1]), keys: [meta(owner, true, true), meta(percHolder(coin, owner), true), meta(owner, false), meta(coin, false), meta(SystemProgram.programId, false), meta(TOKEN_PROGRAM_ID, false)] });
