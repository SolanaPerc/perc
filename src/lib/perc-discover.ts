/**
 * Finding markets and coins, price-feed status and a position's entry, for PERC's lists and the positions page.
 * Pure: no network. Nothing here invents a number: a feed that was not read has no status, and an entry price is given
 * only when the wallet's saved orders add up to exactly the position Solana shows.
 */
/** "onorder": a price account PERC writes inside each order's own transaction, so its age between orders stops nothing. */
export type PercFeedState = "live" | "stale" | "unread" | "onorder";
/** A feed's status from its age: `limit` is the oldest price the engine accepts (seconds for Pyth, slots for PERC's own price account). */
export function percFeedState(age: number | null, limit: number, postedWithOrder = false): PercFeedState {
  return age === null ? "unread" : age > limit ? (postedWithOrder ? "onorder" : "stale") : "live";
}
const span = (seconds: number) => (seconds < 120 ? `${seconds} seconds` : seconds < 7200 ? `${Math.round(seconds / 60)} minutes` : seconds < 172_800 ? `${Math.round(seconds / 3600)} hours` : `${Math.round(seconds / 86_400)} days`);
/** What a feed's status means for a visitor, in one sentence. */
export function percFeedSay(symbol: string, state: PercFeedState, age: number | null, slots = false): string {
  if (state === "unread") return `The ${symbol} price could not be read from Solana just now. Nothing is assumed about it.`;
  if (state === "live") return slots ? `${symbol} price posted ${age} slots ago. Trading is open.` : `${symbol} price updated ${span(age ?? 0)} ago. Launching and trading are open.`;
  if (state === "onorder") return `The last ${symbol} price post is ${age} slots old. Each order posts a fresh one in its own transaction, so trading is open.`;
  return slots ? `The last ${symbol} price post is ${age} slots old. Orders wait for a fresh post; deposits and positions are untouched.` : `The ${symbol} price last updated ${span(age ?? 0)} ago. Launching and trading ${symbol} wait until it updates; deposits and positions are untouched.`;
}

/** What one dollar of a number market's price stands for, by the feed's own key. A test compares the hundred with each feed's fixed unit. */
export const PERC_METRIC_SCALE = {
  holders: "$1 is 100 holders", volume: "$1 is $100 of daily volume; the number starts at 100", profit: "$1 is $100 of traders’ result; the number starts at 100,000",
} as const;

export type PercFindMarket = { market: string; name: string; symbol: string; coin: string; underlying?: string | null; tradable: boolean };
/** Markets matching the typed text (ticker, name or an address), the native coin and "tradable only", in their given order. */
export function percFindMarkets<M extends PercFindMarket>(markets: readonly M[], f: { text?: string; coin?: string | null; tradable?: boolean }): M[] {
  const q = (f.text ?? "").trim().toLowerCase();
  return markets.filter((m) => (!f.coin || m.coin === f.coin) && (!f.tradable || m.tradable) && (!q || m.symbol.toLowerCase().includes(q) || m.name.toLowerCase().includes(q) || m.market.toLowerCase() === q || (m.underlying ?? "").toLowerCase() === q));
}
export type PercMarketSort = "traded" | "pool" | "name";
/**
 * Markets in the chosen order: most confirmed trades in the last day, biggest pool, or by ticker. Pools are compared
 * only inside one native coin (a USDC pool and a PERC pool are different money), USDC first; a market with no reading
 * sorts last. Ties keep the order they came in.
 */
export function percSortMarkets<M extends { market: string; symbol: string; coin: string }>(markets: readonly M[], by: PercMarketSort, read: { trades: (market: string) => number | null; pool: (market: string) => bigint | null; coinRank: (coin: string) => number }): M[] {
  const at = new Map(markets.map((m, i) => [m.market, i] as const)), keep = (a: M, b: M) => at.get(a.market)! - at.get(b.market)!;
  return [...markets].sort((a, b) => {
    if (by === "name") return a.symbol.localeCompare(b.symbol) || keep(a, b);
    if (by === "traded") return (read.trades(b.market) ?? -1) - (read.trades(a.market) ?? -1) || keep(a, b);
    const rank = read.coinRank(a.coin) - read.coinRank(b.coin);
    if (rank) return rank;
    const pa = read.pool(a.market), pb = read.pool(b.market);
    return pa === pb ? keep(a, b) : pa === null ? 1 : pb === null ? -1 : pa > pb ? -1 : pa < pb ? 1 : keep(a, b);
  });
}
export type PercFindCoin = { mint: string; name: string; symbol: string; venue: "pump" | "meteora" };
/** Stable discovery ordering from verified launch timestamps, never guessed market value. */
export function percSortCoins<C extends PercFindCoin & { confirmedAt: string }>(coins: readonly C[], sort: "newest" | "oldest" | "symbol"): C[] {
  return [...coins].sort((a, b) => sort === "symbol" ? a.symbol.localeCompare(b.symbol) || a.mint.localeCompare(b.mint) : (sort === "newest" ? b.confirmedAt.localeCompare(a.confirmedAt) : a.confirmedAt.localeCompare(b.confirmedAt)) || a.mint.localeCompare(b.mint));
}
/** Coins matching the typed text (ticker with or without $, name, or the exact address) and the venue. */
export function percFindCoins<C extends PercFindCoin>(coins: readonly C[], f: { text?: string; venue?: "pump" | "meteora" | null }): C[] {
  const q = (f.text ?? "").trim().toLowerCase().replace(/^\$/, "");
  return coins.filter((c) => (!f.venue || c.venue === f.venue) && (!q || c.symbol.toLowerCase().includes(q) || c.name.toLowerCase().includes(q) || c.mint.toLowerCase() === q));
}

export type PercSavedOrder = { long: boolean; qty: bigint; price: bigint };
/**
 * The average price a position was opened at, from the wallet's confirmed orders on the market, oldest first: buying
 * more averages in, selling part keeps the average, crossing to the other side starts again at that order's price.
 * Null unless the orders end at exactly the side and size Solana shows, so a missing order or a liquidation gives no
 * entry rather than a wrong one. The prices are the market price each order was sent at, not exact fills.
 */
export function percEntry(orders: readonly PercSavedOrder[], position: { long: boolean; size: bigint }): bigint | null {
  let size = 0n, cost = 0n; // signed size in units; cost = |size| * average price
  for (const o of orders) {
    if (o.qty <= 0n || o.price <= 0n) return null;
    const step = o.long ? o.qty : -o.qty;
    if (size === 0n || (size > 0n) === (step > 0n)) { size += step; cost += o.qty * o.price; continue; }
    const held = size > 0n ? size : -size;
    if (o.qty < held) { cost -= (cost * o.qty) / held; size += step; }
    else if (o.qty === held) { size = 0n; cost = 0n; }
    else { const over = o.qty - held; size = step > 0n ? over : -over; cost = over * o.price; }
  }
  const held = size > 0n ? size : -size;
  if (held === 0n || held !== position.size || (size > 0n) !== position.long) return null;
  return cost / held;
}
/** Profit or loss at `mark` of a position opened at `entry`, in the price's units (6 decimals of a dollar per whole unit of size). */
export const percPnl = (p: { long: boolean; size: bigint; entry: bigint; mark: bigint }): bigint => ((p.long ? p.mark - p.entry : p.entry - p.mark) * p.size) / 1_000_000n;
