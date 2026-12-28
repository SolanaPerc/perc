import { percDecimalUnits, type PercMarket, type PercPool } from "./perc-sdk";

/** Exact currency buckets; a single missing pool reading makes that currency total unavailable. */
export function percPoolTotals(pools: PercPool[]) {
  const buckets = new Map<string, { currency: string; mint: string; pools: number; balance: bigint | null; capital: bigint | null; locked: bigint | null }>();
  for (const pool of pools) {
    const old = buckets.get(pool.currency.mint) ?? { currency: pool.currency.name ?? pool.currency.mint, mint: pool.currency.mint, pools: 0, balance: 0n, capital: 0n, locked: 0n };
    const sum = (a: bigint | null, b: string | null) => a === null || b === null ? null : a + percDecimalUnits(b);
    buckets.set(pool.currency.mint, { ...old, pools: old.pools + 1, balance: sum(old.balance, pool.balance), capital: sum(old.capital, pool.capital), locked: sum(old.locked, pool.lockedMargin) });
  }
  return [...buckets.values()];
}
export function percMarketHealth(markets: PercMarket[]) {
  return { fresh: markets.filter((m) => m.priceFeed?.state === "fresh").length, stale: markets.filter((m) => m.priceFeed?.state === "stale").length, unread: markets.filter((m) => !m.priceFeed || m.priceFeed.state === "unread").length };
}