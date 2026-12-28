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
/**
 * Wallets the project itself traded with in its published mainnet tests (`scripts/perc-mainnet/*-receipts.json`):
 * the launcher of the project's own markets and the test traders. Activity from any other wallet is counted apart.
 * "Other" means only "not one of these": it is not a claim about who that wallet belongs to.
 */
export const PERC_PROJECT_WALLETS: readonly string[] = [
  "7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB", // launcher of the project's markets
  "9i8o8YLf9anPuCX3EoAtf9xsdo8cCgSZJyysDfcPuYGi", // first-market-receipts: trader
  "48PpXAAxLJSNgBM7KE81NZB4GmLEgT88dxwYJRioKtK5", // first-liquidation-receipts: long
  "EpmJUWLD65QMMVN6ccisBGTJu321j8i4hcXpzbpeGQjw", // first-liquidation-receipts: short
  "8GJfdMtPLoUXM63tmdVL98uWNsA1hHyFYnAZVQ6usvcn", // perc-native-receipts: trader
];
/**
 * A pool's result since launch: what it holds now minus what its owner put in, net of what the owner took out.
 * Null unless every deposit and withdrawal has been read with its amount; a partly read history gives no figure.
 * It is the pool's trading result (spread and traders' losses minus traders' gains), not a yield and not fee income.
 */
export function percPoolResult(p: { balance: bigint | null; deposited: bigint | null; withdrawn: bigint | null; complete: boolean }): bigint | null {
  if (!p.complete || p.balance === null || p.deposited === null || p.withdrawn === null) return null;
  return p.balance - (p.deposited - p.withdrawn);
}
