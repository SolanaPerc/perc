/**
 * Transactions for the engine author's own trading vault (`Percolator.PercolatorVault` in percolator-lean, compiled
 * from the same revision as the engine PERC runs). Pure builders, laid out as that program's handlers read them.
 * The vault owns a market's pool account through an address only the program can sign for; nobody holds a key that
 * can withdraw. Load only by dynamic import.
 */
import { Buffer } from "buffer";
import { PublicKey, TransactionInstruction } from "@solana/web3.js";
import { PERC_PROGRAM } from "./perp-launch";
import { percVault as percDexVault } from "./perp-launch-tx";
import { PERC_MATCHER } from "./perp-trade";

/**
 * The vault program on Solana mainnet: deployed 28 Dec 2026 with no upgrade key, read back and matching the compiled
 * bytes. It is the upstream revision of 18 Dec 2026, which its author later patched and withdrew; no vault has been
 * opened with it and the site builds no transaction for it. The vault that is open runs on `PERC_VAULT_PATCHED` below.
 */
export const PERC_VAULT_PROGRAM = "37e2nhoxrzRPFysHd7F3kTva1k1BHu9u1GUQeUHDSmTp", PERC_VAULT_PROGRAM_SHA256 = "abffc0196a2bdc86a626a7eb5907c8e02cafad9fe3747482a328303d870ec4e2", PERC_VAULT_PROGRAM_BYTES = 69_120;
export const PERC_VAULT_DEPLOY_TX = "26YNzETMveEyFEzpqHe8W1axr4fX9cA3ssmHeJ9MyK1kvPadBgX1pzNKLZsPm5fUVhcFPeMGGphPexYbiefBgReF";
export const PERC_VAULT_SIZE = 304, PERC_VAULT_RECEIPT_SIZE = 152;
/**
 * The vault's author patched it on 22 Dec 2026 (upstream 5dc01fcb: three fixes around pausing the pool while withdrawals wait). The patched
 * program keeps a 320-byte vault and refuses the 304-byte one. On mainnet since 28 Dec 2026 at a new address (the unpatched program above cannot
 * be changed), read back byte for byte, replaceable by PERC's deploy wallet. The site's vault work uses this program, never the older one. Rehearsed on a private chain
 * (`docs/perc-vault-test.md`); one vault is open with it (`PERC_VAULT_FIRST`).
 */
export const PERC_VAULT_PATCHED = { revision: "5dc01fcbe5c19e0016ae529cfa8b33c9ddaf4706", size: 320, program: "56znbX2QbED7GoPYDRjw7Y8RGPnBGoVTEzYtCKjZ51h7", sha256: "18aaa6b5efe8f7898950f5e7e006977842bf1ed4549540017b70e8952fe4af86", bytes: 74_192, deployTransaction: "5jxQjfwcpXsk1Eo1Lscg22zUSktkedWgZhFKv3QS3A2Bwvdm3baXgerAoLKMCctbXb7XfWHypGVfJJtvpFrZAHHT" } as const;
/**
 * The first vault, opened by PERC's deploy wallet on 29 Dec 2026 at the owner's word (`scripts/perc-mainnet/open-vault.ts`,
 * receipts beside it): a SOL market at 10x whose pool belongs to the vault's own address. Deposits are capped at ten USDC
 * by the vault's fixed terms, withdrawals are paid at once, and `/shared-vault` takes wallet-signed USDC deposits and
 * withdrawals (`PERC_VAULT_LIVE = true`). Pages read its state from Solana, never from here.
 */
