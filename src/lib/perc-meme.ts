/**
 * PERC markets on coins without an oracle (pump.fun-type coins): pure constants and byte layouts for PERC's own price
 * accounts (`programs/perc-feed`). One site-held poster key writes each coin's price; the engine reads it as its
 * "Custom FEED" format. Nothing here signs or sends.
 */
import { PERC_AMM } from "./perp-trade";

/** The price-account program and its only writer; both keys derive from the sealed mainnet seed, public addresses only. */
export const PERC_FEED_PROGRAM = "83RJbxVc5AViAdedES6B3njfScLHN9WJzHZeBQLYiYMh";
export const PERC_FEED_POSTER = "Bi93Z9NYnbF4pKaM9LoW4rJk1tw9mhJ6CaSsgBBDw2xQ";
export const PERC_FEED_POSTER_TAG = "perc-feed-poster-v1", PERC_FEED_PROGRAM_TAG = "perc-feed-program-v1";
/** True only after the deployed program was read back byte for byte on Solana mainnet. Pages and launch code quote this. */
export const PERC_FEED_LIVE = true;
export const PERC_FEED_SIZE = 32, PERC_FEED_MAGIC = 0x44454546;

/** A posted price is good for this many slots (about a minute); every order carries its own fresh post. The locked pool program allows at most 300. */
export const PERC_MEME_FEED_SLOTS = 150n;
export const PERC_MEME_CONF_BPS = 500n;
/** These coins move fast and their price comes from one pool, so the market's pool quotes 1% from the posted price each way. */
export const PERC_MEME_AMM = { ...PERC_AMM, baseSpreadBps: 100n, reduceSpreadBps: 100n } as const;
/** Coin quotes include the 1% spread and price confidence; majors' 0.1–1% choices cannot cover them. */
export const PERC_MEME_SLIPPAGE_BPS = [200, 500, 1000] as const;
/** A market counts the coin in lots of a million, so that tiny prices keep six useful decimals. */
export const PERC_MEME_LOT = 1_000_000n;
/** The price link and pool rules for a coin's price account. */
export const percMemeLink = (symbol: string, feed: string) => ({ symbol, feed, custom: { slots: PERC_MEME_FEED_SLOTS, confBps: PERC_MEME_CONF_BPS, amm: PERC_MEME_AMM } });

const u64 = (v: bigint) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, v, true); return b; };
/** Program op 0: open the price account of `coin` (32-byte mint) at its derived address with `bump`. */
export const percFeedOpenData = (coin: Uint8Array, bump: number): Uint8Array => { if (coin.length !== 32) throw new Error("A coin address is 32 bytes."); return Uint8Array.from([0, ...coin, bump]); };
/** Program op 1: post `price` (USD per lot, six decimals) with its confidence. */
export function percFeedPostData(price: bigint, conf: bigint): Uint8Array {
  if (price <= 0n || price > 1_000_000_000_000n || conf < 0n || conf > price) throw new Error("That price cannot be posted.");
  return Uint8Array.from([1, ...u64(price), ...u64(conf)]);
}
/** The real pool price in the engine's six-decimal units, per million coins. `solUsd6` is Pyth's SOL/USD price. */
export function percMemePrice(r: { solUsd6: bigint; baseReserves: bigint; quoteReserves: bigint; decimals: number }): { price: bigint; conf: bigint } {
  if (r.solUsd6 <= 0n || r.baseReserves <= 0n || r.quoteReserves <= 0n || !Number.isInteger(r.decimals) || r.decimals < 0 || r.decimals > 18) throw new Error("The coin's pool has no usable price.");
  const price = (r.solUsd6 * r.quoteReserves * 10n ** BigInt(r.decimals) * PERC_MEME_LOT) / (1_000_000_000n * r.baseReserves);
  if (price <= 0n || price > 1_000_000_000_000n) throw new Error("The coin's pool price is outside the market's range.");
  const conf = price * PERC_MEME_CONF_BPS / 10_000n;
  return { price, conf: conf > 0n ? conf : 1n };
}
/** A fresh custom price is measured in slots, not in the wall-clock time Pyth uses. */
export function percMemeFresh(read: { slot: bigint } | null, slot: bigint | null): boolean {
  return !!read && slot !== null && slot >= read.slot && slot - read.slot <= PERC_MEME_FEED_SLOTS;
}
/** The name and ticker in a Metaplex metadata account, without following its off-chain URI. */
export function percMemeMetadata(data: Uint8Array, mint: string): { name: string; symbol: string } | null {
  const text = (at: number, max: number): { value: string; next: number } | null => {
    if (at + 4 > data.length) return null;
    const n = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(at, true);
    if (n > max || at + 4 + n > data.length) return null;
    return { value: new TextDecoder().decode(data.subarray(at + 4, at + 4 + n)).replaceAll("\0", "").trim(), next: at + 4 + n };
  };
  // Key (1), update authority (32), mint (32), then name, symbol and URI.
  if (data.length < 69 || mint.length < 32) return null;
  const name = text(65, 32), symbol = name ? text(name.next, 10) : null;
  if (!name || !symbol) return null;
  return { name: name.value, symbol: symbol.value };
}
/** The launch form may edit these, but starts with the coin's own on-chain metadata, never an invented identity. */
export function percMemeMarketNames(name: string, symbol: string): { name: string; symbol: string } {
  return { name: name.replace(/[^\x20-\x7e]/g, "").trim().replace(/\s+/g, " ").slice(0, 28), symbol: symbol.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 10) };
}
/** A price account's bytes, or null when they are not one. */
export function percFeedRead(data: Uint8Array | null | undefined): { price: bigint; conf: bigint; slot: bigint } | null {
  if (!data || data.length !== PERC_FEED_SIZE) return null;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return v.getUint32(0, true) === PERC_FEED_MAGIC ? { price: v.getBigUint64(8, true), conf: v.getBigUint64(16, true), slot: v.getBigUint64(24, true) } : null;
}

