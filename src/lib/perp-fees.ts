/**
 * Where a PERC market's trade fees go, and the rules of the automatic PERC burn. Pure: no Solana library, no network.
 * The engine pays a market's fees only to the one key fixed when the market is created. A Dev market names its
 * launcher; a burn market names PERC's burn wallet, whose runner (`perp-burn.server.ts`) only claims those fees, buys
 * PERC with them and burns it. The burn wallet's key is held by the site: the destination cannot change after launch,
 * but the buy-and-burn itself is the site's runner, not an on-chain lock.
 */
import { PERC_MAINNET_USDC } from "./perc-mainnet";

export type PercFeeDestination = "dev" | "burn";

/**
 * True since the whole claim, buy and burn path passed `programs/pumpfolio-perps/trading/rehearse-burn.ts` on a
 * private copy of Solana (27 Dec 2026). No burn market exists on mainnet yet, so nothing has been burned there.
 */
export const PERC_BURN_READY = true;
/** Whether the burn runner is switched on for mainnet. Pages quote this; it changes only at the owner's word. */
export const PERC_BURN_LIVE = true;
export const PERC_BURN_UNAVAILABLE = "Automatic PERC burn is not ready for launches yet. The fee claim, purchase and burn must pass their full rehearsal first. No fees will be redirected. Choose Dev to launch now.";
/** The burn wallet, derived from the sealed mainnet seed with `PERC_BURN_TAG`. Public address only. */
export const PERC_BURN_WALLET = "AiuArpbT8trMWLguuK6oY2MdrGYFZRgHqRNmeCFTKiv9";
export const PERC_BURN_TAG = "perc-mainnet-burner-v1";
/** The coin that is bought and burned, and the coin fees arrive in. */
export const PERC_BURN_COIN = "2egvfkeDNvEShcRkRCyWitcm7eR5pRxJaarHyyXRperc";
export const PERC_BURN_FEE_COIN: string = PERC_MAINNET_USDC;
/** A burn launch sends this much SOL to the burn wallet, so the runner can pay Solana's fees without anyone else's money. */
export const PERC_BURN_GAS_LAMPORTS = 10_000_000n;
/** Fees are claimed, and USDC is swapped, only from this many units (1 USDC) up, so network fees are not spent on dust. */
export const PERC_BURN_MIN_UNITS = 1_000_000n;
/** One purchase spends at most this much (50 USDC), so a large claim is bought in parts instead of moving the price past the limit. */
export const PERC_BURN_MAX_BUY = 50_000_000n;
/** Below this many lamports the runner stops. */
export const PERC_BURN_MIN_LAMPORTS = 3_000_000n;
/** The purchase accepts at most this much less than the quoted amount, in hundredths of a percent. */
export const PERC_BURN_SLIPPAGE_BPS = 100;
/** A quote that moves the price further than this, fees of the pools included, is refused. */
export const PERC_BURN_MAX_IMPACT = 0.1;
/** The most SOL one runner transaction may cost in network fees, in lamports. */
export const PERC_BURN_MAX_FEE = 60_000n;
/** The deposit Solana keeps for a new token account; the runner pays it once per coin. */
export const PERC_BURN_ACCOUNT_RENT = 2_039_280n;

/** Allocation of a market's trade fees. Fees are integer coin units; PERC takes no team share either way. */
export function percFeeAllocation(destination: PercFeeDestination, fees: bigint) {
  if (fees < 0n) throw new Error("Trade fees cannot be negative.");
  return { dev: destination === "dev" ? fees : 0n, burn: destination === "burn" ? fees : 0n, team: 0n };
}

export function percFeeLaunchProblem(destination: PercFeeDestination, ready: boolean = PERC_BURN_READY): string | null {
  return destination === "burn" && !ready ? PERC_BURN_UNAVAILABLE : null;
}

export function percFeeDescription(destination: PercFeeDestination): string {
  return destination === "dev"
    ? "All trade fees go to your launch wallet. PERC takes no team share."
    : "All trade fees go to PERC’s burn wallet, which buys PERC with them and burns it. No dev or team share. The destination is fixed in the market for good. The launch sends 0.01 SOL to the burn wallet for its network fees. The wallet’s key is held by the site: the burn is run by PERC, not locked on chain.";
}

/** Which destination a market has, from the key the engine pays its fees to and the wallet that paid for the launch; null when it is neither. */
export function percFeeDestinationOf(recipient: string, payer: string, burnWallet: string = PERC_BURN_WALLET): PercFeeDestination | null {
  return recipient === payer ? "dev" : recipient === burnWallet ? "burn" : null;
}

/** A market's unclaimed trade fees and the only key that may claim them, or null when the bytes are not a market. */
export function percMarketFees(bytes: Uint8Array | null | undefined): { accrued: bigint; recipient: string } | null {
  if (!bytes || bytes.length !== 464) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(0, true) !== 0x50544b4d) return null;
  return { accrued: v.getBigUint64(304, true), recipient: base58(bytes.subarray(312, 344)) };
}
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes: Uint8Array): string {
  let n = 0n; for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = ""; while (n > 0n) { out = ALPHABET[Number(n % 58n)]! + out; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; out = "1" + out; }
  return out;
}

