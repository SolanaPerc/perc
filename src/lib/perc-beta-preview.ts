/**
 * What a typed order would do, and what a position has made, in dollars. Pure and small: the page loads it at once, before
 * any Solana code. An estimate from the last reading; the review shows what Solana's own practice run says.
 */
import type { PercBetaSpec } from "./perc-beta-markets";

/** Where the price would have to go for this account to be liquidated, by the market's own margin rule. Null: no position or no such price. */
export function percBetaTakeoverPrice(position: bigint, equity: bigint, mark: bigint, mmBps: bigint): bigint | null {
  if (position === 0n) return null;
  const size = position < 0n ? -position : position, value = size * mark, money = equity * 1_000_000n;
  const x = position > 0n ? ((value - money) * 10_000n) / (size * (10_000n - mmBps)) : ((value + money) * 10_000n) / (size * (10_000n + mmBps));
  return x > 0n ? x : null;
}

export type PercBetaPreview = {
  /** Contracts, in millionths of the coin, and the price one costs or brings. */
  qty: bigint; price: bigint;
  /** The market's fee, taken only from what the order opens, and the fee together with the pool's distance from the market's price: what the order costs at once. */
  fee: bigint; cost: bigint;
  /** The position afterwards: long is plus. The rest is null without money in the account. */
  position: bigint; leverageTenths: number | null; liquidation: bigint | null;
};
/**
 * How much of an order opens or enlarges a position. The engine takes its fee from this part alone and nothing from what closes
 * (measured on the compiled programs of every version in `perc-engine-table.ts`). `was`: the position before, long is plus.
 */
export function percBetaOpened(was: bigint, buys: boolean, qty: bigint): bigint {
  const against = buys ? -was : was;
  return against <= 0n ? qty : qty > against ? qty - against : 0n;
}
/** The market's fee for that part, at the market's price, rounded up as the engine does. */
export const percBetaFee = (opened: bigint, mark: bigint, feeBps: bigint): bigint => ((opened * mark * feeBps) / 1_000_000n + 9_999n) / 10_000n;
type Seen = { mark: bigint; asks: bigint; pays: bigint; account: { equity: bigint; position: { long: boolean; size: bigint } | null } | null };
/** Null: there is no price, or nothing is typed. */
export function percBetaPreview(spec: PercBetaSpec, p: Seen, buys: boolean, dollars: bigint): PercBetaPreview | null {
  const m = spec.terms.market, price = buys ? p.asks : p.pays;
  if (dollars <= 0n || p.mark <= 0n || price <= 0n) return null;
  const qty = (dollars * 1_000_000n) / p.mark, away = price > p.mark ? price - p.mark : p.mark - price;
  if (qty === 0n) return null;
  const was = p.account?.position ?? null, before = was ? (was.long ? was.size : -was.size) : 0n, fee = percBetaFee(percBetaOpened(before, buys, qty), p.mark, BigInt(m.tradeFeeBps)), cost = fee + (qty * away + 999_999n) / 1_000_000n;
  const position = before + (buys ? qty : -qty), size = position < 0n ? -position : position;
  const money = p.account ? p.account.equity - cost : 0n;
  return { qty, price, fee, cost, position, leverageTenths: money > 0n && size > 0n ? Math.ceil(Number((size * p.mark) / (money * 1000n)) / 100) : null, liquidation: money > 0n ? percBetaTakeoverPrice(position, money, p.mark, BigInt(m.mmBps)) : null };
}

/** What a position has made since it was opened, at the market's price: plus is a gain. The fee and the pool's distance of a close are not in it. */
export const percBetaResult = (long: boolean, size: bigint, entry: bigint, price: bigint): bigint => ((long ? price - entry : entry - price) * size) / 1_000_000n;
/** Dollars with their sign. A loss rounds away from zero and a gain down, so neither looks better than it is. */
export function percBetaSignedUsd(units: bigint): string {
  const cents = units < 0n ? (-units + 9_999n) / 10_000n : units / 10_000n, whole = (cents / 100n).toString().replace(/\B(?=(\d{3})+$)/g, ",");
  return `${cents === 0n ? "" : units < 0n ? "\u2212" : "+"}$${whole}.${(cents % 100n).toString().padStart(2, "0")}`;
}