export const PERC_VAULT_FIRST = { program: PERC_VAULT_PATCHED.program, vault: "9euC1pbQ4iHmyv3KYqfvDQ2Loj93HAsToPbxZgSQKcrK", address: "6b7RctfVeRmcsjetmAKfTYH1eaBSVmLniQk6nLfDmhVL", market: "4hEopW7M3V1czUtAHQHL5rQL5o89ntCbNtZdMUKbBJ1Y", cfg: "5aMaLiWW3neEb1jgTE5pReyDWnCQtdzqEB9o14jjJUbF", pool: "5StdD8CopQAemjzf86EQoe6ptFHSNi1xWJLy35FPYV2x" } as const;
/** Shares locked for good out of the first deposit, and the smallest first deposit the program accepts. */
export const PERC_VAULT_DEAD_SHARES = 1_000n, PERC_VAULT_MIN_FIRST_DEPOSIT = 1_000_000n;
/** The longest lockup (about a day) and withdrawal wait (about a week) the program accepts, in slots. */
export const PERC_VAULT_MAX_LOCKUP = 216_000n, PERC_VAULT_MAX_DELAY = 1_512_000n;
/** The vault program's refusals, by its own numbers. */
export const PERC_VAULT_REFUSALS: Record<number, string> = {
  501: "The deposit is still inside the vault's lockup.", 502: "The vault's deposit limit is reached.", 503: "That is not the engine this vault belongs to.",
  504: "That is not this vault's pool account.", 505: "The vault's fee account is not acceptable.", 506: "The receipt belongs to another vault.",
  507: "The pool rules are not the kind a vault accepts.", 508: "The market is not on the vault's list.", 509: "The market price has not reached the feed price yet, and the vault takes no deposit or withdrawal until the two are equal.",
  510: "Too much of the vault backs open positions to pay this out now.", 511: "Fewer shares than the minimum asked for.", 512: "Ask for the withdrawal first.",
  513: "That is more than the withdrawal asked for.", 514: "The withdrawal's waiting period is not over.", 515: "A withdrawal is already waiting.",
  516: "The liquidation fee does not cover the takeover.", 517: "The vault has too little free capital.",
  // Engine refusals the vault passes on: both were shown as a generic message before.
  119: "The pool holds a gain that is not settled yet, and the program takes no deposit until the trader on the other side is refreshed. Nothing was sent. Withdrawals are not affected.",
  122: "A position is open against the pool and was not refreshed in this transaction. Nothing was sent. Refresh the page and try again.",
  // Met on a private copy of the vault's real state.
  108: "The pool cannot pay that much right now: part of the vault's money is locked behind an open position. Nothing was sent and your shares are unchanged. A smaller withdrawal, within the free amount shown, can still be paid.",
  126: "The market's price was already updated in this slot, and the engine takes one update per slot. Nothing was sent. Wait a moment and try again.",
};

const ENGINE = new PublicKey(PERC_PROGRAM), MATCHER = new PublicKey(PERC_MATCHER), TOKEN = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const w = (pubkey: PublicKey, isSigner = false) => ({ pubkey, isWritable: true, isSigner }), r = (pubkey: PublicKey, isSigner = false) => ({ pubkey, isWritable: false, isSigner });
const op = (n: number, units?: bigint) => { const d = Buffer.alloc(units === undefined ? 1 : 9); d.writeUInt8(n, 0); if (units !== undefined) d.writeBigUInt64LE(units, 1); return d; };

/** The address that owns the vault's pool account. Only the vault program can sign for it. */
export const percVaultAuthority = (program: PublicKey, vault: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("pvlt"), vault.toBuffer()], program);

export type PercVaultTerms = { lockupSlots: bigint; depositCap: bigint; minDeposit: bigint; withdrawDelaySlots: bigint; markets: bigint[] };
/** Why a vault's terms would be refused by the program, or null. */
export function percVaultTermsProblem(t: PercVaultTerms): string | null {
  if (t.markets.length < 1 || t.markets.length > 8) return "A vault lists one to eight markets.";
  if (t.lockupSlots < 0n || t.lockupSlots > PERC_VAULT_MAX_LOCKUP) return "The lockup is at most about a day.";
  if (t.withdrawDelaySlots < 0n || t.withdrawDelaySlots > PERC_VAULT_MAX_DELAY) return "The withdrawal wait is at most about a week.";
  if (t.minDeposit < PERC_VAULT_MIN_FIRST_DEPOSIT) return "The smallest deposit must be at least one coin.";
  if (t.depositCap !== 0n && t.minDeposit > t.depositCap) return "The deposit limit is below the smallest deposit.";
  return null;
}

/** Vault op 0: fixes the vault's terms for good and makes `pool` a trading account owned by the vault's authority. `vault` signs once, here and for op 1. */
export function percVaultInit(program: PublicKey, a: { vault: PublicKey; payer: PublicKey; dex: PublicKey; pool: PublicKey; feeAccount: PublicKey; terms: PercVaultTerms }): TransactionInstruction {
  const problem = percVaultTermsProblem(a.terms); if (problem) throw new Error(problem);
  const [authority, bump] = percVaultAuthority(program, a.vault), n = a.terms.markets.length, d = Buffer.alloc(28 + n * 8 + 8);
  d.writeUInt8(0, 0); d.writeUInt8(bump, 1); d.writeUInt8(n, 2);
  d.writeBigUInt64LE(a.terms.lockupSlots, 4); d.writeBigUInt64LE(a.terms.depositCap, 12); d.writeBigUInt64LE(a.terms.minDeposit, 20);
  a.terms.markets.forEach((m, i) => d.writeBigUInt64LE(m, 28 + i * 8)); d.writeBigUInt64LE(a.terms.withdrawDelaySlots, 28 + n * 8);
  return new TransactionInstruction({ programId: program, data: d, keys: [w(a.vault, true), r(a.payer), w(a.dex), w(a.pool), r(authority), r(a.feeAccount), r(ENGINE), r(MATCHER)] });
}
/** Vault op 1: binds the pool's quoting rules, once and for good. */
export const percVaultBindRules = (program: PublicKey, a: { vault: PublicKey; payer: PublicKey; pool: PublicKey; rules: PublicKey }) =>
  new TransactionInstruction({ programId: program, data: op(1), keys: [w(a.vault, true), r(a.payer), w(a.pool), r(percVaultAuthority(program, a.vault)[0]), r(ENGINE), r(a.rules)] });

