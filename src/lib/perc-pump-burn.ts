/**
 * The rules of the buy-and-burn of pump.fun creator fees. Pure: no Solana library, no network.
 * Coins launched from PERC name PERC's pump fee wallet as their creator, so pump.fun's creator fees wait for that
 * wallet in SOL. Its runner (`perc-pump-burn.server.ts`) does three things and nothing else: collects those fees into
 * the wallet itself, buys PERC with the SOL above the wallet's reserve, and burns the PERC it holds.
 */
import { PERC_BURN_COIN } from "./perp-fees";

export const PERC_PUMP_SOL = "So11111111111111111111111111111111111111112";
/** SOL the fee wallet always keeps for network fees, in lamports. */
export const PERC_PUMP_RESERVE = 20_000_000n;
/** Fees are collected, and SOL is spent on PERC, only from this much up (0.05 SOL), so network fees are not spent on dust. */
export const PERC_PUMP_MIN_UNITS = 50_000_000n;
/** One purchase spends at most this much (0.5 SOL), so a large collection is bought in parts instead of moving the price past the limit. */
export const PERC_PUMP_MAX_BUY = 500_000_000n;
/** Below this many lamports the runner stops. */
export const PERC_PUMP_MIN_LAMPORTS = 3_000_000n;
export const PERC_PUMP_SLIPPAGE_BPS = 100;
/** A quote that moves the price further than this, pool fees included, is refused. */
export const PERC_PUMP_MAX_IMPACT = 0.1;
/** The most SOL one runner transaction may cost in network fees, in lamports. */
export const PERC_PUMP_MAX_FEE = 60_000n;
/** The deposit Solana keeps for a new token account; paid once for the wallet's PERC account. */
export const PERC_PUMP_ACCOUNT_RENT = 2_039_280n;

export function percPumpProblem(s: { enabled: boolean; real: boolean; lamports: bigint }): string | null {
  if (!s.enabled) return "The pump.fun fee burn is switched off.";
  if (!s.real) return "The pump.fun fee burn only works on mainnet.";
  if (s.lamports < PERC_PUMP_MIN_LAMPORTS) return "The fee wallet does not hold enough SOL for network fees.";
  return null;
}

export type PercPumpStep = { kind: "burn"; units: bigint } | { kind: "buy"; units: bigint } | { kind: "claim"; units: bigint; curve: bigint; pool: bigint };
/**
 * The one thing the runner does next, read from the chain: PERC in the wallet is burned first, then the SOL above the
 * reserve buys PERC (at most `PERC_PUMP_MAX_BUY` at a time), then waiting fees are collected (`curve` before a coin graduates, `pool` after).
 */
export function percPumpNext(s: { lamports: bigint; perc: bigint; curve: bigint; pool: bigint }): PercPumpStep | null {
  if (s.perc > 0n) return { kind: "burn", units: s.perc };
  const spare = s.lamports - PERC_PUMP_RESERVE;
  if (spare >= PERC_PUMP_MIN_UNITS) return { kind: "buy", units: spare > PERC_PUMP_MAX_BUY ? PERC_PUMP_MAX_BUY : spare };
  const curve = s.curve > 0n ? s.curve : 0n, pool = s.pool > 0n ? s.pool : 0n;
  return curve + pool >= PERC_PUMP_MIN_UNITS ? { kind: "claim", units: curve + pool, curve, pool } : null;
}

export type PercPumpQuote = { inputMint?: unknown; outputMint?: unknown; inAmount?: unknown; outAmount?: unknown; otherAmountThreshold?: unknown; swapMode?: unknown; slippageBps?: unknown; priceImpactPct?: unknown };
/** Reads a swap quote for spending exactly `units` lamports of SOL on PERC: what arrives at least, or null when it is not that swap. */
export function percPumpQuoteRead(quote: PercPumpQuote | null | undefined, units: bigint): { expected: bigint; atLeast: bigint } | null {
  if (!quote || quote.inputMint !== PERC_PUMP_SOL || quote.outputMint !== PERC_BURN_COIN || quote.swapMode !== "ExactIn" || quote.slippageBps !== PERC_PUMP_SLIPPAGE_BPS) return null;
  if (quote.inAmount !== units.toString() || typeof quote.outAmount !== "string" || typeof quote.otherAmountThreshold !== "string" || !/^\d+$/.test(quote.outAmount) || !/^\d+$/.test(quote.otherAmountThreshold)) return null;
  const impact = typeof quote.priceImpactPct === "string" || typeof quote.priceImpactPct === "number" ? Number(quote.priceImpactPct) : NaN;
  if (!Number.isFinite(impact) || impact < 0 || impact > PERC_PUMP_MAX_IMPACT) return null;
  const expected = BigInt(quote.outAmount), atLeast = BigInt(quote.otherAmountThreshold);
  if (atLeast <= 0n || atLeast > expected || atLeast * 10_000n < expected * BigInt(10_000 - PERC_PUMP_SLIPPAGE_BPS - 1)) return null;
  return { expected, atLeast };
}

export type PercPumpHoldings = { lamports: bigint; perc: bigint };
/**
 * Whether a rehearsed runner transaction may be sent, from what the fee wallet held before and would hold after.
 * A collection brings the waiting fees less network fees and touches no PERC; a purchase spends at most the SOL it
 * was quoted for plus network fees (and once, a token account's deposit), never dips into the reserve beyond those,
 * and brings at least the quoted PERC; a burn removes exactly the PERC held and costs only network fees.
 */
export function percPumpMoveProblem(step: PercPumpStep, before: PercPumpHoldings, after: PercPumpHoldings, o: { atLeast?: bigint; newAccounts?: number } = {}): string | null {
  const spent = before.lamports - after.lamports;
  if (step.kind === "claim") return after.lamports - before.lamports >= step.units - PERC_PUMP_MAX_FEE && after.perc === before.perc ? null : "The collection would not bring the waiting fees.";
  if (step.kind === "buy") {
    if (spent < step.units || spent > step.units + PERC_PUMP_MAX_FEE + BigInt(o.newAccounts ?? 0) * PERC_PUMP_ACCOUNT_RENT) return "The purchase would not spend exactly the collected fees.";
    return o.atLeast !== undefined && o.atLeast > 0n && after.perc - before.perc >= o.atLeast ? null : "The purchase would bring less PERC than quoted.";
  }
  if (spent > PERC_PUMP_MAX_FEE) return "The burn would cost the fee wallet more SOL than network fees.";
  return before.perc - after.perc === step.units && after.perc === 0n ? null : "The burn would not remove exactly the PERC held.";
}
