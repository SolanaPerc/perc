/**
 * An order as the trader reviewed it. Pure. The review screen shows one intent, and the same intent, with the same
 * size and the same worst price, is what the transaction builder receives; nothing is recomputed between the review
 * and the signature. An intent stops being valid when the wallet, the market, the trader's position or the price it
 * was written against no longer match, and the trader is asked to review again instead of signing something else.
 */
import { percOrder, percWorstPrice, type PercPosition } from "./perp-trade";
import type { PercOrderPreview } from "./perc-preview";
import type { PercTerms } from "./perc-fill";

export type PercIntent = {
  wallet: string; market: string; long: boolean;
  /** What the order asks the pool for, after an order against the trader's own position is cut to it. */
  qty: bigint; reduces: boolean; cut: boolean; closes: boolean;
  /** The market price the review was written against, and the worst price the order accepts. The limit is sent as is. */
  mark: bigint; limit: bigint; slippageBps: number;
  /** The price the pool would have quoted this order when the review was written; null when it could not be worked out. */
  expected?: bigint | null;
  /** The trader's position when the review was written. */
  position: PercPosition | null;
  /** The preview's arithmetic at that market price: estimates, shown as such. */
  value: bigint; fee: bigint; margin: bigint; liquidation: bigint | null; after: PercPosition | null;
};

/** Writes the intent for one side from the preview the trader is looking at. Null when there is nothing to send. */
export function percIntent(o: { wallet: string; market: string; long: boolean; size: bigint; position: PercPosition | null; mark: bigint; slippageBps: number; preview: PercOrderPreview; terms?: PercTerms }): PercIntent | null {
  if (o.size <= 0n || o.mark <= 0n) return null;
  const plan = percOrder(o.long, o.size, o.position);
  if (plan.qty <= 0n || plan.qty !== o.preview.qty) return null;
  return {
    wallet: o.wallet, market: o.market, long: o.long, qty: plan.qty, reduces: plan.reduces, cut: plan.cut, closes: plan.reduces && !!o.position && plan.qty === o.position.size,
    mark: o.mark, limit: o.terms?.limit ?? percWorstPrice(o.mark, o.long, o.slippageBps), slippageBps: o.slippageBps, expected: o.terms?.expected ?? null, position: o.position,
    value: o.preview.value, fee: o.preview.fee, margin: o.preview.margin, liquidation: o.preview.liquidation, after: o.preview.position,
  };
}

const same = (a: PercPosition | null, b: PercPosition | null) => (a === null || b === null ? a === b : a.long === b.long && a.size === b.size);
/**
 * Why a reviewed order must not be signed any more, or null while it still stands. `mark` null means the market was
 * not read. A price that has already passed the reviewed limit is certain to be refused, so it is caught here; a
 * smaller move changes nothing in the order and is left to the limit itself. `expected` is what the pool would quote
 * the order now; without it the stored market price is compared.
 */
export function percIntentProblem(i: PercIntent, now: { wallet: string | null; market: string; mark: bigint | null; expected?: bigint | null; paused: boolean; position: PercPosition | null }): string | null {
  if (!now.wallet) return "The wallet was disconnected. Connect it and review the order again.";
  if (now.wallet !== i.wallet) return "The wallet changed since this review. Review the order again for this wallet.";
  if (now.market !== i.market) return "The market changed since this review. Review the order again.";
  if (now.mark === null || now.mark <= 0n) return "The market could not be read just now, so this review cannot be checked. Wait for a reading and review again.";
  if (now.paused) return "The market’s price is too old, so orders wait. Review again once it updates.";
  if (!same(i.position, now.position)) return "Your position changed since this review, so this order would do something else. Review it again.";
  const price = now.expected ?? now.mark;
  if (i.long ? price > i.limit : price < i.limit) return "The market price has moved past the limit you reviewed, so this order would be refused. Review it again at the new price.";
  return null;
}
