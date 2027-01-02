/**
 * Coins launched from PERC on pump.fun. Pure: no Solana library, no network.
 * pump.fun refuses PERC as a pair, so these coins trade against SOL on pump.fun's own curve. The visitor's wallet
 * signs and pays for the launch; the coin's creator, the address pump.fun pays creator fees to, is PERC's pump fee
 * wallet, fixed in the coin at launch. The owner's rule: those fees buy PERC and burn it. The wallet's key is held by
 * the site, so the burn is run by PERC, not locked on chain.
 */
import { z } from "zod";
import { percFuelSchema } from "./perc-fuel";
import { percBase58 } from "./perp-trade";

/** The pump fee wallet, derived from the sealed mainnet seed with `PERC_PUMP_TAG`. Public address only. */
export const PERC_PUMP_FEE_WALLET = "FRSMefEiyVicsqrnh2JMGDf2soivjknXgr9YQQCivaTh";
export const PERC_PUMP_TAG = "perc-pump-fees-v1";
/**
 * Whether the buy-and-burn of pump.fun fees is switched on. True since the collection, purchase and burn passed
 * `programs/pumpfolio-perps/trading/rehearse-pump-burn.ts` on a private copy of Solana and the owner asked for it
 * (27 Dec 2026). Pages quote this. Fees after a coin graduates to pump.fun's pool were not part of that run; every
 * transaction is still rehearsed on mainnet before it is sent.
 */
export const PERC_PUMP_BURN_LIVE = true;
/** Where pump.fun, wallets and explorers fetch a coin's details and picture. Must be a live domain of this site. */
export const PERC_PUMP_ORIGIN = "https://solanapercolator.com";
export const PERC_PUMP_PROGRAM = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
/** Each launch sends this much SOL to the fee wallet, so collecting the coin's fees later costs nobody else anything. */
export const PERC_PUMP_GAS_LAMPORTS = 3_000_000n;
export const PERC_PUMP_PICTURE_SIDE = 512;
export const PERC_PUMP_PICTURE_BYTES = 400_000;

export const percCoinDetailsUrl = (mint: string, origin: string = PERC_PUMP_ORIGIN) => `${origin}/api/public/perc-coin/${mint}/metadata`;
export const percCoinPictureUrl = (mint: string, origin: string = PERC_PUMP_ORIGIN) => `${origin}/api/public/perc-coin/${mint}/image`;
export const percCoinPumpUrl = (mint: string) => `https://pump.fun/coin/${mint}`;

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const percIsAddress = (text: string) => ADDRESS.test(text);
const link = (hosts: readonly string[] | null) => z.string().trim().max(120).refine((v) => {
  if (v === "") return true;
  try { const u = new URL(v); return u.protocol === "https:" && (!hosts || hosts.includes(u.hostname.replace(/^www\./, ""))); } catch { return false; }
}, hosts ? `Use a full https link on ${hosts[0]}.` : "Use a full https link.");

export const percCoinSchema = z.object({
  wallet: z.string().regex(ADDRESS, "Connect your wallet first."),
  mint: z.string().regex(ADDRESS),
  name: z.string().trim().min(1, "Give the coin a name.").max(32, "The name can be 32 characters at most."),
  symbol: z.string().trim().regex(/^[A-Za-z0-9]{1,10}$/, "The ticker is 1 to 10 letters or digits."),
  description: z.string().trim().max(500, "The description can be 500 characters at most."),
  x: link(["x.com", "twitter.com"]),
  // The form no longer asks for it, so a launch without it is a complete one.
  telegram: link(["t.me"]).default(""),
  website: link(null),
  image: z.string().min(100, "Add a picture.").max(Math.ceil(PERC_PUMP_PICTURE_BYTES * 1.37), "The picture is too large."),
  fuel: percFuelSchema.optional(),
});
export type PercCoinInput = z.infer<typeof percCoinSchema>;

/**
 * The longest texts pump.fun takes, in bytes of UTF-8 (practice runs on mainnet, 2 Jan 2027: one byte more is refused with
 * NameTooLong 6043, SymbolTooLong 6044 and UriTooLong 6045). The form counts a name's characters, and one with an accent, of
 * another alphabet or an emoji is two bytes or more. Its tickers are plain letters and digits, and a coin's details address
 * always has the same length, so both stay well inside. The description and the links are only in the details, which neither
 * program reads. Meteora takes every name the form allows.
 */
export const PERC_PUMP_MOST_BYTES = { name: 32, symbol: 13, uri: 200 } as const;
export const PERC_PUMP_NAME_TOO_LONG = "This name is too long for pump.fun: accented letters, other alphabets and emoji count as two or more of the 32 letters it allows.";
/** Why pump.fun would refuse this name, or null. Asked before anything is saved, derived or paid. */
export const percPumpNameProblem = (name: string): string | null => (new TextEncoder().encode(name.trim()).length > PERC_PUMP_MOST_BYTES.name ? PERC_PUMP_NAME_TOO_LONG : null);

