/**
 * Pure layout, readers and instruction builders for PERC's Lean pool-priced governance program, which is closed on mainnet
 * (`EZdZk9MtAW4PtfYQPoBRZYsgvmBSTN6Bkrs2AhQH5j9n`, 39,936 bytes).
 *
 * Every offset and magic constant matches `programs/perc-governance/onchain/PercChain/Layout.lean`
 * and `PoolsLayout.lean`. Browser-safe: no Node imports, no signing, no network calls.
 */
import { PublicKey, TransactionInstruction } from "@solana/web3.js";
import { PERC_PROGRAM } from "./perp-launch";
import { PERC_FIRST_MARKET } from "./perc-first-market";
import { PERC_MAINNET_USDC } from "./perc-mainnet";

export const PERC_GOV_PROGRAM = "EZdZk9MtAW4PtfYQPoBRZYsgvmBSTN6Bkrs2AhQH5j9n";
/** The program is closed, so nothing here is offered to anyone; the file stays with the published source and its tests. */
export const PERC_GOV_LIVE = false;

/** The realm PERC opened on mainnet on 29 Dec 2026. The program behind it is closed. */
export const PERC_GOV_REALM = {
  realm: "9FzNMBnpfJ5whdxnj4LxNqRJRtvzKMrZKk5u39DwATtJ",
  depth: "Evs5Zp5pAyuaPu3ej8n4vCwpeDuCvCwtrrBiNwmCnQx1",
  openTx: "3h2F1jXQ12fAnYPie3PokSscCVfbtSd7upbcuw9LRPBDbccFo8e6rmLaAjJE74WBWyxGVXS44XYduy3hnSVPg7GE",
  moneyMint: PERC_MAINNET_USDC,
  refProgram: PERC_PROGRAM,
  refMarket: PERC_FIRST_MARKET.market,
} as const;

export const PERC_GOV_SIZES = { realm: 80, depth: 144, proposal: 144, decision: 152, book: 416, stake: 104 } as const;
export const PERC_GOV_MAGICS = {
  realm: 0x4c524750, // "PGRL"
  depth: 0x50444750, // "PGDP"
  proposal: 0x50525647, // "GVRP"
  decision: 0x43444750, // "PGDC"
  book: 0x4b424750, // "PGBK"
  stake: 0x54534750, // "PGST"
} as const;

export const PERC_GOV_REFUSALS: Record<number, string> = {
  800: "Two accounts in this instruction are the same address.",
  801: "That account does not carry the expected governance record header.",
  802: "This proposal does not belong to that realm.",
  803: "This proposal is no longer open.",
  804: "The voting window has not ended yet.",
  805: "Unknown governance instruction.",
  806: "The decision account does not match this proposal.",
  807: "Invalid governance parameters.",
  808: "Governance rule values are out of range.",
  809: "Wrong market account.",
  820: "Invalid SPL token vault or mint account.",
  821: "Trade output fell below your minimum.",
  822: "Pool is empty.",
  823: "Only the pool's liquidity owner can claim that.",
  824: "Pool depth is below the realm's minimum USDC requirement.",
  825: "Trading is closed because the proposal's voting window ended.",
  826: "The realm's reference market is missing or stale.",
};

export interface PercGovRealm {
  address: string;
  marginBps: bigint;
  minSlots: bigint;
  step: bigint;
  periodSlots: bigint;
  nextProposalId: bigint;
  depthAddress: string;
}

export interface PercGovDepth {
  address: string;
  moneyMint: string;
  minMoney: bigint;
  deepMoney: bigint;
  thinBps: bigint;
  refProgram: string;
  refMarket: string;
  feeBps: bigint;
  minBurn: bigint;
}

export interface PercGovProposal {
  address: string;
  passed: 0 | 1 | 3;
  actionKind: number;
  targetKind: number;
  realm: string;
  proposalId: bigint;
  targetKey: string;
  receiptProgram: string;
  newValue: bigint;
  votingEndSlot: bigint;
}

export interface PercGovBook {
  address: string;
  outcome: number;
  bump: number;
  coinDec: number;
  moneyDec: number;
  proposal: string;
  coinMint: string;
  moneyMint: string;
  coinVault: string;
  moneyVault: string;
  lp: string;
  authority: string;
  coinTotal: bigint;
  moneyTotal: bigint;
  passCoin: bigint;
  passMoney: bigint;
  failCoin: bigint;
  failMoney: bigint;
  passMark: bigint;
  failMark: bigint;
  seen: bigint;
  opened: bigint;
  endSlot: bigint;
  marginBps: bigint;
  passBurned: bigint;
  failBurned: bigint;
  feeBps: bigint;
  minBurn: bigint;
}

