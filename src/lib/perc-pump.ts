/**
 * Coins launched from PERC on pump.fun. Pure: no Solana library, no network.
 * pump.fun refuses PERC as a pair, so these coins trade against SOL on pump.fun's own curve. The visitor's wallet
 * signs and pays for the launch; the coin's creator, the address pump.fun pays creator fees to, is PERC's pump fee
 * wallet, fixed in the coin at launch. The owner's rule: those fees buy PERC and burn it. The wallet's key is held by
 * the site, so the burn is run by PERC, not locked on chain.
 */
import { z } from "zod";
import { percFuelSchema } from "./perc-fuel";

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
  telegram: link(["t.me"]),
  website: link(null),
  image: z.string().min(100, "Add a picture.").max(Math.ceil(PERC_PUMP_PICTURE_BYTES * 1.37), "The picture is too large."),
  fuel: percFuelSchema.optional(),
});
export type PercCoinInput = z.infer<typeof percCoinSchema>;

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
/**
 * Why a prepared first-buy transaction is not one the wallet should sign, or null: it may only set its compute budget,
 * open the buyer's own token account and make one pump.fun buy that costs at most `PERC_FIRST_BUY_MAX_LAMPORTS`.
 */
export function percFirstBuyProblem(steps: readonly { program: string; data: Uint8Array }[]): string | null {
  const allowed = ["ComputeBudget111111111111111111111111111111", "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", PERC_PUMP_PROGRAM], bad = "The prepared first buy was not the one asked for. Nothing was sent.";
  if (steps.some((s) => !allowed.includes(s.program))) return bad;
  const buys = steps.filter((s) => s.program === PERC_PUMP_PROGRAM);
  const buy = buys.length === 1 ? percPumpBuyRead(buys[0]!.data) : null;
  return buy && buy.tokens > 0n && buy.maxLamports > 0n && buy.maxLamports <= PERC_FIRST_BUY_MAX_LAMPORTS ? null : bad;
}

