/**
 * What a swap transaction may do before a wallet is asked to sign it. The swap service builds the transaction, so nothing it says
 * about it is believed. Two proofs are needed, and either one alone refuses:
 *
 * 1. The words. Every instruction is read. Only these may be there: a fee setting, opening the visitor's own token accounts,
 *    wrapping and unwrapping their own SOL, one swap whose fields say this wallet, these two coins, exactly this amount and at
 *    least this much back, and a small tip or a deposit handed back to whoever paid it. An instruction this file does not know is refused.
 * 2. The practice run. Solana runs the transaction without sending it. A transaction can only change accounts that it names as
 *    writable, so ALL of those are compared before and after: of the visitor's accounts only the paid coin may shrink, by no more
 *    than the amount, the bought coin must grow by at least the promised least, no account may change its owner or give somebody
 *    a right over it, and the SOL that goes besides must be what the page says the network costs.
 *
 * Other signers (a market maker who takes the other side, or a sponsor who pays the network) are fine: their signatures move only
 * what is theirs, the visitor's signature covers the whole message, and both proofs read that whole message.
 *
 * Only types of `@solana/web3.js` are used here; the library itself comes in from the caller, which loads it when it is needed.
 */
import type { AddressLookupTableAccount, PublicKey, VersionedMessage } from "@solana/web3.js";
import { PERC_SOL_MINT } from "./perp-network";

export type SwapAsk = { wallet: string; from: string; to: string; amount: bigint; least: bigint; /** Lamports the page says the network costs. */ network: bigint };
export type SwapCall = { program: string; data: Uint8Array; accounts: { key: string; signer: boolean; writable: boolean }[] };
export type SwapRead = { payer: string; signers: string[]; blockhash: string; calls: SwapCall[]; writable: string[] };

const SYSTEM = "11111111111111111111111111111111", BUDGET = "ComputeBudget111111111111111111111111111111", PLACES = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
export const SWAP_TOKEN_PROGRAMS = ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"] as const;
export const SWAP_ROUTER = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", SWAP_MAKERS = "61DFfeTKM7trxYcPQCM78bJ794ddZprZpAwAnLiwTpYH";
/** Checks that some wallets add by themselves before they sign. They can only make a transaction fail. */
const WALLET_CHECKS = "L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95";
/** The most a priority fee, and the most a tip or a handed-back deposit, may take. */
export const SWAP_FEE_CAP = 10_000_000n, SWAP_TIP_CAP = 5_000_000n, SWAP_NETWORK_CAP = 20_000_000n, SWAP_NETWORK_SLACK = 100_000n;

/** Every instruction with its real addresses, those from lookup tables included. Throws when a table is missing. */
export function swapCalls(message: VersionedMessage, tables: AddressLookupTableAccount[]): SwapRead {
  const keys = message.getAccountKeys({ addressLookupTableAccounts: tables }), at = (i: number) => { const k = keys.get(i); if (!k) throw new Error("unknown account"); return k.toBase58(); };
  const writable: string[] = []; for (let i = 0; i < keys.length; i++) if (message.isAccountWritable(i)) writable.push(at(i));
  const signers = Array.from({ length: message.header.numRequiredSignatures }, (_, i) => at(i));
  return { payer: at(0), signers, blockhash: message.recentBlockhash, writable, calls: message.compiledInstructions.map((c) => ({ program: at(c.programIdIndex), data: c.data, accounts: c.accountKeyIndexes.map((i) => ({ key: at(i), signer: message.isAccountSigner(i), writable: message.isAccountWritable(i) })) })) };
}

/** Finds a wallet's own places for a coin: one for each token program. */
export function swapPlaces(key: typeof PublicKey, wallet: string): (mint: string) => string[] {
  const owner = new key(wallet).toBuffer(), maker = new key(PLACES), kept = new Map<string, string[]>();
  return (mint) => { let got = kept.get(mint); if (!got) { got = SWAP_TOKEN_PROGRAMS.map((p) => key.findProgramAddressSync([owner, new key(p).toBuffer(), new key(mint).toBuffer()], maker)[0].toBase58()); kept.set(mint, got); } return got; };
}