/** True when the bytes begin as a PNG file. */
export function percIsPng(bytes: Uint8Array): boolean {
  const head = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  return bytes.length > 32 && head.every((b, i) => bytes[i] === b);
}

export type PercCoinDetails = { name: string; symbol: string; description: string; x_url: string | null; telegram_url: string | null; website_url: string | null };
/** The public details file of a coin, in the shape pump.fun and wallets read. */
export function percCoinDetails(mint: string, coin: PercCoinDetails, origin: string = PERC_PUMP_ORIGIN): Record<string, string | boolean> {
  return {
    name: coin.name, symbol: coin.symbol, description: coin.description, image: percCoinPictureUrl(mint, origin), showName: true, createdOn: origin,
    ...(coin.x_url ? { twitter: coin.x_url } : {}), ...(coin.telegram_url ? { telegram: coin.telegram_url } : {}), ...(coin.website_url ? { website: coin.website_url } : {}),
  };
}

/**
 * Why a launch transaction is not a PERC coin launch, or null. Read from the confirmed transaction and the coin's
 * curve on chain: the coin's own key signed, it succeeded, and the curve pays creator fees to the fee wallet.
 */
export function percCoinProblem(s: { failed: boolean; signers: readonly string[]; mint: string; curveCreator: string | null; feeWallet?: string }): string | null {
  if (s.failed) return "That transaction failed on Solana.";
  if (!s.signers.includes(s.mint)) return "That transaction did not create this coin.";
  if (s.curveCreator === null) return "The coin is not on pump.fun yet.";
  if (s.curveCreator !== (s.feeWallet ?? PERC_PUMP_FEE_WALLET)) return "This coin does not pay its creator fees to PERC's fee wallet, so it is not listed.";
  return null;
}

export const percSol = (lamports: bigint | string | number) => { const n = Number(BigInt(lamports)) / 1e9; return n >= 100 ? n.toFixed(1) : n >= 1 ? n.toFixed(2) : n.toFixed(4); };

// ---------------------------------------------------------------- the launch itself
/** One step of a transaction: the program called, the accounts in order and the data. */
export type PercStep = { program: string; accounts: readonly string[]; data: Uint8Array };
const SYSTEM = "11111111111111111111111111111111", BUDGET = "ComputeBudget111111111111111111111111111111";
export const PERC_LAUNCH_NOT_ASKED = "The prepared launch was not the one asked for. Nothing was sent.";
/** A text as pump.fun and Meteora store it: its length in four bytes, then its bytes. */
export const percTextBytes = (text: string): number[] => { const b = [...new TextEncoder().encode(text)], n = b.length; return [n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24, ...b]; };
/** A whole number of eight bytes, smallest byte first. */
export const percWordBytes = (v: bigint): number[] => Array.from({ length: 8 }, (_, i) => Number((v >> BigInt(8 * i)) & 255n));
/** Whether two lists hold the same things in the same order. */
export const percSame = (a: ArrayLike<unknown>, b: ArrayLike<unknown>) => a.length === b.length && Array.from(a).every((x, i) => x === b[i]);
const PUMP_CREATE = [0xd6, 0x90, 0x4c, 0xec, 0x5f, 0x8b, 0x31, 0xb4], PUMP_CREATE_ACCOUNTS = 16;
/** What follows the creator in pump.fun's create: mayhem mode, cashback, a creator fee of its own, a share for holders. All off. */
const PUMP_CREATE_OFF = 11;
/**
 * Why a prepared pump.fun launch is not one the wallet should sign, or null. It may set its compute budget, for at most
 * `PERC_FIRST_BUY_MAX_FEE_LAMPORTS`; it creates this coin once on pump.fun, against SOL, with the name, ticker and details
 * address asked for and every extra of pump.fun off; and it sends `PERC_PUMP_GAS_LAMPORTS` from this wallet to the wallet
 * that gets the coin's creator fees. Without a fee plan that is PERC's fee wallet. With one it is the coin's own wallet,
 * which only the site can derive: here it is only known that it is neither the launcher's, the coin's nor PERC's fee wallet.
 * The remaining accounts of the create are left to pump.fun's own program.
 */
