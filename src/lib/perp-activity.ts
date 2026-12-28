/**
 * PERC's own activity: what a confirmed Solana transaction did on a PERC market, and the board of open positions.
 * Pure: no Solana library, no network. Layouts are the engine's instructions as `perp-trade-tx.ts` builds them,
 * checked against real mainnet transactions in `src/test/perp-activity.test.ts`. A transaction records an order's
 * side and size and the market price the pool was asked at; the exact fill price is not in it, so none is claimed.
 */
import { PERC_PROGRAM } from "./perp-launch";
import { PERC_MATCHER, percReadPortfolio } from "./perp-trade";

type Ix = { programIdIndex: number; accounts: number[]; data: string };
export type PercTxJson = {
  blockTime?: number | null;
  meta: { err: unknown; innerInstructions?: { index: number; instructions: Ix[] }[] | null; loadedAddresses?: { writable?: string[]; readonly?: string[] } | null } | null;
  transaction: { message: { accountKeys: string[]; instructions: Ix[] } };
} | null;
export type PercActivityKind = "buy" | "sell" | "liq_long" | "liq_short" | "liq";
export type PercActivityRow = { idx: number; kind: PercActivityKind; wallet: string | null; account: string | null; qty: bigint | null; price: bigint | null };

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function decode(text: string): Uint8Array | null {
  let n = 0n;
  for (const ch of text) { const i = ALPHABET.indexOf(ch); if (i < 0) return null; n = n * 58n + BigInt(i); }
  const bytes: number[] = [];
  while (n > 0n) { bytes.unshift(Number(n & 255n)); n >>= 8n; }
  for (const ch of text) { if (ch !== "1") break; bytes.unshift(0); }
  return Uint8Array.from(bytes);
}
const u64 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).getBigUint64(at, true);

/**
 * The orders and liquidations of `market` inside one confirmed transaction, in order. A failed transaction did
 * nothing. A takeover closed against the pool in the same transaction is one liquidation, not a liquidation plus a
 * trade; `kind` then names the side of the position that was liquidated.
 */
export function percActivityRead(tx: PercTxJson, market: string): PercActivityRow[] {
  if (!tx || !tx.meta || tx.meta.err) return [];
  const keys = [...tx.transaction.message.accountKeys, ...(tx.meta.loadedAddresses?.writable ?? []), ...(tx.meta.loadedAddresses?.readonly ?? [])];
  const trades: { idx: number; long: boolean; qty: bigint; price: bigint | null; account: string; wallet: string }[] = [];
  const liquidations: { idx: number; account: string; taker: string | null }[] = [];
  tx.transaction.message.instructions.forEach((ins, idx) => {
    if (keys[ins.programIdIndex] !== PERC_PROGRAM) return;
    const d = decode(ins.data), a = ins.accounts.map((k) => keys[k]);
    if (!d || !d.length) return;
    if (d[0] === 23 && d.length === 20 && a[6] === market && a[1] && a[2]) {
      const qty = u64(d, 4);
      if (qty <= 0n) return;
      let price: bigint | null = null;
      for (const inner of tx.meta!.innerInstructions?.find((i) => i.index === idx)?.instructions ?? []) {
        const b = keys[inner.programIdIndex] === PERC_MATCHER ? decode(inner.data) : null;
        if (b && b.length === 80 && u64(b, 64) > 0n) price = u64(b, 64);
      }
      trades.push({ idx, long: d[3] === 1, qty, price, account: a[1], wallet: a[2] });
    } else if (d[0] === 12 && a[1] === market && a[2]) {
      liquidations.push({ idx, account: a[2], taker: d.length === 10 && d[1] === 1 ? a[7] ?? null : null });
    }
  });
  const used = new Set<number>(), rows: PercActivityRow[] = [];
  for (const l of liquidations) {
    const close = l.taker ? trades.find((t) => t.account === l.taker && !used.has(t.idx)) : undefined;
    if (close) { used.add(close.idx); rows.push({ idx: l.idx, kind: close.long ? "liq_short" : "liq_long", wallet: null, account: l.account, qty: close.qty, price: close.price }); }
    else rows.push({ idx: l.idx, kind: "liq", wallet: null, account: l.account, qty: null, price: null });
  }
  for (const t of trades) if (!used.has(t.idx)) rows.push({ idx: t.idx, kind: t.long ? "buy" : "sell", wallet: t.wallet, account: t.account, qty: t.qty, price: t.price });
  return rows.sort((x, y) => x.idx - y.idx);
}

