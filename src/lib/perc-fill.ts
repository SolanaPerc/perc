/**
 * What the pool will quote an order inside that order's own transaction, and the worst price the order accepts. Pure.
 * An order brings the feed price into the market first (in full while nobody holds a position, otherwise by the
 * market's own largest step) and the pool then quotes from the worse of the two prices plus its spread. The market
 * price stored on Solana only moves when somebody trades, so it is no measure for a first order. Restates the
 * deployed price link and pool programs for a Pyth-priced market; checked against them in `perc-fill.test.ts`.
 */
import { PERC_AMM_CTX_SIZE, percReadFeed, percReadMarket, percReadPoolRules, percWorstPrice, type PercPosition } from "./perp-trade";

const BPS = 10_000n;
const up = (a: bigint, b: bigint) => (a + b - 1n) / b, least = (a: bigint, b: bigint) => (a < b ? a : b), most = (a: bigint, b: bigint) => (a > b ? a : b);

export type PercPricing = {
  mark: bigint; feed: bigint; conf: bigint;
  /** Nobody holds a position: an update takes the feed price over in full. */
  empty: boolean;
  /** The largest step of one update, and how far from the market price the pool may fill, in hundredths of a percent. */
  stepBps: bigint; bandBps: bigint;
  feeBps: bigint; baseBps: bigint; reduceBps: bigint; skewBps: bigint; impactBps: bigint; confBps: bigint; maxInv: bigint; maxFill: bigint;
};
/** Everything that decides the pool's quote, from the market, pool-rules and Pyth price accounts. Null when one is unread or the pool quotes by rules not restated here. */
export function percReadPricing(market: Uint8Array | null | undefined, rules: Uint8Array | null | undefined, feed: Uint8Array | null | undefined): PercPricing | null {
  const m = percReadMarket(market), price = percReadFeed(feed);
  if (!m || !price || !market || !feed || !rules || rules.length !== PERC_AMM_CTX_SIZE || !percReadPoolRules(rules)) return null;
  const at = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength), mv = at(market), rv = at(rules), n = (o: number) => rv.getBigUint64(o, true);
  // Cross-market, volatility, order-flow and lag surcharges: off in every pool this site opens.
  if ([170, 172, 174, 264, 266, 268].some((o) => rv.getUint16(o, true) !== 0) || rules[384] !== 1) return null;
  const raw = at(feed).getBigUint64(81, true), places = -at(feed).getInt32(89, true);
  return {
    mark: m.mark, feed: price.price, conf: places > 6 ? up(raw, 10n ** BigInt(places - 6)) : raw * 10n ** BigInt(6 - places),
    empty: [208, 216, 224, 232].every((o) => mv.getBigUint64(o, true) === 0n), stepBps: mv.getBigUint64(160, true), bandBps: m.imBps - m.mmBps,
    feeBps: BigInt(rv.getUint16(384 + 4, true)), baseBps: n(144), reduceBps: n(152), skewBps: n(160), impactBps: n(240), confBps: n(248), maxInv: n(384 + 8), maxFill: n(384 + 16),
  };
}

type Order = { long: boolean; qty: bigint; /** The pool's own position on this market. */ pool: PercPosition | null };
/** The pool's quote for an order while the market price is `mark`. */
export function percQuoteAt(p: PercPricing, mark: bigint, o: Order): bigint {
  const inv = o.pool?.size ?? 0n, reduces = inv > 0n && o.pool!.long === o.long, pad = up(p.conf * p.confBps, BPS);
  const worse = o.long ? most(mark, p.feed) + pad : most(least(mark, p.feed) - pad, 1n);
  const skew = p.maxInv > 0n ? (least(inv, p.maxInv) * p.skewBps) / p.maxInv : 0n, fill = least(o.qty, p.maxFill);
  const edge = reduces ? p.reduceBps - skew : p.baseBps + skew + (p.maxInv > 0n ? ((inv + fill) * p.impactBps) / p.maxInv : 0n) + p.feeBps;
  const gap = edge >= 0n ? up(worse * edge, BPS) : -((worse * -edge) / BPS);
  return o.long ? worse + gap : most(worse - gap, 1n);
}
/** The market price after the update inside the order. */
export function percMarkAfter(p: PercPricing): bigint {
  const step = p.empty ? most(p.feed, p.mark) : (p.mark * p.stepBps) / BPS;
  return p.feed > p.mark ? least(p.feed, p.mark + step) : most(p.feed, p.mark - step);
}

export type PercTerms = {
  /** The worst price the order accepts. */
  limit: bigint;
  /** The price the pool would quote it now, inside its own transaction; null when that could not be worked out. */
  expected: bigint | null;
  /** The market price is still so far behind the feed that this order would be refused: the price has to be updated first. */
  behind: boolean;
};
/**
 * An opening order's slippage counts from the feed price plus the pool's spread. A closing order's counts from the
 * price it will really fill at, and it never accepts less than the older rule (counted from the stored market price)
 * did, so an exit is never harder. Without `p` the older rule is all there is.
 */
export function percOrderTerms(p: PercPricing | null | undefined, o: Order & { reduces: boolean; mark: bigint; slippageBps: number }): PercTerms {
  const older = percWorstPrice(o.mark, o.long, o.slippageBps);
  if (!p) return { limit: older, expected: null, behind: false };
  const mark = percMarkAfter(p), expected = percQuoteAt(p, mark, o), own = percWorstPrice(o.reduces ? expected : percQuoteAt(p, p.feed, o), o.long, o.slippageBps);
  const limit = o.reduces ? (o.long ? most(own, older) : least(own, older)) : own, band = (mark * p.bandBps) / BPS;
  return { limit, expected, behind: o.long ? expected > limit || expected > mark + band : expected < limit || expected < mark - band };
}
/** Why such an order has to wait, and what helps. */
export function percBehindWords(p: PercPricing): string {
  const gap = p.feed > p.mark ? p.feed - p.mark : p.mark - p.feed, pct = (v: bigint) => `${Number(v) / 100}%`;
  return `The market’s own price is ${pct((gap * BPS) / p.feed)} ${p.feed > p.mark ? "below" : "above"} the live price feed. One update moves it by up to ${pct(p.stepBps)}.`;
}
