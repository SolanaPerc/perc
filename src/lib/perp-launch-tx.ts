/**
 * PERC launch transaction: one test coin, one exchange and one market on the Percolator engine, in one transaction
 * paid and approved by the launcher's wallet. Pure builders; checked byte for byte against the engine's own client
 * (`programs/pumpfolio-perps/client/lean`) in `src/test/perp-launch.test.ts`. Load only by dynamic import.
 */
import { Buffer } from "buffer";
import { PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import { PERC_DECIMALS, PERC_DEX_SIZE, PERC_MARKET_SIZE, PERC_MEMO_PROGRAM, PERC_MINT_SIZE, PERC_PROGRAM, PERC_TEST_SUPPLY, percMemo, percParams, percParamsProblem, percStalePriceProblem, type PercBrief, type PercParams } from "./perp-launch";

// The token instructions are written out here because the token library needs a global Buffer, which browsers lack.
const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"), ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
export const percHolder = (mint: PublicKey, owner: PublicKey) => PublicKey.findProgramAddressSync([owner.toBuffer(), TOKEN_PROGRAM_ID.toBuffer(), mint.toBuffer()], ATA_PROGRAM)[0];
/** Token program InitializeMint2: `authority` may mint, nobody may freeze. */
export function percInitMint(mint: PublicKey, authority: PublicKey): TransactionInstruction {
  const d = Buffer.alloc(35); d.writeUInt8(20, 0); d.writeUInt8(PERC_DECIMALS, 1); authority.toBuffer().copy(d, 2);
  return new TransactionInstruction({ programId: TOKEN_PROGRAM_ID, data: d, keys: [meta(mint, true)] });
}
/** Creates the owner's token account for `mint` unless it exists. */
export const percOpenHolder = (payer: PublicKey, mint: PublicKey) => new TransactionInstruction({ programId: ATA_PROGRAM, data: Buffer.from([1]), keys: [meta(payer, true, true), meta(percHolder(mint, payer), true), meta(payer, false), meta(mint, false), meta(SystemProgram.programId, false), meta(TOKEN_PROGRAM_ID, false)] });
export function percMintTo(mint: PublicKey, authority: PublicKey, units: bigint): TransactionInstruction {
  const d = Buffer.alloc(9); d.writeUInt8(7, 0); d.writeBigUInt64LE(units, 1);
  return new TransactionInstruction({ programId: TOKEN_PROGRAM_ID, data: d, keys: [meta(mint, true), meta(percHolder(mint, authority), true), meta(authority, false, true)] });
}
const TOKEN_ACCOUNT_RENT = 2_039_280n;
const meta = (pubkey: PublicKey, isWritable: boolean, isSigner = false) => ({ pubkey, isWritable, isSigner });
const PROGRAM = new PublicKey(PERC_PROGRAM);

export const percVault = (dex: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("dvlt"), dex.toBuffer()], PROGRAM);

/** Engine op 0: a new exchange whose margin coin is `mint`. The payer funds the vault's rent. `allowFreeze` accepts a coin whose issuer can freeze accounts (USDC). */
export function percInitDex(a: { dex: PublicKey; payer: PublicKey; mint: PublicKey; allowFreeze?: boolean }): TransactionInstruction {
  const [vault, bump] = percVault(a.dex), d = Buffer.alloc(12);
  d.writeUInt8(0, 0); d.writeUInt8(bump, 1); d.writeUInt8(PERC_DECIMALS, 2); d.writeUInt8(a.allowFreeze ? 1 : 0, 3); d.writeBigUInt64LE(TOKEN_ACCOUNT_RENT, 4);
  return new TransactionInstruction({ programId: PROGRAM, data: d, keys: [meta(a.dex, true), meta(a.payer, true, true), meta(a.mint, false), meta(vault, true), meta(TOKEN_PROGRAM_ID, false), meta(SystemProgram.programId, false)] });
}

/** Engine op 2: a new market. `feesTo` (the launcher when left out) is the only key that may collect its trade fees, for good; `priceBy` (the launcher when left out) is the only key that may post its price. */
export function percCreateMarket(a: { dex: PublicKey; market: PublicKey; mint: PublicKey; launcher: PublicKey; feesTo?: PublicKey; priceBy?: PublicKey; params: PercParams }): TransactionInstruction {
  // The engine's own checks, then PERC's own: a market starting inside the stale-price band would pay no gains and
  // liquidate no losses, and the deployed programs cannot be patched. Every launch path builds through here.
  const problem = percParamsProblem(a.params) ?? percStalePriceProblem(a.params);
  if (problem) throw new Error(problem);
  const m = a.params, d = Buffer.alloc(113);
  d.writeUInt8(2, 0);
  [m.initPrice, m.imBps, m.mmBps, m.liqFeeBps, m.tradeFeeBps, m.maxMoveBps, m.maxOi, 0n, m.maxStaleness, m.minMm].forEach((v, i) => d.writeBigUInt64LE(v, 1 + 8 * i));
  (a.feesTo ?? a.launcher).toBuffer().copy(d, 81);
  return new TransactionInstruction({ programId: PROGRAM, data: d, keys: [meta(a.dex, true), meta(a.market, true), meta(a.mint, false), meta(a.priceBy ?? a.launcher, false)] });
}

export type PercRents = { mint: number; dex: number; market: number };
export type PercLaunchKeys = { payer: PublicKey; mint: PublicKey; dex: PublicKey; market: PublicKey };

/** Every instruction of a launch, in order. The mint, exchange and market keys sign next to the launcher's wallet. */
export function percLaunchInstructions(brief: PercBrief, k: PercLaunchKeys, rents: PercRents): TransactionInstruction[] {
  const account = (key: PublicKey, space: number, lamports: number, owner: PublicKey) => SystemProgram.createAccount({ fromPubkey: k.payer, newAccountPubkey: key, space, lamports, programId: owner });
  return [
    account(k.mint, PERC_MINT_SIZE, rents.mint, TOKEN_PROGRAM_ID),
    percInitMint(k.mint, k.payer),
    percOpenHolder(k.payer, k.mint),
    percMintTo(k.mint, k.payer, BigInt(PERC_TEST_SUPPLY) * 10n ** BigInt(PERC_DECIMALS)),
    account(k.dex, PERC_DEX_SIZE, rents.dex, PROGRAM),
    percInitDex({ dex: k.dex, payer: k.payer, mint: k.mint }),
    account(k.market, PERC_MARKET_SIZE, rents.market, PROGRAM),
    percCreateMarket({ dex: k.dex, market: k.market, mint: k.mint, launcher: k.payer, params: percParams(brief) }),
    new TransactionInstruction({ programId: new PublicKey(PERC_MEMO_PROGRAM), keys: [], data: Buffer.from(percMemo(brief), "utf8") }),
  ];
}

export function percLaunchTransaction(brief: PercBrief, k: PercLaunchKeys, rents: PercRents, blockhash: string): Transaction {
  const tx = new Transaction().add(...percLaunchInstructions(brief, k, rents));
  tx.feePayer = k.payer; tx.recentBlockhash = blockhash;
  return tx;
}