export type PercCashKind = "deposit" | "withdraw" | "fee_claim";
/** `account` is the trading account moved into or out of; for a fee claim it is the market whose fees were paid. */
export type PercCashRow = { idx: number; kind: PercCashKind; wallet: string; account: string; coin: string; units: bigint | null };
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
/**
 * The deposits (engine op 6), withdrawals (op 7) and fee claims (op 21) of exchange `dex` inside one confirmed
 * transaction, in order. The amount is the token transfer the engine made inside that instruction; without one it is
 * the amount the instruction named, and a claim of "everything" with no visible transfer has no amount (never a guess).
 */
export function percCashRead(tx: PercTxJson, dex: string): PercCashRow[] {
  if (!tx || !tx.meta || tx.meta.err) return [];
  const keys = [...tx.transaction.message.accountKeys, ...(tx.meta.loadedAddresses?.writable ?? []), ...(tx.meta.loadedAddresses?.readonly ?? [])];
  const rows: PercCashRow[] = [];
  tx.transaction.message.instructions.forEach((ins, idx) => {
    if (keys[ins.programIdIndex] !== PERC_PROGRAM) return;
    const d = decode(ins.data), a = ins.accounts.map((k) => keys[k]);
    if (!d || d.length !== 9 || a[0] !== dex) return;
    const kind: PercCashKind | null = d[0] === 6 ? "deposit" : d[0] === 7 ? "withdraw" : d[0] === 21 ? "fee_claim" : null;
    if (!kind) return;
    const claim = kind === "fee_claim", wallet = a[2], account = a[1], coin = claim ? a[3] : a[4], vault = claim ? a[4] : a[5];
    if (!wallet || !account || !coin || !vault || a[6] !== TOKEN_PROGRAM) return;
    const moved: bigint[] = [];
    for (const inner of tx.meta!.innerInstructions?.find((i) => i.index === idx)?.instructions ?? []) {
      if (keys[inner.programIdIndex] !== TOKEN_PROGRAM) continue;
      const b = decode(inner.data), from = keys[inner.accounts[0] ?? -1], to = keys[inner.accounts[b?.[0] === 12 ? 2 : 1] ?? -1];
      if (!b || b.length < 9 || (b[0] !== 3 && b[0] !== 12)) continue;
      if (kind === "deposit" ? to === vault : from === vault) moved.push(u64(b, 1));
    }
    const named = u64(d, 1), units = moved.length === 1 ? moved[0]! : moved.length ? null : claim && named === 0n ? null : named;
    rows.push({ idx, kind, wallet, account, coin, units });
  });
  return rows;
}

export type PercBoard = {
  at: string;
  /** Open positions of traders in this market, largest first. Amounts are 6-decimal units as text. */
  positions: { account: string; owner: string; long: boolean; size: string; deposited: string }[];
  /** The market's pool: its money and the position it holds against traders, if any. */
  pool: { capital: string; long: boolean | null; size: string } | null;
  insurance: string; oiLong: string; oiShort: string;
};
/** The board of a market from its exchange's trading accounts. The pool is shown apart, never as a trader. */
export function percBoard(accounts: { address: string; data: Uint8Array }[], market: string, pool: string, m: { insurance: bigint; oiLong: bigint; oiShort: bigint }, at: string): PercBoard {
  const positions: PercBoard["positions"] = [];
  let poolView: PercBoard["pool"] = null;
  for (const a of accounts) {
    const p = percReadPortfolio(a.data);
    if (!p) continue;
    const leg = p.legs.find((l) => l.market === market && l.size > 0n);
    if (a.address === pool) { poolView = { capital: p.capital.toString(), long: leg ? leg.long : null, size: (leg?.size ?? 0n).toString() }; continue; }
    if (leg) positions.push({ account: a.address, owner: p.owner, long: leg.long, size: leg.size.toString(), deposited: (p.capital + p.lockedMargin).toString() });
  }
  positions.sort((x, y) => (BigInt(y.size) > BigInt(x.size) ? 1 : BigInt(y.size) < BigInt(x.size) ? -1 : 0));
  return { at, positions: positions.slice(0, 50), pool: poolView, insurance: m.insurance.toString(), oiLong: m.oiLong.toString(), oiShort: m.oiShort.toString() };
}