/**
 * Coins that are not on pump.fun and are priced from one named pool against USDC instead. Each entry was read on Solana
 * before it was listed; `lot` is how many coins one market unit counts, chosen so the price fits the engine's range.
 */
export const PERC_USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", PERC_WHIRLPOOL_PROGRAM = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc";
export const PERC_POOL_COINS = [
  { mint: "SATqS9DYpLQsM2z51P4QCoqJRHa5wboV4qjJerJRUSH", name: "Sat Rush", symbol: "RUSH", pool: "AFdizLL2M716aPcV8gu4azEL3JxFpT7wWFgjVwNU3RNm", venue: "orca", lot: 1n },
  // Bitcoin as Coinbase's wrapped coin on Solana: its Orca pool against USDC held about $4.1M on 28 Dec 2026. It is priced
  // here so a Bitcoin market keeps trading while Pyth's BTC account stops updating. Wrapped ether's USDC pool held only
  // about $130k then, too little to price a market on, so ether stays on its Pyth feed.
  { mint: "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij", name: "Bitcoin (cbBTC)", symbol: "CBBTC", pool: "HxA6SKW5qA4o12fjVgTpXdq2YnZ5Zv1s7SB4FFomsyLM", venue: "orca", lot: 1n },
] as const;
export type PercPoolCoin = (typeof PERC_POOL_COINS)[number];
export const percPoolCoin = (mint: string): PercPoolCoin | undefined => PERC_POOL_COINS.find((c) => c.mint === mint);
/** How many coins one unit of a coin market counts: a million for pump.fun coins, the listed lot for pool-priced coins. */
export const percMemeLot = (mint: string | null | undefined): bigint => (mint ? percPoolCoin(mint)?.lot : undefined) ?? PERC_MEME_LOT;
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const base58 = (b: Uint8Array) => { let n = 0n; for (const x of b) n = (n << 8n) | BigInt(x); let out = ""; while (n > 0n) { out = B58[Number(n % 58n)]! + out; n /= 58n; } for (const x of b) { if (x !== 0) break; out = "1" + out; } return out; };
/**
 * The price in an Orca Whirlpool account, in dollars (six decimals) per `lot` coins, taking USDC as the dollar. Refuses
 * an account that is not a pool of exactly this coin against USDC, an empty pool, and a price outside the market's range.
 */
export function percWhirlpoolPrice(data: Uint8Array, coin: { mint: string; decimals: number; lot: bigint }): { price: bigint; conf: bigint } {
  if (data.length < 213 || !Number.isInteger(coin.decimals) || coin.decimals < 0 || coin.decimals > 18 || coin.lot <= 0n) throw new Error("The coin's pool could not be read.");
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength), u128 = (at: number) => v.getBigUint64(at, true) | (v.getBigUint64(at + 8, true) << 64n);
  const liquidity = u128(49), sqrt = u128(65), a = base58(data.subarray(101, 133)), b = base58(data.subarray(181, 213));
  if (liquidity <= 0n || sqrt <= 0n) throw new Error("The coin's pool has no usable price.");
  const scale = 10n ** BigInt(coin.decimals) * coin.lot;
  let price: bigint;
  if (a === coin.mint && b === PERC_USDC) price = (sqrt * sqrt * scale) >> 128n;
  else if (a === PERC_USDC && b === coin.mint) price = ((1n << 128n) * scale) / (sqrt * sqrt);
  else throw new Error("That pool is not this coin against USDC.");
  if (price <= 0n || price > 1_000_000_000_000n) throw new Error("The coin's pool price is outside the market's range.");
  const conf = price * PERC_MEME_CONF_BPS / 10_000n;
  return { price, conf: conf > 0n ? conf : 1n };
}
