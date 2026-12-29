/**
 * PERC's live trading view of the majors: candles, order book and trades as Hyperliquid's public feed sends them.
 * Pure: no network. Anything unreadable is left out, never filled in. These are reference markets, not PERC markets.
 */
export const PERC_LIVE_HTTP = "https://api.hyperliquid.xyz/info";
export const PERC_LIVE_WS = "wss://api.hyperliquid.xyz/ws";
export const PERC_INTERVALS = [
  { id: "1m", label: "1m", ms: 60_000 }, { id: "5m", label: "5m", ms: 300_000 }, { id: "15m", label: "15m", ms: 900_000 },
  { id: "1h", label: "1H", ms: 3_600_000 }, { id: "4h", label: "4H", ms: 14_400_000 }, { id: "1d", label: "1D", ms: 86_400_000 },
] as const;
export type PercInterval = (typeof PERC_INTERVALS)[number]["id"];
/** How many candles a chart loads at once. */
export const PERC_CANDLE_COUNT = 300;
export const percIntervalMs = (id: PercInterval) => PERC_INTERVALS.find((i) => i.id === id)!.ms;

const num = (v: unknown): number | null => { const n = typeof v === "string" || typeof v === "number" ? Number(v) : NaN; return Number.isFinite(n) ? n : null; };

/** One candle: `time` in seconds, as charts expect. */
export type PercCandle = { time: number; open: number; high: number; low: number; close: number; volume: number };
/** One candle of the feed, or null when it is not a real candle of this coin and interval. */
export function percCandleRead(row: unknown, coin?: string, interval?: string): PercCandle | null {
  const r = row as Record<string, unknown> | null;
  if (!r || typeof r !== "object") return null;
  if ((coin !== undefined && r["s"] !== coin) || (interval !== undefined && r["i"] !== interval)) return null;
  const t = num(r["t"]), o = num(r["o"]), h = num(r["h"]), l = num(r["l"]), c = num(r["c"]), v = num(r["v"]);
  if (t === null || o === null || h === null || l === null || c === null || v === null) return null;
  if (!(o > 0 && c > 0 && l > 0) || h < l || h < Math.max(o, c) || l > Math.min(o, c) || v < 0) return null;
  return { time: Math.floor(t / 1000), open: o, high: h, low: l, close: c, volume: v };
}
/** A history answer as candles, oldest first, one per time. */
export function percCandlesList(raw: unknown, coin?: string, interval?: string): PercCandle[] {
  if (!Array.isArray(raw)) return [];
  const byTime = new Map<number, PercCandle>();
  for (const row of raw) { const c = percCandleRead(row, coin, interval); if (c) byTime.set(c.time, c); }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}
/** Whether a live candle may be drawn after the newest one: the same candle updated, or a later one. Never an older one. */
export const percCandleFollows = (last: PercCandle | undefined, next: PercCandle) => !last || next.time >= last.time;

export type PercLevel = { price: number; size: number; total: number };
export type PercBook = { bids: PercLevel[]; asks: PercLevel[]; spread: number | null; depth: number };
/** The best `rows` levels of each side with running totals. Asks are listed best (lowest) first. */
export function percBookRead(raw: unknown, coin: string, rows = 10): PercBook | null {
  const r = raw as { coin?: unknown; levels?: unknown } | null;
  if (!r || r.coin !== coin || !Array.isArray(r.levels) || r.levels.length !== 2) return null;
  const side = (levels: unknown): PercLevel[] => {
    if (!Array.isArray(levels)) return [];
    const out: PercLevel[] = []; let total = 0;
    for (const level of levels) {
      const price = num((level as { px?: unknown } | null)?.px), size = num((level as { sz?: unknown } | null)?.sz);
      if (price === null || size === null || !(price > 0) || !(size > 0)) continue;
      total += size; out.push({ price, size, total });
      if (out.length === rows) break;
    }
    return out;
  };
  const bids = side(r.levels[0]), asks = side(r.levels[1]);
  if (!bids.length && !asks.length) return null;
  const spread = bids[0] && asks[0] && asks[0].price >= bids[0].price ? asks[0].price - bids[0].price : null;
  return { bids, asks, spread, depth: Math.max(bids[bids.length - 1]?.total ?? 0, asks[asks.length - 1]?.total ?? 0) };
}

export type PercTrade = { id: string; time: number; price: number; size: number; buy: boolean };
/** The feed's trades of this coin, newest first. */
export function percTradesRead(raw: unknown, coin: string): PercTrade[] {
  if (!Array.isArray(raw)) return [];
  const out: PercTrade[] = [];
  for (const row of raw) {
    const r = row as Record<string, unknown> | null;
    if (!r || r["coin"] !== coin || (r["side"] !== "B" && r["side"] !== "A")) continue;
    const price = num(r["px"]), size = num(r["sz"]), time = num(r["time"]);
    if (price === null || size === null || time === null || !(price > 0) || !(size > 0)) continue;
    out.push({ id: `${String(r["tid"] ?? "")}-${time}-${price}-${size}`, time, price, size, buy: r["side"] === "B" });
  }
  return out.sort((a, b) => b.time - a.time);
}
/** New trades in front of the kept ones, without repeats, at most `keep`. */
export function percTradesMerge(kept: PercTrade[], fresh: PercTrade[], keep = 24): PercTrade[] {
  const seen = new Set<string>(), out: PercTrade[] = [];
  for (const t of [...fresh, ...kept].sort((a, b) => b.time - a.time)) { if (seen.has(t.id)) continue; seen.add(t.id); out.push(t); if (out.length === keep) break; }
  return out;
}
/** A size as text: fewer digits for big sizes. */
export const percSize = (size: number) => size.toLocaleString("en-US", { maximumFractionDigits: size >= 1000 ? 0 : size >= 10 ? 2 : 4 });

/** The newest price of one coin as a stream message reports it. */
export type PercTick = { coin: string; price: number; at: number };
/**
 * The newest price in one stream message of one of `coins`: its latest trade, or the midpoint of its best bid and
 * ask, which moves between trades. Anything else, or a crossed or one-sided quote, is null, never a guess.
 */
export function percTickRead(text: string, coins: readonly string[]): PercTick | null {
  let message: { channel?: unknown; data?: unknown };
  try { message = JSON.parse(text) as typeof message; } catch { return null; }
  if (!message) return null;
  if (message.channel === "bbo") {
    const d = message.data as { coin?: unknown; time?: unknown; bbo?: unknown } | null;
    if (!d || typeof d.coin !== "string" || !coins.includes(d.coin) || !Array.isArray(d.bbo)) return null;
    const bid = num((d.bbo[0] as { px?: unknown } | null)?.px), ask = num((d.bbo[1] as { px?: unknown } | null)?.px), at = num(d.time);
    if (bid === null || ask === null || at === null || !(bid > 0) || ask < bid) return null;
    return { coin: d.coin, price: (bid + ask) / 2, at };
  }
  if (message.channel !== "trades" || !Array.isArray(message.data)) return null;
  const coin = (message.data[0] as { coin?: unknown } | null)?.coin;
  if (typeof coin !== "string" || !coins.includes(coin)) return null;
  const newest = percTradesRead(message.data, coin)[0];
  return newest ? { coin, price: newest.price, at: newest.time } : null;
}