const view = (d: Uint8Array) => new DataView(d.buffer, d.byteOffset, d.byteLength), starts = (d: Uint8Array, hex: string) => d.length >= 8 && hex.match(/../g)!.every((h, i) => d[i] === parseInt(h, 16));
export type SwapFields = { kind: "route" | "shared" | "maker"; wallet: string; amount: bigint; /** The least the program itself lets through. */ least: bigint; from: string; to: string; pays: string; gets: string; /** A second place for the bought coin, if one is named. */ also: string | null };
/** The fields of a swap instruction, or null when it is not one of the three this page knows. The layouts were read off real transactions; the tests hold them. */
export function swapFields(c: SwapCall): SwapFields | null {
  const d = c.data, v = view(d), k = (i: number) => c.accounts[i]?.key ?? "";
  const least = (quoted: bigint, slip: number) => (slip <= 10_000 ? (quoted * BigInt(10_000 - slip)) / 10_000n : 0n);
  if (c.program === SWAP_ROUTER && starts(d, "bb64facc31c4af14") && d.length >= 34) return { kind: "route", wallet: k(0), pays: k(1), gets: k(2), from: k(3), to: k(4), also: k(7) === SWAP_ROUTER ? null : k(7), amount: v.getBigUint64(8, true), least: least(v.getBigUint64(16, true), v.getUint16(24, true)) };
  if (c.program === SWAP_ROUTER && starts(d, "d19853937cfed8e9") && d.length >= 35) return { kind: "shared", wallet: k(1), pays: k(2), gets: k(5), from: k(6), to: k(7), also: null, amount: v.getBigUint64(9, true), least: least(v.getBigUint64(17, true), v.getUint16(25, true)) };
  if (c.program === SWAP_MAKERS && starts(d, "a860b7a35c0a28a0") && d.length >= 32) return { kind: "maker", wallet: k(0), pays: k(2), gets: k(4), from: k(6), to: k(8), also: null, amount: v.getBigUint64(8, true), least: v.getBigUint64(16, true) };
  return null;
}

const NO = { unknown: "The swap contained a step this page does not know", other: "The swap was not the one you asked for", place: "The swap would send coins somewhere else", fee: "The swap asked for an unusually high network fee" };
const say = (why: string) => `${why}, so nothing was signed.`;
/** The first proof: why these instructions are not the swap that was asked for, or null. `extras` allows the checks a wallet added itself. */
export function swapWordsProblem(r: SwapRead, a: SwapAsk, places: (mint: string) => string[], extras = false): string | null {
  const me = a.wallet;
  if (!r.signers.includes(me)) return say("The swap was made for another wallet");
  const sol = places(PERC_SOL_MINT)[0]!, paysSol = a.from === PERC_SOL_MINT, getsSol = a.to === PERC_SOL_MINT;
  let swaps = 0, wrapped = 0n, tips = 0n, limit = 200_000n * BigInt(r.calls.length), price = 0n;
  for (const c of r.calls) {
    const d = c.data, v = view(d), key = (i: number) => c.accounts[i]?.key ?? "", mine = c.accounts.some((x) => x.signer && x.key === me);
    if (c.program === BUDGET) {
      if (d[0] === 2 && d.length === 5) limit = BigInt(v.getUint32(1, true));
      else if (d[0] === 3 && d.length === 9) price = v.getBigUint64(1, true);
      else if (d[0] !== 4 && d[0] !== 1) return say(NO.unknown);
    } else if (c.program === PLACES) {
      // Opens a token account. The visitor pays only for their own; what that costs is counted by the second proof.
      if (d.length > 1 || (d.length === 1 && d[0] !== 0 && d[0] !== 1)) return say(NO.unknown);
      if (mine && key(2) !== me) return say(NO.place);
    } else if (c.program === SYSTEM) {
      if (d.length !== 12 || v.getUint32(0, true) !== 2) return say(NO.unknown);
      if (key(0) !== me) { if (mine) return say(NO.unknown); continue; }
      const lamports = v.getBigUint64(4, true);
      if (paysSol && key(1) === sol) wrapped += lamports; else if (key(1) !== me) tips += lamports;
    } else if ((SWAP_TOKEN_PROGRAMS as readonly string[]).includes(c.program)) {
      if (d.length === 1 && d[0] === 17) continue;
      if (d.length !== 1 || d[0] !== 9) return say(NO.unknown);
      // Closing: only the visitor's own wrapped SOL, and what is in it goes to them.
      if (mine && (key(0) !== sol || key(1) !== me)) return say(NO.place);
    } else if (c.program === SWAP_ROUTER || c.program === SWAP_MAKERS) {
      const f = swapFields(c);
      if (!f) return say(NO.unknown);
      if (++swaps > 1 || f.wallet !== me || f.from !== a.from || f.to !== a.to || f.amount !== a.amount || f.least + 1n < a.least) return say(NO.other);
      // SOL moves as it is in a market maker's swap: then no place is named, which the program writes as its own address.
      const bare = (native: boolean) => (native && f.kind === "maker" ? [SWAP_MAKERS] : []);
      if (![...places(a.from), ...bare(paysSol)].includes(f.pays) || ![...places(a.to), ...bare(getsSol)].includes(f.gets) || (f.also !== null && !places(a.to).includes(f.also))) return say(NO.place);
    } else if (!(extras && c.program === WALLET_CHECKS)) return say(NO.unknown);
  }
  if (swaps !== 1) return say(NO.other);
  if (wrapped > a.amount) return say(NO.other);
  if (r.payer === me && (price * limit) / 1_000_000n > SWAP_FEE_CAP) return say(NO.fee);
  if (tips > SWAP_TIP_CAP) return say(NO.fee);
  return null;
}

