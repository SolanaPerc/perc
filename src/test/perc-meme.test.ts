// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";
import { PERC_FEED_MAGIC, PERC_MEME_AMM, PERC_MEME_FEED_SLOTS, percFeedOpenData, percFeedPostData, percFeedRead, percMemeFresh, percMemeMarketNames, percMemeMetadata, percMemePrice, percMemeLink, percPoolCoin } from "@/lib/perc-meme";
import { PERC_AMM, PERC_FEED_AGE, percFeed } from "@/lib/perp-trade";
import { percInitPoolRules, percInitPriceLink } from "@/lib/perp-trade-tx";
import { adapterInit, oracleAmmInit } from "../../programs/pumpfolio-perps/client/lean/instructions";
import { PERC_PROGRAM } from "@/lib/perp-launch";
import { PERC_ADAPTER, PERC_MATCHER } from "@/lib/perp-trade";

const key = () => Keypair.generate().publicKey;

describe("PERC price accounts for coins without an oracle", () => {
  it("builds the program's two instructions and reads the account back", () => {
    const coin = new Uint8Array(32).fill(7);
    expect([...percFeedOpenData(coin, 254)]).toEqual([0, ...coin, 254]);
    expect(() => percFeedOpenData(new Uint8Array(31), 1)).toThrow();
    const post = percFeedPostData(4_200_000n, 21_000n);
    expect(post.length).toBe(17); expect(post[0]).toBe(1);
    expect(new DataView(post.buffer).getBigUint64(1, true)).toBe(4_200_000n);
    for (const bad of [[0n, 0n], [-1n, 0n], [1_000_000_000_001n, 0n], [5n, 6n]] as const) expect(() => percFeedPostData(bad[0], bad[1])).toThrow();
    const acct = new Uint8Array(32), v = new DataView(acct.buffer);
    v.setUint32(0, PERC_FEED_MAGIC, true); v.setBigUint64(8, 4_200_000n, true); v.setBigUint64(16, 21_000n, true); v.setBigUint64(24, 999n, true);
    expect(percFeedRead(acct)).toEqual({ price: 4_200_000n, conf: 21_000n, slot: 999n });
    expect(percFeedRead(new Uint8Array(32))).toBeNull();
    expect(percFeedRead(new Uint8Array(40))).toBeNull();
  });
  it("keeps a posted price within what the locked pool program accepts and quotes wider than the majors", () => {
    expect(PERC_MEME_FEED_SLOTS).toBeLessThanOrEqual(300n);
    expect(PERC_MEME_AMM.baseSpreadBps).toBe(100n);
    expect(PERC_MEME_AMM.baseSpreadBps).toBeGreaterThan(PERC_AMM.baseSpreadBps);
  });
  it("links a market to the price account exactly as the engine's own client does", () => {
    const cfg = key(), payer = key(), market = key(), feed = key(), rules = key(), pool = key(), link = percMemeLink("PEPE", feed.toBase58());
    const mine = percInitPriceLink({ cfg, payer, market, feed: link });
    const theirs = adapterInit(new PublicKey(PERC_ADAPTER), { cfg, payer, percolator: new PublicKey(PERC_PROGRAM), market, feed, feedType: 0, maxFeedAge: PERC_MEME_FEED_SLOTS, maxConfBps: 500n, fundingBpsPerStep: 0n });
    expect(Buffer.from(mine.data).equals(theirs.data)).toBe(true);
    expect(mine.keys.map((k) => k.pubkey.toBase58())).toEqual(theirs.keys.map((k) => k.pubkey.toBase58()));
    const mineRules = percInitPoolRules({ rules, pool, market, marketId: 1n, cfg, feed: link, maxInvQty: 5_000_000n, maxFillQty: 1_000_000n });
    const theirRules = oracleAmmInit(new PublicKey(PERC_MATCHER), { ctx: rules, lpPortfolio: pool, percolator: new PublicKey(PERC_PROGRAM), ...PERC_MEME_AMM, markets: [{ marketId: 1n, feed, feedType: 0, market, adapterCfg: cfg, maxInvQty: 5_000_000n, maxFillQty: 1_000_000n, maxFeedAge: PERC_MEME_FEED_SLOTS, maxConfBps: 500n }] });
    expect(Buffer.from(mineRules.data).equals(theirRules.data)).toBe(true);
    expect(mineRules.keys.map((k) => k.pubkey.toBase58())).toEqual(theirRules.keys.map((k) => k.pubkey.toBase58()));
  });
  it("computes a real SOL-pool price per million coins and checks slot freshness", () => {
    expect(percMemePrice({ solUsd6: 100_000_000n, quoteReserves: 30_000_000_000n, baseReserves: 1_000_000_000_000n, decimals: 6 })).toEqual({ price: 3_000_000_000n, conf: 150_000_000n });
    expect(percMemeFresh({ slot: 100n }, 250n)).toBe(true);
    expect(percMemeFresh({ slot: 100n }, 251n)).toBe(false);
    expect(percMemeFresh(null, 100n)).toBe(false);
  });
  it("reads on-chain metadata and never invents a missing name", () => {
    const name = new TextEncoder().encode("Test Coin"), symbol = new TextEncoder().encode("TEST"), bytes = new Uint8Array(65 + 4 + name.length + 4 + symbol.length);
    new DataView(bytes.buffer).setUint32(65, name.length, true); bytes.set(name, 69);
    const at = 69 + name.length; new DataView(bytes.buffer).setUint32(at, symbol.length, true); bytes.set(symbol, at + 4);
    expect(percMemeMetadata(bytes, "H2PGKdeAJLz2cKtv3bgrQiHSsyPxqpYR4z7G8woUpump")).toEqual({ name: "Test Coin", symbol: "TEST" });
    expect(percMemeMarketNames("  A  coin  ", "t-e-s-t")).toEqual({ name: "A coin", symbol: "TEST" });
    expect(percMemeMetadata(new Uint8Array(10), "H2PGKdeAJLz2cKtv3bgrQiHSsyPxqpYR4z7G8woUpump")).toBeNull();
  });
  it("leaves the Pyth link unchanged", () => {
    const cfg = key(), payer = key(), market = key(), sol = percFeed("SOL")!;
    const mine = percInitPriceLink({ cfg, payer, market, feed: sol });
    const theirs = adapterInit(new PublicKey(PERC_ADAPTER), { cfg, payer, percolator: new PublicKey(PERC_PROGRAM), market, feed: new PublicKey(sol.feed), feedType: 1, maxFeedAge: PERC_FEED_AGE, maxConfBps: 100n, fundingBpsPerStep: 0n, feedId: Buffer.from(sol.feedId, "hex") });
    expect(Buffer.from(mine.data).equals(theirs.data)).toBe(true);
  });
});

