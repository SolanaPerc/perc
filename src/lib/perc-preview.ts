/**
 * The order preview on the trade screen. Pure. Every figure is arithmetic on numbers already read from Solana (the
 * market's stored price, its rules, the pool's order limit, the account's balances) and on the trader's own choices.
 * Nothing here is a fill: the market price and the feed price are references, the pool quotes its own price when the
 * order lands, and a confirmed transaction records the side, the size and the market price the pool was asked at.
 */
import { percMarginFor, percOrder, percWorstPrice, type PercPosition } from "./perp-trade";
import { percAfterOrder } from "./perc-desk";

const UNIT = 1_000_000n;

export type PercFreshness = "fresh" | "paused" | "unread";
/** How current a market's price feed is. A feed that was not read is never called fresh. */
export function percFreshness(o: { read: boolean; age: number | null; paused: boolean }): PercFreshness {
  if (!o.read || o.age === null) return "unread";
  return o.paused ? "paused" : "fresh";
}
export const PERC_FRESHNESS_WORDS: Record<PercFreshness, string> = { fresh: "Fresh", paused: "Too old: orders wait", unread: "Not read" };

export type PercOrderPreview = {
  /** What this order asks the pool for, after an order against the trader's own position is cut to that position. */
  qty: bigint; reduces: boolean; cut: boolean;
  /** The most one order may ask for, from the pool's own rules, and whether this order fits. A reducing order always fits. */
  largest: bigint; fits: boolean;
  /** The order's size at the market price, in the margin coin. A reference, not a fill. */
  value: bigint;
  /** The trade fee at the market price. */
  fee: bigint;
  /** The worst price the order accepts, and the most that limit lets the fill cost beyond the market price. */
  limit: bigint; slippageCost: bigint;
  /** The opening margin the engine locks at least; zero for an order that only reduces. */
  margin: bigint;
  /** The most that stays free to withdraw after an opening order: free balance less the margin and the fee. Null for a reducing order, whose released margin depends on the fill. */
  freeAfter: bigint | null;
  /** The position after the order, and the price at which it would reach the liquidation margin, both at the market price. */
  position: PercPosition | null; liquidation: bigint | null;
  /**
   * What a 1% move of the market price is worth to the position after the order, in the margin coin: a gain when it
   * moves the position's way, the same loss when it moves against it. Zero when the order closes the position.
   */
  onePercent: bigint;
  /** How far the market price is from the estimated liquidation price, in hundredths of a percent of the market price. Null without an estimate. */
  roomBps: bigint | null;
};

/** The preview of one side of an order, or null when there is no size or no market price to work from. */
export function percOrderPreview(o: { long: boolean; size: bigint; position: PercPosition | null; mark: bigint; feeBps: bigint; imBps: bigint; mmBps: bigint; minMargin: bigint; maxFillQty: bigint; free: bigint; locked: bigint; slippageBps: number; /** The order’s worst price from `percOrderTerms`; left out, it is counted from `mark`. */ limit?: bigint }): PercOrderPreview | null {
  if (o.size <= 0n || o.mark <= 0n) return null;
  const plan = percOrder(o.long, o.size, o.position), after = percAfterOrder({ position: o.position, equity: o.free + o.locked, long: o.long, size: o.size, mark: o.mark, feeBps: o.feeBps, mmBps: o.mmBps });
  if (!after) return null;
  const limit = o.limit ?? percWorstPrice(o.mark, o.long, o.slippageBps), gap = limit > o.mark ? limit - o.mark : o.mark - limit;
  const margin = plan.reduces ? 0n : percMarginFor(plan.qty, o.mark, o.imBps, o.minMargin), left = o.free - margin - after.fee;
  return {
    qty: plan.qty, reduces: plan.reduces, cut: plan.cut, largest: o.maxFillQty, fits: plan.reduces || plan.qty <= o.maxFillQty,
    value: (plan.qty * o.mark) / UNIT, fee: after.fee, limit, slippageCost: (plan.qty * gap) / UNIT, margin,
    freeAfter: plan.reduces ? null : left > 0n ? left : 0n, position: after.position, liquidation: after.liquidation,
    onePercent: after.position ? (after.position.size * o.mark) / UNIT / 100n : 0n,
    roomBps: after.liquidation === null ? null : ((after.liquidation > o.mark ? after.liquidation - o.mark : o.mark - after.liquidation) * 10_000n) / o.mark,
  };
}

/** What a confirmed order transaction holds, and what it does not. Shown beside every preview and every trade list. */
export const PERC_FILL_RECORD = "A confirmed order records its side, its size and the market price the pool was asked at. The exact fill price is the pool’s own quote at that moment and is not a field of the transaction.";
/** How money leaves a trading account. Restates what the withdraw screen checks and what the engine refuses. */
export const PERC_WITHDRAW_TERMS = [
  "Only the free balance can be withdrawn. What backs an open position stays until the position is reduced or closed.",
  "A withdrawal is one Solana transaction, rehearsed first and signed by your wallet (or by your PERC account’s key, which the site holds). It pays your own wallet and takes Solana’s confirmation time.",
  "With a position open, the engine prices the account before it lets money out, so it can refuse a withdrawal while the market’s price is too old.",
] as const;