/** An account as the practice run needs it: `data` only matters for token accounts. */
export type SwapAccount = { lamports: bigint; owner: string; data: Uint8Array } | null;
type Place = { mint: string; owner: string; units: bigint; delegate: string; delegated: bigint; frozen: boolean; close: string };
const A58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function swapBase58(bytes: Uint8Array): string { let n = 0n; for (const b of bytes) n = (n << 8n) | BigInt(b); let out = ""; while (n > 0n) { out = A58[Number(n % 58n)]! + out; n /= 58n; } for (const b of bytes) { if (b !== 0) break; out = "1" + out; } return out; }
/** A token account's fields, or null for anything else. */
function place(a: SwapAccount): Place | null {
  if (!a || !(SWAP_TOKEN_PROGRAMS as readonly string[]).includes(a.owner) || a.data.length < 165 || (a.data.length > 165 && a.data[165] !== 2) || a.data[108] === 0) return null;
  const v = view(a.data), key = (at: number) => swapBase58(a.data.subarray(at, at + 32));
  return { mint: key(0), owner: key(32), units: v.getBigUint64(64, true), delegate: v.getUint32(72, true) ? key(76) : "", delegated: v.getUint32(72, true) ? v.getBigUint64(121, true) : 0n, frozen: a.data[108] === 2, close: v.getUint32(129, true) ? key(133) : "" };
}
export type SwapMoves = { problem: string | null; /** What arrives. */ gained: bigint; /** What goes. */ paid: bigint; /** Lamports for the network and for new places, on top. */ network: bigint };
/**
 * The second proof: every account the transaction can change, before and after the practice run. `fee` is what the run charged its
 * payer. SOL and wrapped SOL of the visitor count as one, because a swap wraps and unwraps on its way.
 */
