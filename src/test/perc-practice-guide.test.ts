import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { percLesson, percPracticeLabel, percPracticeProgress } from "@/lib/perc-practice-guide";
import { percPracticeLoad, percPracticeNew, percPracticeOrder, percPracticeSave, type PercPracticeMarket } from "@/lib/perc-practice";

const U = 1_000_000n;
const A = "4hEopW7M3V1czUtAHQHL5rQL5o89ntCbNtZdMUKbBJ1Y", B = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const listed = [{ market: A, name: "SOL 10x shared vault" }, { market: B, name: "SOL 5x" }];

describe("telling practice markets apart", () => {
  it("two markets with the same pair get different labels", () => {
    const a = percPracticeLabel({ market: A, symbol: "SOL", coin: "USDC" }, listed), b = percPracticeLabel({ market: B, symbol: "SOL", coin: "USDC" }, listed);
    expect(a.pair).toBe(b.pair);
    expect(a.detail).toBe("SOL 10x shared vault · 4hEo…BJ1Y");
    expect(b.detail).toBe("SOL 5x · 7xKX…gAsU");
    expect(a.full).not.toBe(b.full);
  });
  it("a market that is no longer listed keeps its address and says so", () => {
    expect(percPracticeLabel({ market: A, symbol: "SOL", coin: "USDC" }, []).detail).toBe("no longer listed · 4hEo…BJ1Y");
  });
});

describe("existing practice accounts", () => {
  it("an account saved before this change loads unchanged: balances, positions and history", () => {
    const m: PercPracticeMarket = { market: A, symbol: "SOL", coin: "USDC", mark: 100n * U, feeBps: 10n, imBps: 1_000n, mmBps: 500n, spreadBps: 5n };
    const r = percPracticeOrder(percPracticeNew(), m, { long: true, size: 2n * U, at: 1 });
    if (!r.ok) throw new Error(r.error);
    const again = percPracticeLoad(percPracticeSave(r.state));
    expect(again).toEqual(r.state);
    expect(percPracticeLabel(again.positions[0]!, listed).detail).toBe("SOL 10x shared vault · 4hEo…BJ1Y");
    expect(percPracticeLabel(again.history[0]!, listed).full).toContain("4hEo…BJ1Y");
  });
});

describe("the guided first trade", () => {
  const m: PercPracticeMarket = { market: A, symbol: "SOL", coin: "USDC", mark: 100n * U, feeBps: 10n, imBps: 1_000n, mmBps: 500n, spreadBps: 5n };
  it("walks pick, size, open, watch from what the account shows", () => {
    const fresh = percPracticeNew();
    expect(percPracticeProgress(fresh, { priced: false, sized: false }).next).toBe("pick");
    expect(percPracticeProgress(fresh, { priced: true, sized: false }).next).toBe("size");
    expect(percPracticeProgress(fresh, { priced: true, sized: true }).next).toBe("open");
    const opened = percPracticeOrder(fresh, m, { long: true, size: U, at: 1 });
    if (!opened.ok) throw new Error(opened.error);
    expect(percPracticeProgress(opened.state, { priced: true, sized: true }).next).toBe("watch");
    const closed = percPracticeOrder(opened.state, { ...m, mark: 110n * U }, { long: false, size: U, at: 2 });
    if (!closed.ok) throw new Error(closed.error);
    expect(percPracticeProgress(closed.state, { priced: true, sized: true })).toEqual({ next: null, done: ["pick", "size", "open", "watch"] });
  });
  it("an account with a position is past the first three steps even before prices are read", () => {
    const opened = percPracticeOrder(percPracticeNew(), m, { long: true, size: U, at: 1 });
    if (!opened.ok) throw new Error(opened.error);
    expect(percPracticeProgress(opened.state, { priced: false, sized: false }).next).toBe("watch");
  });
});

describe("the worked example", () => {
  const base = { amount: 100n * U, long: true, mark: 200n * U, feeBps: 10n, imBps: 1_000n, mmBps: 500n };
  it("100 at 3x is an order worth 300, with a fee on the whole 300", () => {
    const l = percLesson({ ...base, leverage: 3 })!;
    expect(l.size).toBe(1_500_000n); expect(l.value).toBe(300n * U);
    expect(l.margin).toBe(30n * U); expect(l.feeOpen).toBe(300_000n); expect(l.feeRound).toBe(600_000n);
    expect(l.onePercent).toBe(3n * U); expect(l.onePercentOfAmountBps).toBe(300n);
    expect(l.enough).toBe(true);
  });
  it("more leverage puts liquidation closer, on both sides", () => {
    const l3 = percLesson({ ...base, leverage: 3 })!, l10 = percLesson({ ...base, leverage: 10 })!;
    expect(l10.roomBps!).toBeLessThan(l3.roomBps!);
    expect(l3.liquidation!).toBeLessThan(base.mark);
    const s = percLesson({ ...base, leverage: 3, long: false })!;
    expect(s.liquidation!).toBeGreaterThan(base.mark);
  });
  it("at 1x a long has no liquidation above zero within reach of its own margin", () => {
    const l = percLesson({ ...base, leverage: 1 })!;
    // equity 99.9 behind a 100-coin position at 5% maintenance: liquidation near 5% of the price.
    expect(l.roomBps!).toBeGreaterThan(9_000n);
  });
  it("says when the amount does not cover margin and fee, and works nothing out without a price", () => {
    expect(percLesson({ ...base, leverage: 10, feeBps: 10n })!.enough).toBe(false);
    expect(percLesson({ ...base, mark: 0n, leverage: 3 })).toBeNull();
    expect(percLesson({ ...base, amount: 0n, leverage: 3 })).toBeNull();
  });
  it("imports only pure arithmetic", () => {
    const imports = [...readFileSync("src/lib/perc-practice-guide.ts", "utf8").matchAll(/from\s+"([^"]+)"/g)].map((x) => x[1]);
    expect(imports.sort()).toEqual(["./perc-practice", "./perp-trade"]);
  });
});