const u32 = (b: Uint8Array, o: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(o, true);
const u64 = (b: Uint8Array, o: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).getBigUint64(o, true);
const key = (b: Uint8Array, o: number) => new PublicKey(b.subarray(o, o + 32)).toBase58();
const putU64 = (b: Uint8Array, o: number, v: bigint) => new DataView(b.buffer, b.byteOffset, b.byteLength).setBigUint64(o, v, true);

export function percReadGovRealm(address: string, data: Uint8Array): PercGovRealm | null {
  if (data.length !== PERC_GOV_SIZES.realm || u32(data, 0) !== PERC_GOV_MAGICS.realm) return null;
  return {
    address,
    marginBps: u64(data, 8),
    minSlots: u64(data, 16),
    step: u64(data, 24),
    periodSlots: u64(data, 32),
    nextProposalId: u64(data, 40),
    depthAddress: key(data, 48),
  };
}

export function percReadGovDepth(address: string, data: Uint8Array): PercGovDepth | null {
  if (data.length !== PERC_GOV_SIZES.depth || u32(data, 0) !== PERC_GOV_MAGICS.depth) return null;
  return {
    address,
    moneyMint: key(data, 8),
    minMoney: u64(data, 40),
    deepMoney: u64(data, 48),
    thinBps: u64(data, 56),
    refProgram: key(data, 64),
    refMarket: key(data, 96),
    feeBps: u64(data, 128),
    minBurn: u64(data, 136),
  };
}

export function percReadGovProposal(address: string, data: Uint8Array): PercGovProposal | null {
  if (data.length !== PERC_GOV_SIZES.proposal || u32(data, 0) !== PERC_GOV_MAGICS.proposal) return null;
  const passed = data[4];
  if (passed !== 0 && passed !== 1 && passed !== 3) return null;
  return {
    address,
    passed,
    actionKind: data[5] ?? 0,
    targetKind: data[6] ?? 0,
    realm: key(data, 8),
    proposalId: u64(data, 40),
    targetKey: key(data, 48),
    receiptProgram: key(data, 80),
    newValue: u64(data, 112),
    votingEndSlot: u64(data, 120),
  };
}

export function percReadGovBook(address: string, data: Uint8Array): PercGovBook | null {
  if (data.length !== PERC_GOV_SIZES.book || u32(data, 0) !== PERC_GOV_MAGICS.book) return null;
  return {
    address,
    outcome: data[4] ?? 0,
    bump: data[5] ?? 0,
    coinDec: data[6] ?? 0,
    moneyDec: data[7] ?? 0,
    proposal: key(data, 8),
    coinMint: key(data, 40),
    moneyMint: key(data, 72),
    coinVault: key(data, 104),
    moneyVault: key(data, 136),
    lp: key(data, 168),
    authority: key(data, 200),
    coinTotal: u64(data, 232),
    moneyTotal: u64(data, 240),
    passCoin: u64(data, 248),
    passMoney: u64(data, 256),
    failCoin: u64(data, 264),
    failMoney: u64(data, 272),
    passMark: u64(data, 280),
    failMark: u64(data, 288),
    seen: u64(data, 296),
    opened: u64(data, 304),
    endSlot: u64(data, 312),
    marginBps: u64(data, 320),
    passBurned: u64(data, 384),
    failBurned: u64(data, 392),
    feeBps: u64(data, 400),
    minBurn: u64(data, 408),
  };
}

/** Op 30: write a realm's depth record once. */
export function percGovDepthIx(args: {
  program?: PublicKey;
  depth: PublicKey;
  moneyMint: PublicKey;
  refProgram: PublicKey;
  refMarket: PublicKey;
  minMoney: bigint;
  deepMoney: bigint;
  thinBps: bigint;
  withReference: boolean;
  feeBps: bigint;
  minBurn: bigint;
}): TransactionInstruction {
  const data = new Uint8Array(42);
  data[0] = 30;
  putU64(data, 1, args.minMoney);
  putU64(data, 9, args.deepMoney);
  putU64(data, 17, args.thinBps);
  data[25] = args.withReference ? 1 : 0;
  putU64(data, 26, args.feeBps);
  putU64(data, 34, args.minBurn);
  return new TransactionInstruction({
    programId: args.program ?? new PublicKey(PERC_GOV_PROGRAM),
    keys: [
      { pubkey: args.depth, isSigner: true, isWritable: true },
      { pubkey: args.moneyMint, isSigner: false, isWritable: false },
      { pubkey: args.refProgram, isSigner: false, isWritable: false },
      { pubkey: args.refMarket, isSigner: false, isWritable: false },
    ],
    data: Buffer.from(data),
  });
}

/** Op 0: open a realm linked to its depth record. */
export function percGovRealmIx(args: {
  program?: PublicKey;
  realm: PublicKey;
  depth: PublicKey;
  marginBps: bigint;
  minSlots: bigint;
  step: bigint;
  periodSlots: bigint;
}): TransactionInstruction {
  const data = new Uint8Array(33);
  data[0] = 0;
  putU64(data, 1, args.marginBps);
  putU64(data, 9, args.minSlots);
  putU64(data, 17, args.step);
  putU64(data, 25, args.periodSlots);
  return new TransactionInstruction({
    programId: args.program ?? new PublicKey(PERC_GOV_PROGRAM),
    keys: [
      { pubkey: args.realm, isSigner: true, isWritable: true },
      { pubkey: args.depth, isSigner: false, isWritable: false },
    ],
    data: Buffer.from(data),
  });
}

/** Op 25: record a new slot observation of a proposal's two pools (permissionless). */
export function percGovObserveIx(args: {
  program?: PublicKey;
  realm: PublicKey;
  proposal: PublicKey;
  decision: PublicKey;
  book: PublicKey;
  reference: PublicKey;
}): TransactionInstruction {
  return new TransactionInstruction({
    programId: args.program ?? new PublicKey(PERC_GOV_PROGRAM),
    keys: [
      { pubkey: args.realm, isSigner: false, isWritable: false },
      { pubkey: args.proposal, isSigner: false, isWritable: false },
      { pubkey: args.decision, isSigner: false, isWritable: true },
      { pubkey: args.book, isSigner: false, isWritable: true },
      { pubkey: new PublicKey("SysvarC1ock11111111111111111111111111111111"), isSigner: false, isWritable: false },
      { pubkey: args.reference, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([25]),
  });
}

/** Op 29: decide an ended proposal (permissionless, proved handler). */
export function percGovDecideIx(args: {
  program?: PublicKey;
  realm: PublicKey;
  proposal: PublicKey;
  decision: PublicKey;
  book: PublicKey;
}): TransactionInstruction {
  return new TransactionInstruction({
    programId: args.program ?? new PublicKey(PERC_GOV_PROGRAM),
    keys: [
      { pubkey: args.realm, isSigner: false, isWritable: false },
      { pubkey: args.proposal, isSigner: false, isWritable: true },
      { pubkey: args.decision, isSigner: false, isWritable: false },
      { pubkey: args.book, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([29]),
  });
}

/** Op 26: copy a decided proposal's outcome onto its book (permissionless). */
export function percGovSettleIx(args: { program?: PublicKey; book: PublicKey; proposal: PublicKey }): TransactionInstruction {
  return new TransactionInstruction({
    programId: args.program ?? new PublicKey(PERC_GOV_PROGRAM),
    keys: [
      { pubkey: args.book, isSigner: false, isWritable: true },
      { pubkey: args.proposal, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([26]),
  });
}

export function percGovStatusLabel(passed: 0 | 1 | 3): string {
  return passed === 1 ? "Passed" : passed === 3 ? "Failed" : "Open";
}

export function percGovRefusal(code: number): string {
  return PERC_GOV_REFUSALS[code] ?? `Governance program refused (${code}).`;
}

export function percGovDepthProblem(args: { minMoney: bigint; deepMoney: bigint; thinBps: bigint; feeBps: bigint; minBurn: bigint }): string | null {
  if (args.minMoney <= 0n) return "Minimum pool depth must be greater than zero.";
  if (args.minMoney > args.deepMoney) return "Minimum pool depth cannot exceed the deep-pool threshold.";
  if (args.thinBps > 10_000n) return "Thin-pool extra margin cannot exceed 100%.";
  if (args.feeBps > 1_000n) return "Buy fee cannot exceed 10% (1,000 bps).";
  if (args.minBurn > 0n && args.feeBps === 0n) return "Minimum burned fees require a non-zero buy fee.";
  return null;
}

export function percGovRealmProblem(args: { marginBps: bigint; minSlots: bigint; step: bigint; periodSlots: bigint }): string | null {
  const cap = 16_777_216n;
  if (args.marginBps > 10_000n) return "Base margin cannot exceed 100%.";
  if (args.step > cap) return "Step per observation exceeds the program limit.";
  if (args.periodSlots <= 0n || args.periodSlots > cap) return "Voting window must be between 1 and 16,777,216 slots.";
  if (args.minSlots > args.periodSlots) return "Minimum slots cannot exceed the voting window.";
  return null;
}