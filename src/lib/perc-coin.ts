/**
 * The PERC coin's own market: candles, trades and totals of its Raydium pool as a public data service sends
 * them. Pure: no network. Anything unreadable is left out, never filled in. This is the coin, not a perpetual market:
 * nothing here is traded through PERC's engine.
 */
import type { PercCandle, PercInterval } from "./perp-live";

/** Public brand identity only; never used as the engine, the margin coin or a payment target. */
export const PERC_COIN_ADDRESS = "2egvfkeDNvEShcRkRCyWitcm7eR5pRxJaarHyyXRperc";
/** The coin's pool against SOL on Raydium, read on Solana 27 Dec 2026. */
export const PERC_COIN_POOL = "53croVXNrGUCW9JpnMPHnrREHr5eCsduJShM7U7m7FZv";
const API = `https://api.geckoterminal.com/api/v2/networks/solana/pools/${PERC_COIN_POOL}`;
const FRAMES: Record<PercInterval, [string, number]> = { "1m": ["minute", 1], "5m": ["minute", 5], "15m": ["minute", 15], "1h": ["hour", 1], "4h": ["hour", 4], "1d": ["day", 1] };
export const percCoinCandlesUrl = (interval: PercInterval) => `${API}/ohlcv/${FRAMES[interval][0]}?aggregate=${FRAMES[interval][1]}&limit=300&currency=usd`;
export const PERC_COIN_TRADES_URL = `${API}/trades`, PERC_COIN_STATS_URL = API;

const num = (v: unknown): number | null => { const n = typeof v === "string" || typeof v === "number" ? Number(v) : NaN; return Number.isFinite(n) ? n : null; };
const attributes = (raw: unknown): Record<string, unknown> | null => { const a = (raw as { data?: { attributes?: unknown } } | null)?.data?.attributes; return a && typeof a === "object" ? (a as Record<string, unknown>) : null; };

