/**
 * Practice trading. Pure. A practice account lives only on the visitor's device and never touches Solana, a wallet
 * or real coins. Prices are the real market prices read from the chain; fills are simulated at that price moved by
 * the pool's usual spread, with the market's own fee and margin rules, so a real fill can differ.
 */
import { percLiquidationPrice, percOrder } from "./perp-trade";

const UNIT = 1_000_000n;
export const PERC_PRACTICE_KEY = "perc-practice-v1", PERC_PRACTICE_HISTORY = 40;
/** Starting practice balances per margin coin, in 6-decimal units. Worth nothing. */
export const PERC_PRACTICE_START: Record<string, bigint> = { USDC: 10_000n * UNIT, PERC: 1_000_000n * UNIT };
export type PercPracticePosition = { market: string; symbol: string; coin: string; long: boolean; size: bigint; entry: bigint };
export type PercPracticeEvent = { at: number; market: string; symbol: string; coin: string; kind: "buy" | "sell" | "liquidated"; size: bigint; price: bigint; fee: bigint; realized: bigint };
export type PercPractice = { balances: Record<string, bigint>; positions: PercPracticePosition[]; history: PercPracticeEvent[] };
export type PercPracticeMarket = { market: string; symbol: string; coin: string; mark: bigint; feeBps: bigint; imBps: bigint; mmBps: bigint; spreadBps: bigint };

export const percPracticeNew = (): PercPractice => ({ balances: { ...PERC_PRACTICE_START }, positions: [], history: [] });
const pnl = (p: { long: boolean; size: bigint; entry: bigint }, price: bigint) => ((p.long ? price - p.entry : p.entry - price) * p.size) / UNIT;
const notional = (size: bigint, price: bigint) => (size * price) / UNIT;
/** The price a simulated order fills at: the market price moved against the trader by the pool's spread. */
export const percPracticeFill = (mark: bigint, long: boolean, spreadBps: bigint) => (long ? (mark * (10_000n + spreadBps) + 9_999n) / 10_000n : (mark * (10_000n - spreadBps)) / 10_000n);

/** One coin's practice account at the given market prices: balance, unrealised result, value, and margin in use. A position whose price was not read counts at its entry. */
export function percPracticeAccount(s: PercPractice, coin: string, marks: Record<string, bigint | undefined>, imBps: Record<string, bigint | undefined> = {}) {
  const balance = s.balances[coin] ?? 0n; let unrealized = 0n, used = 0n;
  for (const p of s.positions) if (p.coin === coin) { const price = marks[p.market] ?? p.entry; unrealized += pnl(p, price); used += (notional(p.size, price) * (imBps[p.market] ?? 10_000n)) / 10_000n; }
  const equity = balance + unrealized;
  return { balance, unrealized, equity, used, free: equity > used ? equity - used : 0n };
}
export type PercPracticeResult = { ok: true; state: PercPractice; event: PercPracticeEvent; cut: boolean } | { ok: false; error: string };
/**
 * Fills a practice order. An order against the open position only reduces it, as on the engine; opening or adding
 * needs the market's opening margin free in the account. Nothing is filled without a price.
 */
export function percPracticeOrder(s: PercPractice, m: PercPracticeMarket, o: { long: boolean; size: bigint; at: number }, marks: Record<string, bigint | undefined> = {}, imBps: Record<string, bigint | undefined> = {}): PercPracticeResult {
  if (o.size <= 0n) return { ok: false, error: "Enter a size above zero." };
  if (m.mark <= 0n) return { ok: false, error: "This market's price was not read, so practice does not fill anything." };
  const held = s.positions.find((p) => p.market === m.market) ?? null, plan = percOrder(o.long, o.size, held ? { long: held.long, size: held.size } : null);
  const price = percPracticeFill(m.mark, o.long, m.spreadBps), fee = (notional(plan.qty, price) * m.feeBps) / 10_000n;
  let balance = s.balances[m.coin] ?? 0n, positions = s.positions, realized = 0n;
  if (plan.reduces && held) {
    realized = pnl({ ...held, size: plan.qty }, price);
    const left = held.size - plan.qty;
    positions = left > 0n ? positions.map((p) => (p === held ? { ...p, size: left } : p)) : positions.filter((p) => p !== held);
    balance += realized - fee;
  } else {
    const account = percPracticeAccount(s, m.coin, { ...marks, [m.market]: m.mark }, { ...imBps, [m.market]: m.imBps }), need = (notional(plan.qty, price) * m.imBps) / 10_000n + fee;
    if (need > account.free) return { ok: false, error: `This order needs ${need / UNIT} ${m.coin} of practice margin and ${account.free / UNIT} is free. Lower the size.` };
    const size = (held?.size ?? 0n) + plan.qty, entry = held ? (held.entry * held.size + price * plan.qty) / size : price;
    positions = held ? positions.map((p) => (p === held ? { ...p, size, entry } : p)) : [...positions, { market: m.market, symbol: m.symbol, coin: m.coin, long: o.long, size, entry }];
    balance -= fee;
  }
  const event: PercPracticeEvent = { at: o.at, market: m.market, symbol: m.symbol, coin: m.coin, kind: o.long ? "buy" : "sell", size: plan.qty, price, fee, realized };
  return { ok: true, cut: plan.cut, event, state: { balances: { ...s.balances, [m.coin]: balance }, positions, history: [event, ...s.history].slice(0, PERC_PRACTICE_HISTORY) } };
}
/** The price at which a practice position would be liquidated, with the coin's whole practice value behind it. An estimate, as on the trade screen. */
export function percPracticeLiquidation(s: PercPractice, p: PercPracticePosition, mark: bigint, mmBps: bigint, marks: Record<string, bigint | undefined> = {}): bigint | null {
  return percLiquidationPrice({ long: p.long, size: p.size, equity: percPracticeAccount(s, p.coin, { ...marks, [p.market]: mark }).equity, mark, mmBps });
}
/**
 * Closes every practice position whose coin's account value has fallen to its liquidation margin at the given
 * prices. A liquidated practice account keeps what is left, never less than zero. The engine's real liquidation also
 * pays a fee to the liquidator, which practice does not model.
 */