/** Why the burn runner may not send anything, or null. */
export function percBurnProblem(s: { enabled: boolean; real: boolean; lamports: bigint }): string | null {
  if (!s.enabled) return "The burn runner is switched off.";
  if (!s.real) return "The burn runner only works on mainnet.";
  if (s.lamports < PERC_BURN_MIN_LAMPORTS) return "The burn wallet does not hold enough SOL for network fees.";
  return null;
}

/** `perc` marks a claim from a market margined in PERC itself: its fees arrive as PERC and are burned without a purchase. */
export type PercBurnStep = { kind: "burn"; units: bigint } | { kind: "buy"; units: bigint } | { kind: "claim"; market: string; units: bigint; perc?: boolean };
/** The smallest PERC claim worth a transaction. */
export const PERC_BURN_MIN_PERC = 10_000_000_000n;
/**
 * The one thing the runner does next, read from what the chain holds: PERC in the wallet is burned first, then USDC
 * in the wallet buys PERC, then the fullest burn market is claimed. Null when nothing is worth a transaction.
 */
export function percBurnNext(s: { perc: bigint; usdc: bigint; markets: readonly { market: string; accrued: bigint; perc?: boolean }[] }): PercBurnStep | null {
  if (s.perc > 0n) return { kind: "burn", units: s.perc };
  if (s.usdc >= PERC_BURN_MIN_UNITS) return { kind: "buy", units: s.usdc > PERC_BURN_MAX_BUY ? PERC_BURN_MAX_BUY : s.usdc };
  const fullest = (list: typeof s.markets) => [...list].sort((a, b) => (b.accrued > a.accrued ? 1 : b.accrued < a.accrued ? -1 : 0))[0];
  const own = fullest(s.markets.filter((m) => m.perc));
  if (own && own.accrued >= PERC_BURN_MIN_PERC) return { kind: "claim", market: own.market, units: own.accrued, perc: true };
  const best = [...s.markets.filter((m) => !m.perc)].sort((a, b) => (b.accrued > a.accrued ? 1 : b.accrued < a.accrued ? -1 : 0))[0];
  return best && best.accrued >= PERC_BURN_MIN_UNITS ? { kind: "claim", market: best.market, units: best.accrued } : null;
}

export type PercBurnQuote = { inputMint?: unknown; outputMint?: unknown; inAmount?: unknown; outAmount?: unknown; otherAmountThreshold?: unknown; swapMode?: unknown; slippageBps?: unknown; priceImpactPct?: unknown };
/** Reads a swap quote for spending exactly `units` of USDC on PERC: what arrives at least, or null when it is not that swap. */
export function percBurnQuoteRead(quote: PercBurnQuote | null | undefined, units: bigint): { expected: bigint; atLeast: bigint } | null {
  if (!quote || quote.inputMint !== PERC_BURN_FEE_COIN || quote.outputMint !== PERC_BURN_COIN || quote.swapMode !== "ExactIn" || quote.slippageBps !== PERC_BURN_SLIPPAGE_BPS) return null;
  if (quote.inAmount !== units.toString() || typeof quote.outAmount !== "string" || typeof quote.otherAmountThreshold !== "string" || !/^\d+$/.test(quote.outAmount) || !/^\d+$/.test(quote.otherAmountThreshold)) return null;
  const impact = typeof quote.priceImpactPct === "string" || typeof quote.priceImpactPct === "number" ? Number(quote.priceImpactPct) : NaN;
  if (!Number.isFinite(impact) || impact < 0 || impact > PERC_BURN_MAX_IMPACT) return null;
  const expected = BigInt(quote.outAmount), atLeast = BigInt(quote.otherAmountThreshold);
  if (atLeast <= 0n || atLeast > expected || atLeast * 10_000n < expected * BigInt(10_000 - PERC_BURN_SLIPPAGE_BPS - 1)) return null;
  return { expected, atLeast };
}

export type PercBurnHoldings = { lamports: bigint; usdc: bigint; perc: bigint };
/**
 * Whether a rehearsed runner transaction may be sent, from what the burn wallet held before and would hold after.
 * A claim only adds exactly the claimed USDC; a purchase spends exactly the USDC it was quoted for and brings at least
 * the quoted PERC; a burn removes exactly the PERC it names. None may cost more SOL than network fees and, at most
 * `newAccounts` times, the deposit of a token account.
 */
export function percBurnMoveProblem(step: PercBurnStep, before: PercBurnHoldings, after: PercBurnHoldings, o: { atLeast?: bigint; newAccounts?: number } = {}): string | null {
  const spent = before.lamports - after.lamports;
  if (spent > PERC_BURN_MAX_FEE + BigInt(o.newAccounts ?? 0) * PERC_BURN_ACCOUNT_RENT) return "The transaction would cost the burn wallet more SOL than network fees.";
  if (step.kind === "claim" && step.perc) return after.perc - before.perc === step.units && after.usdc === before.usdc ? null : "The claim would not bring exactly the market's fees.";
  if (step.kind === "claim") return after.usdc - before.usdc === step.units && after.perc === before.perc ? null : "The claim would not bring exactly the market's fees.";
  if (step.kind === "buy") {
    if (before.usdc - after.usdc !== step.units) return "The purchase would not spend exactly the fees.";
    return o.atLeast !== undefined && o.atLeast > 0n && after.perc - before.perc >= o.atLeast ? null : "The purchase would bring less PERC than quoted.";
  }
  return before.perc - after.perc === step.units && after.perc === 0n && after.usdc === before.usdc ? null : "The burn would not remove exactly the PERC held.";
}