/** A candle answer as candles in dollars, oldest first, one per time. Rows that are not real candles are dropped. */
export function percCoinCandles(raw: unknown): PercCandle[] {
  const rows = attributes(raw)?.["ohlcv_list"];
  if (!Array.isArray(rows)) return [];
  const byTime = new Map<number, PercCandle>();
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const [t, o, h, l, c, v] = row.map(num);
    if (t == null || o == null || h == null || l == null || c == null || v == null) continue;
    if (!(o > 0 && c > 0 && l > 0) || h < Math.max(o, c) || l > Math.min(o, c) || v < 0 || !Number.isInteger(t)) continue;
    byTime.set(t, { time: t, open: o, high: h, low: l, close: c, volume: v });
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

export type PercCoinTrade = { id: string; time: number; buy: boolean; price: number; usd: number; tx: string };
/** The pool's latest trades of the coin, newest first. A trade that does not name the coin is dropped. */
export function percCoinTrades(raw: unknown, coin: string = PERC_COIN_ADDRESS): PercCoinTrade[] {
  const rows = (raw as { data?: unknown } | null)?.data;
  if (!Array.isArray(rows)) return [];
  const out: PercCoinTrade[] = [];
  for (const row of rows) {
    const a = (row as { attributes?: Record<string, unknown> } | null)?.attributes, id = (row as { id?: unknown } | null)?.id;
    if (!a || typeof id !== "string" || typeof a["tx_hash"] !== "string") continue;
    const buy = a["kind"] === "buy" && a["to_token_address"] === coin, sell = a["kind"] === "sell" && a["from_token_address"] === coin;
    if (!buy && !sell) continue;
    const price = num(buy ? a["price_to_in_usd"] : a["price_from_in_usd"]), usd = num(a["volume_in_usd"]), time = typeof a["block_timestamp"] === "string" ? Date.parse(a["block_timestamp"]) : NaN;
    if (price === null || usd === null || !(price > 0) || usd < 0 || !Number.isFinite(time)) continue;
    out.push({ id, time, buy, price, usd, tx: a["tx_hash"] });
  }
  return out.sort((x, y) => y.time - x.time);
}

export type PercCoinStats = { price: number; change24h: number | null; volume24h: number | null; value: number | null; /** Dollars per SOL as the source prices the pool's other side; null when unread. */ solUsd: number | null };
/** The pool's price and 24-hour totals, or null when the answer is not this pool. `change24h` is a fraction. */
export function percCoinStats(raw: unknown, pool: string = PERC_COIN_POOL): PercCoinStats | null {
  const a = attributes(raw), price = num(a?.["base_token_price_usd"]);
  if (!a || a["address"] !== pool || price === null || !(price > 0)) return null;
  const change = num((a["price_change_percentage"] as Record<string, unknown> | undefined)?.["h24"]), volume = num((a["volume_usd"] as Record<string, unknown> | undefined)?.["h24"]), value = num(a["fdv_usd"]);
  const sol = num(a["quote_token_price_usd"]);
  return { price, change24h: change === null ? null : change / 100, volume24h: volume !== null && volume >= 0 ? volume : null, value: value !== null && value > 0 ? value : null, solUsd: sol !== null && sol > 0 ? sol : null };
}
/** A small price with four meaningful digits, such as 0.00009153. */
export const percCoinPrice = (v: number) => (v >= 1 ? v.toLocaleString("en-US", { maximumFractionDigits: 4 }) : v.toFixed(Math.min(12, Math.max(2, 3 - Math.floor(Math.log10(v))))));

/**
 * The newest candle carried forward by real trades that came after it, oldest trade first: a trade inside the
 * candle's span moves its close, high and low; a trade past it opens the next candle at the last close. Trades from
 * before the candle are ignored. Returns the candles that changed, oldest first. The trade's dollar value is added
 * to the volume only for candles this opens, since the source's own candle already counts what it has seen.
 */
export function percCoinWithTrades(last: PercCandle, trades: PercCoinTrade[], spanSeconds: number): PercCandle[] {
  const changed = new Map<number, PercCandle>(), opened = new Set<number>();
  let current = last;
  for (const t of [...trades].sort((a, b) => a.time - b.time)) {
    const second = Math.floor(t.time / 1000);
    if (second < current.time || !(t.price > 0)) continue;
    if (second >= current.time + spanSeconds) {
      const time = second - (second % spanSeconds);
      current = { time, open: current.close, high: Math.max(current.close, t.price), low: Math.min(current.close, t.price), close: t.price, volume: t.usd };
      opened.add(time);
    } else {
      current = { ...current, close: t.price, high: Math.max(current.high, t.price), low: Math.min(current.low, t.price), volume: opened.has(current.time) ? current.volume + t.usd : current.volume };
    }
    changed.set(current.time, current);
  }
  return [...changed.values()].sort((a, b) => a.time - b.time);
}

// ---------------------------------------------------------------- trades straight from Solana
export const PERC_COIN_SOL = "So11111111111111111111111111111111111111112";
const SWAP_EVENT = [0x40, 0xc6, 0xcd, 0xe8, 0x26, 0x08, 0x71, 0xe2];
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes: Uint8Array): string {
  let n = 0n; for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = ""; while (n > 0n) { out = ALPHABET[Number(n % 58n)]! + out; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; out = "1" + out; }
  return out;
}
export type PercCoinSwap = { buy: boolean; lamports: string; units: string };
/**
 * One swap of the coin's pool, read from the event Raydium's pool program writes into a transaction's log (170
 * bytes: pool, the two vault balances before, amount in, amount out, two transfer fees, a flag, the two mints, two
 * fees, a flag; layout checked against real trades in `src/test/perc-coin.test.ts`). Null for anything else: another
 * pool, another pairing, a zero amount. `lamports` is the SOL side and `units` the coin side, as whole base units.
 */