export function percPracticeLiquidate(s: PercPractice, markets: readonly PercPracticeMarket[], at: number): PercPractice {
  let state = s;
  const marks = Object.fromEntries(markets.map((m) => [m.market, m.mark]));
  for (const coin of new Set(s.positions.map((p) => p.coin))) {
    const open = state.positions.filter((p) => p.coin === coin);
    if (open.some((p) => !marks[p.market])) continue; // a position without a price is never liquidated on a guess
    const account = percPracticeAccount(state, coin, marks);
    const maintenance = open.reduce((n, p) => n + (notional(p.size, marks[p.market]!) * (markets.find((m) => m.market === p.market)?.mmBps ?? 0n)) / 10_000n, 0n);
    if (account.equity > maintenance) continue;
    const events: PercPracticeEvent[] = open.map((p) => ({ at, market: p.market, symbol: p.symbol, coin, kind: "liquidated", size: p.size, price: marks[p.market]!, fee: 0n, realized: pnl(p, marks[p.market]!) }));
    state = { balances: { ...state.balances, [coin]: account.equity > 0n ? account.equity : 0n }, positions: state.positions.filter((p) => p.coin !== coin), history: [...events, ...state.history].slice(0, PERC_PRACTICE_HISTORY) };
  }
  return state;
}

const big = (v: unknown): bigint | null => { try { return typeof v === "string" && /^-?\d{1,30}$/.test(v) ? BigInt(v) : null; } catch { return null; } };
/** A practice account as text for the device's storage. */
export const percPracticeSave = (s: PercPractice): string => JSON.stringify(s, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v));
/** Reads a saved practice account; anything missing or damaged gives a fresh one. */
export function percPracticeLoad(text: string | null | undefined): PercPractice {
  try {
    const raw = JSON.parse(text ?? "") as { balances?: Record<string, unknown>; positions?: Record<string, unknown>[]; history?: Record<string, unknown>[] };
    const balances: Record<string, bigint> = {};
    for (const coin of Object.keys(PERC_PRACTICE_START)) { const v = big(raw.balances?.[coin]); if (v === null || v < 0n) throw new Error("bad"); balances[coin] = v; }
    const str = (v: unknown) => { if (typeof v !== "string" || v.length > 64) throw new Error("bad"); return v; }, num = (v: unknown) => { const n = big(v); if (n === null) throw new Error("bad"); return n; };
    const positions = (raw.positions ?? []).slice(0, 50).map((p) => { const size = num(p["size"]), entry = num(p["entry"]); if (size <= 0n || entry <= 0n || !(str(p["coin"]) in PERC_PRACTICE_START)) throw new Error("bad"); return { market: str(p["market"]), symbol: str(p["symbol"]), coin: str(p["coin"]), long: p["long"] === true, size, entry }; });
    const history = (raw.history ?? []).slice(0, PERC_PRACTICE_HISTORY).map((e) => { const kind = e["kind"]; if (kind !== "buy" && kind !== "sell" && kind !== "liquidated") throw new Error("bad"); return { at: Number(e["at"]) || 0, market: str(e["market"]), symbol: str(e["symbol"]), coin: str(e["coin"]), kind, size: num(e["size"]), price: num(e["price"]), fee: num(e["fee"]), realized: num(e["realized"]) } as PercPracticeEvent; });
    return { balances, positions, history };
  } catch { return percPracticeNew(); }
}