export function swapMovesRead(accounts: string[], before: SwapAccount[], after: SwapAccount[], a: SwapAsk, o: { payer: string; fee: bigint }): SwapMoves {
  const stop = (why: string): SwapMoves => ({ problem: say(why), gained: 0n, paid: 0n, network: 0n });
  if (before.length !== accounts.length || after.length !== accounts.length || !accounts.includes(a.wallet)) return stop("Solana's practice run could not be read in full");
  const coins = new Map<string, bigint>(); let sol = 0n, opened = 0n;
  for (let i = 0; i < accounts.length; i++) {
    const x = before[i] ?? null, y = after[i] ?? null;
    if (accounts[i] === a.wallet) {
      // A wallet without any SOL has no account at all: that counts as none, before and after.
      if (y && (y.owner !== SYSTEM || y.data.length > 0)) return stop("The swap would change your wallet itself");
      sol += (y?.lamports ?? 0n) - (x?.lamports ?? 0n); continue;
    }
    const p = place(x), q = place(y);
    if (p?.owner !== a.wallet && q?.owner !== a.wallet) continue;
    if (p?.owner === a.wallet) {
      const gone = !y || y.lamports === 0n;
      if (!gone && (!q || q.owner !== a.wallet || q.mint !== p.mint)) return stop("The swap would give one of your accounts away");
      if (q && !gone && ((q.delegate !== "" && (q.delegate !== p.delegate || q.delegated > p.delegated)) || (q.close !== "" && q.close !== p.close) || (q.frozen && !p.frozen))) return stop("The swap would give somebody a right over your coins");
    } else if (q && (q.delegate !== "" || (q.close !== "" && q.close !== a.wallet))) return stop("The swap would give somebody a right over your coins");
    const mint = (p ?? q)!.mint;
    if (mint === PERC_SOL_MINT) sol += (y?.lamports ?? 0n) - (x?.lamports ?? 0n);
    else { coins.set(mint, (coins.get(mint) ?? 0n) + (q?.units ?? 0n) - (p?.units ?? 0n)); if (!p && y) opened += y.lamports; }
  }
  for (const [mint, moved] of coins) if (moved < 0n && mint !== a.from) return stop("The swap would take another coin from your wallet");
  const paidCoin = -(coins.get(a.from) ?? 0n), known = (o.payer === a.wallet ? o.fee : 0n) + opened;
  let gained: bigint, paid: bigint, network: bigint;
  if (a.from === PERC_SOL_MINT) { gained = coins.get(a.to) ?? 0n; paid = a.amount; network = -sol - a.amount; }
  // When SOL arrives, what the network took is hidden in it. The known costs are added back, no more: anything else would be missing from the least.
  else if (a.to === PERC_SOL_MINT) { paid = paidCoin; gained = sol + known; network = known; }
  else { paid = paidCoin; gained = coins.get(a.to) ?? 0n; network = -sol; }
  if (network < 0n) network = 0n;
  if (paid > a.amount) return stop("The swap would take more than you entered");
  if (gained < a.least) return stop("Less would arrive than this page promised");
  if (network > SWAP_NETWORK_CAP || network > a.network + SWAP_NETWORK_SLACK) return stop("The swap would cost more SOL than this page says");
  return { problem: null, gained, paid, network };
}

/**
 * What one finished transaction brought this wallet of a coin, from the balances that Solana wrote down with it. Null when Solana does not
 * say, or when it failed. SOL counts in all places of the wallet and without the network fee, as in `swapMovesRead`.
 */
export function swapCameRead(raw: unknown, wallet: string, mint: string): bigint | null {
  type Row = { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { amount: string } };
  const r = raw as { meta?: { err?: unknown; fee?: number; preBalances?: number[]; postBalances?: number[]; preTokenBalances?: Row[]; postTokenBalances?: Row[] } | null; transaction?: { message?: { accountKeys?: string[] } } } | null | undefined;
  const m = r?.meta, keys = r?.transaction?.message?.accountKeys, was = m?.preTokenBalances, is = m?.postTokenBalances;
  if (!m || m.err !== null || !Array.isArray(keys) || !Array.isArray(was) || !Array.isArray(is) || [...was, ...is].some((x) => typeof x.owner !== "string" || typeof x.accountIndex !== "number" || !/^\d+$/.test(x.uiTokenAmount?.amount ?? ""))) return null;
  const mine = (x: Row) => x.owner === wallet;
  if (mint !== PERC_SOL_MINT) { const sum = (rows: Row[]) => rows.filter((x) => mine(x) && x.mint === mint).reduce((n, x) => n + BigInt(x.uiTokenAmount.amount), 0n); return sum(is) - sum(was); }
  const at = keys.indexOf(wallet), { preBalances: a, postBalances: b, fee } = m, places = [...new Set([at, ...[...was, ...is].filter(mine).map((x) => x.accountIndex)])];
  if (at < 0 || !Array.isArray(a) || !Array.isArray(b) || !Number.isSafeInteger(fee) || places.some((i) => !Number.isSafeInteger(a[i]) || !Number.isSafeInteger(b[i]))) return null;
  return places.reduce((n, i) => n + BigInt(b[i]!) - BigInt(a[i]!), at === 0 ? BigInt(fee!) : 0n);
}

/** Whether what a wallet gave back is what it was asked to sign: the same bytes, or the same swap with only its own checks and fee setting added. */
export function swapSameAsk(asked: SwapRead, back: SwapRead): boolean {
  if (asked.payer !== back.payer || asked.blockhash !== back.blockhash || asked.signers.join() !== back.signers.join()) return false;
  const text = (r: SwapRead) => JSON.stringify(r.calls.filter((c) => c.program !== WALLET_CHECKS && c.program !== BUDGET).map((c) => [c.program, [...c.data], c.accounts.map((x) => [x.key, x.signer])]));
  return text(asked) === text(back);
}