export function percPumpLaunchProblem(steps: readonly PercStep[], want: { wallet: string; mint: string; name: string; symbol: string; /** Whether a fee plan other than the plain burn was chosen. */ plan: boolean }): string | null {
  const bad = PERC_LAUNCH_NOT_ASKED, of = (program: string) => steps.filter((s) => s.program === program);
  const budget = of(BUDGET), creates = of(PERC_PUMP_PROGRAM), sends = of(SYSTEM);
  if (creates.length !== 1 || sends.length !== 1 || budget.length + 2 !== steps.length) return bad;
  const fee = percPriorityFee(budget.map((s) => s.data));
  if (fee === null || fee > PERC_FIRST_BUY_MAX_FEE_LAMPORTS) return bad;
  const create = creates[0]!, head = [...PUMP_CREATE, ...percTextBytes(want.name), ...percTextBytes(want.symbol.toUpperCase()), ...percTextBytes(percCoinDetailsUrl(want.mint))], at = head.length;
  // The coin is its first account, who pays its sixth. Four more accounts would pair the coin with something else than SOL.
  if (create.accounts.length !== PUMP_CREATE_ACCOUNTS || create.accounts[0] !== want.mint || create.accounts[5] !== want.wallet) return bad;
  if (create.data.length !== at + 32 + PUMP_CREATE_OFF || !percSame(create.data.subarray(0, at), head) || create.data.subarray(at + 32).some((b) => b !== 0)) return bad;
  const creator = percBase58(create.data.subarray(at, at + 32));
  if (want.plan ? [want.wallet, want.mint, PERC_PUMP_FEE_WALLET, SYSTEM].includes(creator) : creator !== PERC_PUMP_FEE_WALLET) return bad;
  return percSame(sends[0]!.accounts, [want.wallet, creator]) && percSame(sends[0]!.data, [2, 0, 0, 0, ...percWordBytes(PERC_PUMP_GAS_LAMPORTS)]) ? null : bad;
}

// ---------------------------------------------------------------- the launcher's first buy
/** Every coin launch includes the launcher's own first buy of about this much SOL, right after the coin is created. */
export const PERC_FIRST_BUY_LAMPORTS = 10_000_000n;
/** The most the first buy may cost when others buy in between: twice the amount. */
export const PERC_FIRST_BUY_MAX_LAMPORTS = 20_000_000n;
const PUMP_BUY = [0x66, 0x06, 0x3d, 0x12, 0x01, 0xda, 0xeb, 0xea];
/** The coins bought and the most SOL spent by a pump.fun buy instruction, or null when the bytes are not one. */
export function percPumpBuyRead(data: Uint8Array): { tokens: bigint; maxLamports: bigint } | null {
  if (data.length < 24 || !PUMP_BUY.every((b, i) => data[i] === b)) return null;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return { tokens: v.getBigUint64(8, true), maxLamports: v.getBigUint64(16, true) };
}
/** The most the first buy, and the launch before it, may each pay for its place in a block, in lamports: eight and six times what the builder asks for. */
export const PERC_FIRST_BUY_MAX_FEE_LAMPORTS = 100_000n;
/** The most compute units one transaction can use. They are counted in full when the transaction names no limit of its own. */
const MOST_UNITS = 1_400_000n;
/** The most a transaction's compute-budget steps make it pay, in lamports, or null when one of them is not a plain unit limit or unit price, or comes twice. */
export function percPriorityFee(steps: readonly Uint8Array[]): bigint | null {
  let units: bigint | null = null, price: bigint | null = null;
  for (const data of steps) {
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    if (data[0] === 2 && data.length === 5 && units === null) units = BigInt(v.getUint32(1, true));
    else if (data[0] === 3 && data.length === 9 && price === null) price = v.getBigUint64(1, true);
    else return null;
  }
  const most = units === null || units > MOST_UNITS ? MOST_UNITS : units;
  return (most * (price ?? 0n) + 999_999n) / 1_000_000n;
}
/**
 * Why a prepared first-buy transaction is not one the wallet should sign, or null. It may set its compute budget, for at
 * most `PERC_FIRST_BUY_MAX_FEE_LAMPORTS`; it opens the account for the new coin that belongs to this wallet; and it makes
 * one pump.fun buy of that coin, paid by this wallet and delivered into that account, that costs at most
 * `PERC_FIRST_BUY_MAX_LAMPORTS`. The remaining accounts of the buy are derived or checked by pump.fun's own program.
 */
export function percFirstBuyProblem(steps: readonly PercStep[], want: { wallet: string; mint: string }): string | null {
  const bad = "The prepared first buy was not the one asked for. Nothing was sent.", of = (program: string) => steps.filter((s) => s.program === program);
  const budget = of(BUDGET), opens = of("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"), buys = of(PERC_PUMP_PROGRAM);
  if (opens.length !== 1 || buys.length !== 1 || budget.length + 2 !== steps.length) return bad;
  const fee = percPriorityFee(budget.map((s) => s.data));
  if (fee === null || fee > PERC_FIRST_BUY_MAX_FEE_LAMPORTS) return bad;
  // Opening: payer, the account, its owner, the coin. Nothing (create) or one byte (create, or create when missing).
  const open = opens[0]!, [payer, account, owner, coin] = open.accounts;
  if (open.data.length > 1 || (open.data[0] ?? 0) > 1 || payer !== want.wallet || owner !== want.wallet || coin !== want.mint || !account) return bad;
  // The buy: the coin is its third account, where the coins go its sixth, who pays its seventh.
  const to = buys[0]!.accounts, buy = percPumpBuyRead(buys[0]!.data);
  if (to[2] !== want.mint || to[5] !== account || to[6] !== want.wallet) return bad;
  return buy && buy.tokens > 0n && buy.maxLamports > 0n && buy.maxLamports <= PERC_FIRST_BUY_MAX_LAMPORTS ? null : bad;
}
