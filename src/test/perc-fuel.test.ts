import { describe, expect, it } from "vitest";
import { PERC_FUEL_POOL_TOTAL, percFuelLaunchProblem, percFuelNext, percFuelOrderSize, percFuelSchema, percFuelTargetProblem } from "@/lib/perc-fuel";
const state = { enabled: true, confirmed: true, unsettled: false, kind: "long-coin" as const, lamports: 3_000_000n, reserve: 3_000_000n, usdc: 0n, waitingFees: 0n, marketOpen: true, poolFunded: true, deposited: 0n, locked: 0n };
describe("coin fees stay with the coin's perp strategy", () => {
  it("offers all three uses, with a market and direction only for the selected-market choice", () => {
    expect(percFuelSchema.parse({ kind: "long-coin", leverage: 5 }).kind).toBe("long-coin");
    expect(percFuelSchema.parse({ kind: "pool", leverage: 5 }).kind).toBe("pool");
    expect(percFuelSchema.safeParse({ kind: "pool", leverage: 10 }).success).toBe(false);
    expect(percFuelSchema.parse({ kind: "market", market: "So11111111111111111111111111111111111111112", long: false, leverage: 2 }).kind).toBe("market");
    expect(percFuelSchema.safeParse({ kind: "market", leverage: 5 }).success).toBe(false);
  });
  it("never redirects an unfinished strategy to burn", () => {
    expect(percFuelLaunchProblem({ kind: "pool", leverage: 5 }, false)).toMatch(/not enabled/);
    expect(percFuelLaunchProblem(null, false)).toBeNull();
    expect(percFuelLaunchProblem({ kind: "pool", leverage: 5 }, true)).toBeNull();
  });
  it("waits instead of spending with too little gas or no free position margin", () => {
    expect(percFuelNext({ ...state, lamports: 0n, waitingFees: 2_000_000n, usdc: 200_000_000n })).toBeNull();
    expect(percFuelNext({ ...state, deposited: 10_000_000n, locked: 10_000_000n })).toBeNull();
  });
  it("spends nothing before confirmation, while off, or with an unsettled send", () => {
    for (const change of [{ confirmed: false }, { enabled: false }, { unsettled: true }]) expect(percFuelNext({ ...state, usdc: 5_000_000n, ...change })).toBeNull();
  });
  it("collects fees into the coin before investing", () => {
    expect(percFuelNext({ ...state, waitingFees: 2_000_000n })).toEqual({ kind: "collect", units: 2_000_000n });
    expect(percFuelNext({ ...state, lamports: 2_990_000n, waitingFees: 2_000_000n })).toEqual({ kind: "collect", units: 2_000_000n });
  });
  it("never swaps the SOL rent and gas reserve", () => {
    expect(percFuelNext({ ...state, reserve: 100_000_000n, lamports: 105_000_000n })).toBeNull();
    expect(percFuelNext({ ...state, reserve: 100_000_000n, lamports: 115_000_000n })).toEqual({ kind: "swap", units: 15_000_000n });
  });
  it("waits for earned pool capital, then funds exactly the pool plus buffer and insurance", () => {
    expect(percFuelNext({ ...state, kind: "pool", marketOpen: false, poolFunded: false, usdc: 119_999_999n })).toBeNull();
    expect(percFuelNext({ ...state, kind: "pool", marketOpen: false, poolFunded: false, usdc: PERC_FUEL_POOL_TOTAL })).toEqual({ kind: "seed-pool", units: 120_000_000n });
  });
  it("reuses available fees and profits but never opens a position for pool mode", () => {
    expect(percFuelNext({ ...state, usdc: 2_000_000n })).toEqual({ kind: "deposit", units: 2_000_000n });
    expect(percFuelNext({ ...state, deposited: 5_000_000n, locked: 1_000_000n })).toEqual({ kind: "order", units: 4_000_000n });
    expect(percFuelNext({ ...state, kind: "pool", deposited: 5_000_000n })).toBeNull();
  });
  it("refuses another market or leverage beyond the selected market", () => {
    const p = { kind: "market" as const, market: "So11111111111111111111111111111111111111112", long: true, leverage: 10 as const };
    expect(percFuelTargetProblem(p, { address: p.market, open: true, maxLeverage: 10 })).toBeNull();
    expect(percFuelTargetProblem(p, { address: "other", open: true, maxLeverage: 10 })).toMatch(/open PERC/);
    expect(percFuelTargetProblem(p, { address: p.market, open: true, maxLeverage: 5 })).toMatch(/limit/);
  });
  it("bounds orders to available capital and the pool limit", () => {
    expect(percFuelOrderSize(5_000_000n, 2_000_000n, 2, 100_000_000n)).toBe(4_000_000n);
    expect(percFuelOrderSize(5_000_000n, 2_000_000n, 10, 3_000_000n)).toBe(3_000_000n);
    expect(percFuelOrderSize(5_000_000n, 0n, 10, 3_000_000n)).toBe(0n);
  });
});