/** What rides along when the vault has an open position: its markets, the pool rules, then each market's live feed. Empty for a flat vault. */
export type PercVaultOpen = { markets: PublicKey[]; rules: PublicKey; feeds: PublicKey[] } | null;
const openKeys = (o: PercVaultOpen) => (o ? [...o.markets.map((m) => r(m)), r(o.rules), ...o.feeds.map((f) => r(f))] : []);
type Common = { vault: PublicKey; receipt: PublicKey; dex: PublicKey; pool: PublicKey; coin: PublicKey };

/** Vault op 2: a deposit for shares. `firstForReceipt` makes the fresh receipt account sign. `minShares` refuses a worse price. */
export function percVaultDeposit(program: PublicKey, a: Common & { depositor: PublicKey; from: PublicKey; units: bigint; minShares?: bigint; firstForReceipt: boolean; open: PercVaultOpen }): TransactionInstruction {
  if (a.units <= 0n) throw new Error("Enter an amount above zero.");
  const d = Buffer.alloc(a.minShares === undefined ? 9 : 17); d.writeUInt8(2, 0); d.writeBigUInt64LE(a.units, 1); if (a.minShares !== undefined) d.writeBigUInt64LE(a.minShares, 9);
  return new TransactionInstruction({ programId: program, data: d, keys: [w(a.vault), w(a.receipt, a.firstForReceipt), r(a.depositor, true), w(a.from), w(a.dex), w(a.pool), r(a.coin), w(percDexVault(a.dex)[0]), r(TOKEN), r(ENGINE), ...openKeys(a.open)] });
}
const payoutKeys = (program: PublicKey, a: Common & { owner: PublicKey; to: PublicKey; open: PercVaultOpen }, ownerSigns: boolean) =>
  [w(a.vault), w(a.receipt), w(a.owner, ownerSigns), w(a.to), w(a.dex), w(a.pool), r(percVaultAuthority(program, a.vault)[0]), r(a.coin), w(percDexVault(a.dex)[0]), r(TOKEN), r(ENGINE), ...openKeys(a.open)];
/** Vault op 3: burns shares for coins at the vault's value now; with a waiting period, only what was asked for and only after it. */
export function percVaultWithdraw(program: PublicKey, a: Common & { owner: PublicKey; to: PublicKey; shares: bigint; open: PercVaultOpen }): TransactionInstruction {
  if (a.shares <= 0n) throw new Error("Enter a number of shares above zero.");
  return new TransactionInstruction({ programId: program, data: op(3, a.shares), keys: payoutKeys(program, a, true) });
}
/** Vault op 5: asks for a withdrawal; the waiting period starts now and the payout is capped at the value now. */
export function percVaultRequest(program: PublicKey, a: { vault: PublicKey; receipt: PublicKey; owner: PublicKey; pool: PublicKey; shares: bigint; markets: PublicKey[] }): TransactionInstruction {
  if (a.shares <= 0n) throw new Error("Enter a number of shares above zero.");
  return new TransactionInstruction({ programId: program, data: op(5, a.shares), keys: [w(a.vault), w(a.receipt), r(a.owner, true), r(a.pool), r(ENGINE), ...a.markets.map((m) => r(m))] });
}
/** Vault op 6: takes back a waiting withdrawal. */
export const percVaultCancel = (program: PublicKey, a: { vault: PublicKey; receipt: PublicKey; owner: PublicKey }) =>
  new TransactionInstruction({ programId: program, data: op(6), keys: [w(a.vault), w(a.receipt), r(a.owner, true)] });
/** Vault op 7: anyone pauses the vault's pool when waiting withdrawals are worth more than the vault's free capital. */
export const percVaultPausePool = (program: PublicKey, a: { vault: PublicKey; pool: PublicKey; rules: PublicKey }) =>
  new TransactionInstruction({ programId: program, data: op(7), keys: [w(a.vault), r(a.pool), r(percVaultAuthority(program, a.vault)[0]), r(MATCHER), w(a.rules)] });