export function percCoinSwapRead(bytes: Uint8Array, pool: string = PERC_COIN_POOL, coin: string = PERC_COIN_ADDRESS): PercCoinSwap | null {
  if (bytes.length !== 170 || SWAP_EVENT.some((b, i) => bytes[i] !== b) || base58(bytes.subarray(8, 40)) !== pool) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), amountIn = v.getBigUint64(56, true), amountOut = v.getBigUint64(64, true);
  const mintIn = base58(bytes.subarray(89, 121)), mintOut = base58(bytes.subarray(121, 153));
  if (amountIn <= 0n || amountOut <= 0n) return null;
  if (mintIn === PERC_COIN_SOL && mintOut === coin) return { buy: true, lamports: amountIn.toString(), units: amountOut.toString() };
  if (mintIn === coin && mintOut === PERC_COIN_SOL) return { buy: false, lamports: amountOut.toString(), units: amountIn.toString() };
  return null;
}
/** The pool's swaps inside one transaction's log lines, in order. */
export function percCoinSwapsInLogs(logs: unknown, decode: (base64: string) => Uint8Array): PercCoinSwap[] {
  if (!Array.isArray(logs)) return [];
  const out: PercCoinSwap[] = [];
  for (const line of logs) {
    if (typeof line !== "string" || !line.startsWith("Program data: ")) continue;
    let bytes: Uint8Array; try { bytes = decode(line.slice(14)); } catch { continue; }
    const swap = percCoinSwapRead(bytes);
    if (swap) out.push(swap);
  }
  return out;
}
/** A streamed swap as a trade priced in dollars, or null when the message is not one or the SOL price is unknown. The coin has 6 decimals and SOL 9. */
export function percCoinStreamTrade(raw: unknown, solUsd: number | null, now: number): PercCoinTrade | null {
  const r = raw as { sig?: unknown; i?: unknown; buy?: unknown; lamports?: unknown; units?: unknown } | null;
  if (!r || typeof r.sig !== "string" || typeof r.buy !== "boolean" || typeof r.lamports !== "string" || typeof r.units !== "string" || !/^\d+$/.test(r.lamports) || !/^\d+$/.test(r.units) || !solUsd) return null;
  const sol = Number(r.lamports) / 1e9, coins = Number(r.units) / 1e6;
  if (!(sol > 0) || !(coins > 0)) return null;
  return { id: `${r.sig}:${typeof r.i === "number" ? r.i : 0}`, time: now, buy: r.buy, price: (sol / coins) * solUsd, usd: sol * solUsd, tx: r.sig };
}

const GECKO = "https://api.geckoterminal.com/api/v2/networks/solana";
/** Where one coin's pools, one pool's candles and several coins' values are asked for. */
export const percCoinPoolsUrl = (mint: string) => `${GECKO}/tokens/${mint}/pools?page=1`;
export const percPoolCandlesUrl = (pool: string, interval: PercInterval, older?: { before: number; limit: number }) => `${GECKO}/pools/${pool}/ohlcv/${FRAMES[interval][0]}?aggregate=${FRAMES[interval][1]}&limit=${older?.limit ?? 300}&currency=usd${older ? `&before_timestamp=${older.before}` : ""}`;
export const percCoinValuesUrl = (mints: readonly string[]) => `${GECKO}/tokens/multi/${mints.slice(0, 30).join(",")}`;
export type PercCoinPool = PercCoinStats & { pool: string; /** When the pool was opened, in seconds; null when the source does not say. */ born: number | null };
/** The first listed pool in which this coin is the priced side, with its price and totals; null when none is. */
export function percCoinTopPool(raw: unknown, mint: string): PercCoinPool | null {
  const rows = (raw as { data?: unknown } | null)?.data;
  if (!Array.isArray(rows)) return null;
  for (const row of rows) {
    const a = (row as { attributes?: Record<string, unknown> } | null)?.attributes, base = (row as { relationships?: { base_token?: { data?: { id?: unknown } } } } | null)?.relationships?.base_token?.data?.id;
    const pool = a?.["address"];
    if (!a || typeof pool !== "string" || base !== `solana_${mint}`) continue;
    const stats = percCoinStats({ data: { attributes: a } }, pool);
    if (stats) return { ...stats, pool, born: Math.floor(Date.parse(String(a["pool_created_at"])) / 1000) || null };
  }
  return null;
}
/** Each coin's value of all coins in dollars, for the coins the answer really prices. */
export function percCoinValues(raw: unknown): Record<string, number> {
  const rows = (raw as { data?: unknown } | null)?.data, out: Record<string, number> = {};
  if (!Array.isArray(rows)) return out;
  for (const row of rows) {
    const a = (row as { attributes?: Record<string, unknown> } | null)?.attributes, mint = a?.["address"], value = num(a?.["fdv_usd"]);
    if (typeof mint === "string" && value !== null && value > 0) out[mint] = value;
  }
  return out;
}
/** How long ago a time was, as "5m", "3h" or "12d"; empty when the time is unreadable or in the future. */
export function percAgo(iso: string, now: number): string {
  const s = Math.floor((now - Date.parse(iso)) / 1000);
  if (!Number.isFinite(s) || s < 0) return "";
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
}
