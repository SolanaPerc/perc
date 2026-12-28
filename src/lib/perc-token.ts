import { PERC_SWAP_SLIPPAGE_BPS, type PercSwapQuote } from "./perp-network";
/** Exact-in token swaps bind both mints and the input amount; never accept a weaker minimum. */
export function percTokenQuote(quote: PercSwapQuote | null, input: string, output: string, units: bigint): { expected: bigint; minimum: bigint } | null {
  if (!quote || input === output || units <= 0n || quote.inputMint !== input || quote.outputMint !== output || quote.inAmount !== units.toString() || quote.swapMode !== "ExactIn" || quote.slippageBps !== PERC_SWAP_SLIPPAGE_BPS) return null;
  if (typeof quote.outAmount !== "string" || typeof quote.otherAmountThreshold !== "string" || !/^\d+$/.test(quote.outAmount) || !/^\d+$/.test(quote.otherAmountThreshold)) return null;
  const expected = BigInt(quote.outAmount), minimum = BigInt(quote.otherAmountThreshold);
  return minimum > 0n && minimum <= expected && minimum * 10_000n >= expected * BigInt(10_000 - PERC_SWAP_SLIPPAGE_BPS - 1) ? { expected, minimum } : null;
}
export type PercAccountToken = { mint: string; account: string; program: string; decimals: number; units: string };

/** A selected token must remain resolved; never fall back to the default currency after a failed refresh. */
export const percTokenSelectionMissing = (selected: string, tokens: readonly PercAccountToken[]) => !!selected && !tokens.some((t) => t.account === selected);