import { PERC_POOL_COINS, PERC_MEME_LOT, percMemeLot, percWhirlpoolPrice } from "@/lib/perc-meme";
import { RUSH_POOL_B64 } from "./fixtures-perc-rush-pool";
describe("pool-priced coins (RUSH)", () => {
  const rush = PERC_POOL_COINS[0], pool = () => Uint8Array.from(atob(RUSH_POOL_B64), (c) => c.charCodeAt(0));
  it("reads the real RUSH / USDC pool as dollars per one RUSH", () => {
    // sqrt price read on chain gave 0.0996776 USDC units per RUSH unit: 9 decimals against 6 is $99.677628 a coin.
    expect(percWhirlpoolPrice(pool(), { mint: rush.mint, decimals: 9, lot: 1n })).toEqual({ price: 99_677_628n, conf: 4_983_881n });
  });
  it("refuses a pool that is not this coin against USDC, an empty pool and a price out of range", () => {
    expect(() => percWhirlpoolPrice(pool(), { mint: "So11111111111111111111111111111111111111112", decimals: 9, lot: 1n })).toThrow("not this coin against USDC");
    const empty = pool(); empty.fill(0, 49, 65);
    expect(() => percWhirlpoolPrice(empty, { mint: rush.mint, decimals: 9, lot: 1n })).toThrow("no usable price");
    expect(() => percWhirlpoolPrice(pool(), { mint: rush.mint, decimals: 9, lot: 1_000_000n })).toThrow("outside the market's range");
    expect(() => percWhirlpoolPrice(pool().subarray(0, 100), { mint: rush.mint, decimals: 9, lot: 1n })).toThrow("could not be read");
  });
  it("counts one RUSH per unit and a million of any pump.fun coin", () => {
    expect(percMemeLot(rush.mint)).toBe(1n);
    expect(percMemeLot("H2PGsomepumpcoin")).toBe(PERC_MEME_LOT);
    expect(percMemeLot(null)).toBe(PERC_MEME_LOT);
  });
  it("lists Bitcoin by its wrapped coin and its USDC pool, one coin per unit", () => {
    const btc = percPoolCoin("cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij");
    expect(btc?.pool).toBe("HxA6SKW5qA4o12fjVgTpXdq2YnZ5Zv1s7SB4FFomsyLM");
    expect(percMemeLot("cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij")).toBe(1n);
    expect(percFeed(btc!.symbol)).toBeUndefined(); // its ticker never borrows Pyth's BTC account
  });
});