export type PercActivity = {
  /** Orders and liquidations, newest first. */
  events: { signature: string; kind: PercActivityKind; wallet: string | null; account: string | null; qty: string | null; price: string | null; at: string }[];
  /** Price readings for the chart, oldest first: the feed price the runner saw, and the market price at each order. */
  points: { time: number; price: string }[];
  board: PercBoard | null;
};
/** Chart points with one value per second, oldest first. */
export function percChartPoints(points: { time: number; price: string }[]): { time: number; value: number }[] {
  const seen = new Map<number, number>();
  for (const p of points) { const v = Number(p.price) / 1e6; if (Number.isFinite(v) && v > 0 && Number.isFinite(p.time)) seen.set(Math.floor(p.time), v); }
  return [...seen.entries()].sort((a, b) => a[0] - b[0]).map(([time, value]) => ({ time, value }));
}

/** A candle built only from recorded readings: first, highest, lowest and last price inside one time bucket. */
export type PercCandle = { time: number; open: number; high: number; low: number; close: number };
/** Groups chart points into candles of `seconds` each, oldest first. A bucket with no reading gets no candle. */
export function percCandles(points: { time: number; value: number }[], seconds: number): PercCandle[] {
  if (!(seconds > 0)) return [];
  const out: PercCandle[] = [];
  for (const p of [...points].sort((a, b) => a.time - b.time)) {
    const time = Math.floor(p.time / seconds) * seconds, last = out[out.length - 1];
    if (last && last.time === time) { last.high = Math.max(last.high, p.value); last.low = Math.min(last.low, p.value); last.close = p.value; }
    else out.push({ time, open: p.value, high: p.value, low: p.value, close: p.value });
  }
  return out;
}

/** At most this many buckets are filled in, so a huge quiet span can never build an unbounded chart. */
const PERC_FILL_MAX = 20_000;
/**
 * Candles of `seconds` each with every bucket between the first and the last present: a bucket with no reading
 * carries the previous close as a flat candle, so the chart's spacing matches real time instead of collapsing the
 * quiet minutes. Nothing is added before the first or after the last reading, and a span wider than
 * `PERC_FILL_MAX` buckets is left exactly as it came.
 */
export function percCandlesFill(candles: PercCandle[], seconds: number): PercCandle[] {
  if (!(seconds > 0) || candles.length < 2) return [...candles];
  const first = candles[0]!.time, last = candles[candles.length - 1]!.time;
  if ((last - first) / seconds > PERC_FILL_MAX) return [...candles];
  const out: PercCandle[] = [];
  for (let t = first, i = 0; t <= last; t += seconds) {
    const c = candles[i];
    if (c && c.time === t) { out.push(c); i += 1; continue; }
    const prev = out[out.length - 1]!;
    out.push({ time: t, open: prev.close, high: prev.close, low: prev.close, close: prev.close });
  }
  return out;
}

/**
 * The same candles with each one opening where the one before it closed, its high and low widened to hold that price.
 * Readings are single prices a minute apart, so a candle built from its own readings alone starts with a gap from the
 * last one; the price did pass from that close to this candle's first reading. Closes are never changed.
 */
export function percCandlesJoin(candles: PercCandle[]): PercCandle[] {
  return candles.map((c, i) => {
    const prev = candles[i - 1];
    return prev ? { time: c.time, open: prev.close, high: Math.max(c.high, prev.close), low: Math.min(c.low, prev.close), close: c.close } : { ...c };
  });
}
