import { describe, expect, it } from "vitest";
import { PERC_PRACTICE_START, percPracticeAccount, percPracticeFill, percPracticeLiquidate, percPracticeLiquidation, percPracticeLoad, percPracticeNew, percPracticeOrder, percPracticeSave, type PercPracticeMarket } from "@/lib/perc-practice";

const U = 1_000_000n;
const SOL: PercPracticeMarket = { market: "MktSol", symbol: "SOL", coin: "USDC", mark: 100n * U, feeBps: 10n, imBps: 1_000n, mmBps: 500n, spreadBps: 5n };
const at = 1_800_000_000;
const must = (r: ReturnType<typeof percPracticeOrder>) => { if (!r.ok) throw new Error(r.error); return r; };

describe("practice trading", () => {
  it("starts with worthless practice balances and no positions", () => {
    const s = percPracticeNew();
    expect(s.balances).toEqual(PERC_PRACTICE_START);
    expect(s.positions).toEqual([]);
  });
  it("fills against the trader by the pool's spread", () => {
    expect(percPracticeFill(100n * U, true, 5n)).toBe(100_050_000n);
    expect(percPracticeFill(100n * U, false, 5n)).toBe(99_950_000n);
  });
  it("opening a long charges the fee and records the entry at the fill price", () => {
    const r = must(percPracticeOrder(percPracticeNew(), SOL, { long: true, size: 10n * U, at }));
    expect(r.state.positions).toEqual([{ market: "MktSol", symbol: "SOL", coin: "USDC", long: true, size: 10n * U, entry: 100_050_000n }]);
    expect(r.event.fee).toBe(1_000_500n); // 1,000.50 notional at 0.10%
    expect(r.state.balances["USDC"]).toBe(10_000n * U - 1_000_500n);
  });
  it("closing realises the price move less the fee; an oversized opposite order is cut, never flipped", () => {
    const open = must(percPracticeOrder(percPracticeNew(), SOL, { long: true, size: 10n * U, at })).state;
    const up = { ...SOL, mark: 110n * U };
    const close = must(percPracticeOrder(open, up, { long: false, size: 25n * U, at }));
    expect(close.cut).toBe(true);
    expect(close.state.positions).toEqual([]);
    // sold 10 at 109.945, bought at 100.05: +98.95, fee 1.09945
    expect(close.event.realized).toBe(98_950_000n);
    expect(close.state.balances["USDC"]).toBe(10_000n * U - 1_000_500n + 98_950_000n - 1_099_450n);
  });
  it("refuses an order the practice margin cannot open, and one without a price", () => {
    const tooBig = percPracticeOrder(percPracticeNew(), SOL, { long: true, size: 2_000n * U, at });
    expect(tooBig.ok).toBe(false);
    expect(percPracticeOrder(percPracticeNew(), { ...SOL, mark: 0n }, { long: true, size: U, at }).ok).toBe(false);
    expect(percPracticeOrder(percPracticeNew(), SOL, { long: true, size: 0n, at }).ok).toBe(false);
  });
  it("keeps USDC and PERC practice accounts apart", () => {
    const gold: PercPracticeMarket = { ...SOL, market: "MktGold", symbol: "XAU", coin: "PERC" };
    const s = must(percPracticeOrder(percPracticeNew(), gold, { long: true, size: 10n * U, at })).state;
    expect(s.balances["USDC"]).toBe(PERC_PRACTICE_START["USDC"]);
    expect(percPracticeAccount(s, "USDC", {}).used).toBe(0n);
    expect(percPracticeAccount(s, "PERC", { MktGold: 100n * U }, { MktGold: 1_000n }).used).toBe(100n * U);
  });
  it("liquidates only when the account value reaches the liquidation margin, and never on a missing price", () => {
    const s = must(percPracticeOrder(percPracticeNew(), SOL, { long: true, size: 900n * U, at })).state; // about 9x
    expect(percPracticeLiquidate(s, [{ ...SOL, mark: 95n * U }], at).positions.length).toBe(1);
    expect(percPracticeLiquidate(s, [{ ...SOL, mark: 0n }], at).positions.length).toBe(1);
    const liq = percPracticeLiquidation(s, s.positions[0]!, 100n * U, 500n)!;
    expect(liq).toBeGreaterThan(90n * U); expect(liq).toBeLessThan(100n * U);
    const gone = percPracticeLiquidate(s, [{ ...SOL, mark: liq - U }], at);
    expect(gone.positions).toEqual([]);
    expect(gone.history[0]!.kind).toBe("liquidated");
    expect(gone.balances["USDC"]!).toBeGreaterThanOrEqual(0n);
    expect(gone.balances["USDC"]!).toBeLessThan(10_000n * U);
  });
  it("survives a save and load, and replaces damaged storage with a fresh account", () => {
    const s = must(percPracticeOrder(percPracticeNew(), SOL, { long: false, size: 3n * U, at })).state;
    expect(percPracticeLoad(percPracticeSave(s))).toEqual(s);
    expect(percPracticeLoad("{nope")).toEqual(percPracticeNew());
    expect(percPracticeLoad(JSON.stringify({ balances: { USDC: "-5", PERC: "1" } }))).toEqual(percPracticeNew());
    expect(percPracticeLoad(null)).toEqual(percPracticeNew());
  });
});
