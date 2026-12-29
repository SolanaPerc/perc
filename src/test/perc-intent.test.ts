import { describe, expect, it } from "vitest";
import { percIntent, percIntentProblem } from "@/lib/perc-intent";
import { percOrderPreview } from "@/lib/perc-preview";
import { percWorstPrice } from "@/lib/perp-trade";

const U = 1_000_000n, A = "walletA", B = "walletB", M = "marketM";
// A SOL market at $100, 10x: 10% to open, 5% liquidation margin, 0.1% fee.
const market = { mark: 100n * U, feeBps: 10n, imBps: 1_000n, mmBps: 500n, minMargin: 1n * U, maxFillQty: 5n * U };
const write = (o: { long: boolean; size: bigint; position?: { long: boolean; size: bigint } | null; slippageBps?: number }) => {
  const position = o.position ?? null, slippageBps = o.slippageBps ?? 50;
  const preview = percOrderPreview({ ...market, long: o.long, size: o.size, position, free: 50n * U, locked: 0n, slippageBps })!;
  return percIntent({ wallet: A, market: M, long: o.long, size: o.size, position, mark: market.mark, slippageBps, preview })!;
};
const now = { wallet: A, market: M, mark: market.mark, paused: false, position: null };

describe("a reviewed order", () => {
  it("carries exactly the size and worst price the preview showed", () => {
    const i = write({ long: true, size: 2n * U });
    expect(i.qty).toBe(2n * U);
    expect(i.limit).toBe(percWorstPrice(100n * U, true, 50));
    expect(i.limit).toBe(100_500_000n);
    expect(i.fee).toBe(200_000n);
    expect(i.margin).toBe(20n * U);
    expect(i.reduces).toBe(false);
    expect(i.closes).toBe(false);
  });
  it("is cut to the position for an opposite order and marked as a close when it takes all of it", () => {
    const part = write({ long: false, size: 1n * U, position: { long: true, size: 3n * U } });
    expect(part).toMatchObject({ qty: 1n * U, reduces: true, cut: false, closes: false });
    const all = write({ long: false, size: 9n * U, position: { long: true, size: 3n * U } });
    expect(all).toMatchObject({ qty: 3n * U, reduces: true, cut: true, closes: true });
  });
  it("is not written without a size, a price, or a preview of the same order", () => {
    const preview = percOrderPreview({ ...market, long: true, size: 2n * U, position: null, free: 50n * U, locked: 0n, slippageBps: 50 })!;
    expect(percIntent({ wallet: A, market: M, long: true, size: 0n, position: null, mark: market.mark, slippageBps: 50, preview })).toBeNull();
    expect(percIntent({ wallet: A, market: M, long: true, size: 2n * U, position: null, mark: 0n, slippageBps: 50, preview })).toBeNull();
    expect(percIntent({ wallet: A, market: M, long: true, size: 3n * U, position: null, mark: market.mark, slippageBps: 50, preview })).toBeNull();
  });
});

describe("when a review stops standing", () => {
  const i = write({ long: true, size: 2n * U });
  it("stands while nothing that matters changed", () => {
    expect(percIntentProblem(i, now)).toBeNull();
    expect(percIntentProblem(i, { ...now, mark: i.limit })).toBeNull(); // exactly at the limit can still fill
    expect(percIntentProblem(i, { ...now, mark: 99n * U })).toBeNull(); // a better price for a buy
  });
  it("falls with the wallet or the market", () => {
    expect(percIntentProblem(i, { ...now, wallet: B })).toMatch(/wallet changed/);
    expect(percIntentProblem(i, { ...now, wallet: null })).toMatch(/disconnected/);
    expect(percIntentProblem(i, { ...now, market: "other" })).toMatch(/market changed/);
  });
  it("falls when the market is unread or paused", () => {
    expect(percIntentProblem(i, { ...now, mark: null })).toMatch(/could not be read/);
    expect(percIntentProblem(i, { ...now, paused: true })).toMatch(/too old/);
  });
  it("falls when the price has passed the reviewed limit, on either side", () => {
    expect(percIntentProblem(i, { ...now, mark: i.limit + 1n })).toMatch(/moved past the limit/);
    const short = write({ long: false, size: 1n * U });
    expect(percIntentProblem(short, { ...now, mark: short.limit })).toBeNull();
    expect(percIntentProblem(short, { ...now, mark: short.limit - 1n })).toMatch(/moved past the limit/);
  });
  it("falls when the position is no longer the one reviewed", () => {
    expect(percIntentProblem(i, { ...now, position: { long: true, size: 1n * U } })).toMatch(/position changed/);
    const close = write({ long: false, size: 3n * U, position: { long: true, size: 3n * U } });
    expect(percIntentProblem(close, { ...now, position: { long: true, size: 3n * U } })).toBeNull();
    expect(percIntentProblem(close, { ...now, position: null })).toMatch(/position changed/);          // liquidated or closed elsewhere
    expect(percIntentProblem(close, { ...now, position: { long: true, size: 2n * U } })).toMatch(/position changed/);
  });
});