/** Vault op 8: anyone reopens a paused pool, once every withdrawal that was waiting when it was paused has been paid or taken back. */
export const percVaultReopenPool = (program: PublicKey, a: { vault: PublicKey; pool: PublicKey; rules: PublicKey }) =>
  new TransactionInstruction({ programId: program, data: op(8), keys: [r(a.vault), r(a.pool), r(percVaultAuthority(program, a.vault)[0]), r(MATCHER), w(a.rules)] });
/** Vault op 9: anyone pays out a waiting withdrawal whose period is over, to the owner's own token account. */
export const percVaultSettle = (program: PublicKey, a: Common & { owner: PublicKey; to: PublicKey; open: PercVaultOpen }) =>
  new TransactionInstruction({ programId: program, data: op(9), keys: payoutKeys(program, a, false) });

export type PercVaultState = { engine: string; dex: string; pool: string; feeAccount: string; matcher: string; lockupSlots: bigint; depositCap: bigint; minDeposit: bigint; withdrawDelaySlots: bigint; totalShares: bigint; pendingShares: bigint; totalDeposited: bigint; /** Patched vault only: the waiting shares a paused pool is held shut for. */ armedShares: bigint | null; markets: bigint[] };
/** A shared vault only takes a market whose price is at least this many times above the engine's stale-price band. */
export const PERC_VAULT_BAND_MARGIN = 10n;
/**
 * Why a shared vault must not back this market, or null. The deployed engine cannot be patched: a market whose price
 * falls into its stale-price band stops paying gains and liquidating losses while its price still reads as fresh
 * (`docs/perc-stale-price-migration.md`). The launch rule only checks the starting price. A vault holds other
 * people's money for as long as they leave it, so it needs room for the price to fall: ten times the band.
 * `price` is the market's own six-decimal price and `stepBps` its price step, both read from the chain. A website
 * rule: it binds what this site builds, not the program.
 */
export function percVaultMarketProblem(price: bigint, stepBps: bigint): string | null {
  if (price <= 0n || stepBps <= 0n) return "The market's price and price step could not be read.";
  if (price * stepBps < 20_000n * PERC_VAULT_BAND_MARGIN) return "This market's price is too close to the engine's stale-price band for a shared vault: if it fell into the band, gains would go unpaid and losses unliquidated while the price still looked fresh.";
  return null;
}
/** A vault account's fields, or null when the bytes are not one. */
export function percReadVault(bytes: Uint8Array | null | undefined): PercVaultState | null {
  if (!bytes || (bytes.length !== PERC_VAULT_SIZE && bytes.length !== PERC_VAULT_PATCHED.size)) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), key = (at: number) => new PublicKey(bytes.subarray(at, at + 32)).toBase58(), n = (at: number) => v.getBigUint64(at, true);
  if (v.getUint32(0, true) !== 0x544c5650) return null;
  const count = v.getUint8(5); if (count < 1 || count > 8) return null;
  return { engine: key(8), dex: key(40), pool: key(72), feeAccount: key(104), matcher: key(168), lockupSlots: n(136), depositCap: n(144), totalShares: n(152), minDeposit: n(160), withdrawDelaySlots: n(264), totalDeposited: n(272), pendingShares: n(296), armedShares: bytes.length === PERC_VAULT_PATCHED.size ? n(312) : null, markets: Array.from({ length: count }, (_, i) => n(200 + i * 8)) };
}
export type PercVaultReceipt = { vault: string; owner: string; shares: bigint; lastDepositSlot: bigint; pendingShares: bigint; unlockSlot: bigint; capPayout: bigint };
/** A depositor's receipt, or null when the bytes are not one (a fully withdrawn receipt is closed). */
export function percReadVaultReceipt(bytes: Uint8Array | null | undefined): PercVaultReceipt | null {
  if (!bytes || bytes.length !== PERC_VAULT_RECEIPT_SIZE) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), key = (at: number) => new PublicKey(bytes.subarray(at, at + 32)).toBase58(), n = (at: number) => v.getBigUint64(at, true);
  if (v.getUint32(0, true) !== 0x524c5650) return null;
  return { vault: key(8), owner: key(40), shares: n(72), lastDepositSlot: n(80), pendingShares: n(88), unlockSlot: n(96), capPayout: n(120) };
}
/** Shares a deposit mints, as the program computes it: `value` is the pool's free capital plus locked margin. */
export function percVaultSharesFor(units: bigint, totalShares: bigint, value: bigint): bigint {
  if (totalShares === 0n) return units > PERC_VAULT_DEAD_SHARES ? units - PERC_VAULT_DEAD_SHARES : 0n;
  return value > 0n ? (units * totalShares) / value : 0n;
}
/** Coins a burn of shares pays, as the program computes it. */
export const percVaultCoinsFor = (shares: bigint, totalShares: bigint, value: bigint): bigint => (totalShares > 0n ? (shares * value) / totalShares : 0n);
