/**
 * Practice: how markets are told apart, the guided first trade, and the worked example of leverage, margin, fees
 * and liquidation. Pure. Nothing here can build, sign or send anything; it only does arithmetic on prices the page read.
 */
import { percLiquidationPrice, percSizeFor } from "./perp-trade";
import type { PercPractice } from "./perc-practice";

const UNIT = 1_000_000n;
const short = (a: string) => (a.length > 9 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a);

export type PercPracticeLabel = { /** The pair, such as "SOL / USDC". */ pair: string; /** The pool's own name and the market's shortened address. */ detail: string; /** Pair, name and address in one line, for a screen reader and for history rows. */ full: string };
/**
 * Two markets can share a ticker and a margin coin (a launcher's SOL market and the shared vault's SOL market), so a
 * pair alone does not say which is meant. Every practice label carries the market's own name, taken from its launch
 * transaction, and its shortened address. A market that is no longer listed keeps its pair and address.
 */
export function percPracticeLabel(m: { market: string; symbol: string; coin: string }, listed: readonly { market: string; name: string }[], pair: (symbol: string, coin: string) => string = (s, c) => `${s} / ${c}`): PercPracticeLabel {
  const name = listed.find((x) => x.market === m.market)?.name.trim() ?? "", p = pair(m.symbol, m.coin), detail = name ? `${name} · ${short(m.market)}` : `no longer listed · ${short(m.market)}`;
  return { pair: p, detail, full: `${p} · ${detail}` };
}

/** The guided first trade. Each step is done by what the practice account shows, never by a click on the guide itself. */
export const PERC_PRACTICE_STEPS = [
  { id: "pick", title: "Pick a market", words: "Each tab is one real market with its real price. Two tabs can share a pair: the name and address under it say which pool is behind it." },
  { id: "size", title: "Choose an amount and leverage", words: "The amount is the margin you put behind the order. Leverage multiplies it into the order’s size: 100 at 3x is an order worth about 300." },
  { id: "open", title: "Press Buy / Long or Sell / Short", words: "Long gains when the price rises, short when it falls. The practice fill is the market price moved against you by the pool’s spread, and the market’s fee comes off your balance." },
  { id: "watch", title: "Watch the result, then close", words: "Your position, its result and its liquidation price follow the real price. Close it, or close half, to turn the open result into balance." },
] as const;
export type PercPracticeStepId = (typeof PERC_PRACTICE_STEPS)[number]["id"];
/** How far the first trade has got: the step to do next, and true once a position has been opened and closed. */
export function percPracticeProgress(s: PercPractice, o: { priced: boolean; sized: boolean }): { next: PercPracticeStepId | null; done: PercPracticeStepId[] } {
  const opened = s.positions.length > 0 || s.history.length > 0;
  // A close is a fill that realised a result or a liquidation; an opening fill realises nothing.
  const closed = s.history.some((e) => e.kind === "liquidated" || e.realized !== 0n) || (s.history.length >= 2 && s.positions.length === 0);
  const done: PercPracticeStepId[] = [];
  if (o.priced || opened) done.push("pick");
  if ((o.priced && o.sized) || opened) done.push("size");
  if (opened) done.push("open");
  if (closed) done.push("watch");
  return { done, next: PERC_PRACTICE_STEPS.find((st) => !done.includes(st.id))?.id ?? null };
}

export type PercLesson = {
  /** The order's size in the traded coin and its value at the market price. */
  size: bigint; value: bigint;
  /** Margin the market's rules lock for it, and whether the amount covers that plus the opening fee. */
  margin: bigint; enough: boolean;
  /** The fee to open, and to open and close at the same price. */
  feeOpen: bigint; feeRound: bigint;
  /** What a 1% price move is worth, either way, and that as a share of the amount in hundredths of a percent. */
  onePercent: bigint; onePercentOfAmountBps: bigint;
  /** The estimated liquidation price with only this amount behind the position, and how far that is from the market price in hundredths of a percent. Null when it cannot be liquidated at any price above zero. */
  liquidation: bigint | null; roomBps: bigint | null;
};
/**
 * One worked example at the market's real price and rules: `amount` behind an order at `leverage`. An estimate with
 * the same arithmetic as the trade screen; a real account also has whatever else is deposited behind the position.
 */
export function percLesson(o: { amount: bigint; leverage: number; long: boolean; mark: bigint; feeBps: bigint; imBps: bigint; mmBps: bigint }): PercLesson | null {
  if (o.amount <= 0n || o.mark <= 0n || o.leverage < 1) return null;
  const size = percSizeFor(o.amount, o.leverage, o.mark);
  if (size <= 0n) return null;
  const value = (size * o.mark) / UNIT, margin = (value * o.imBps) / 10_000n, feeOpen = (value * o.feeBps) / 10_000n;
  const equity = o.amount - feeOpen, liquidation = equity > 0n ? percLiquidationPrice({ long: o.long, size, equity, mark: o.mark, mmBps: o.mmBps }) : null;
  const onePercent = value / 100n;
  return {
    size, value, margin, enough: o.amount >= margin + feeOpen, feeOpen, feeRound: feeOpen * 2n, onePercent, onePercentOfAmountBps: (onePercent * 10_000n) / o.amount,
    liquidation, roomBps: liquidation ? ((o.long ? o.mark - liquidation : liquidation - o.mark) * 10_000n) / o.mark : null,
  };
}
