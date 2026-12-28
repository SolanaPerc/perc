import { describe, expect, it } from "vitest";
import { percCandles, percCandlesFill, percCandlesJoin } from "@/lib/perp-activity";

describe("percCandles", () => {
  it("takes open, high, low and close from the readings inside each bucket", () => {
    const c = percCandles([{ time: 0, value: 10 }, { time: 20, value: 14 }, { time: 40, value: 8 }, { time: 59, value: 11 }, { time: 60, value: 12 }], 60);
    expect(c).toEqual([{ time: 0, open: 10, high: 14, low: 8, close: 11 }, { time: 60, open: 12, high: 12, low: 12, close: 12 }]);
  });
  it("draws nothing for a bucket without a reading", () => {
    expect(percCandles([{ time: 0, value: 1 }, { time: 600, value: 2 }], 60).map((x) => x.time)).toEqual([0, 600]);
  });
  it("orders unordered readings and refuses a bad bucket size", () => {
    expect(percCandles([{ time: 30, value: 2 }, { time: 0, value: 1 }], 60)).toEqual([{ time: 0, open: 1, high: 2, low: 1, close: 2 }]);
    expect(percCandles([{ time: 0, value: 1 }], 0)).toEqual([]);
  });
});

describe("percCandlesFill", () => {
  it("fills a quiet bucket with a flat candle at the last price", () => {
    const c = [{ time: 0, open: 1, high: 2, low: 0.5, close: 1.5 }, { time: 120, open: 3, high: 4, low: 2, close: 3.5 }];
    expect(percCandlesFill(c, 60)).toEqual([
      { time: 0, open: 1, high: 2, low: 0.5, close: 1.5 },
      { time: 60, open: 1.5, high: 1.5, low: 1.5, close: 1.5 },
      { time: 120, open: 3, high: 4, low: 2, close: 3.5 },
    ]);
  });
  it("adds nothing outside the recorded span and leaves a single candle alone", () => {
    expect(percCandlesFill([{ time: 0, open: 1, high: 1, low: 1, close: 1 }], 60)).toEqual([{ time: 0, open: 1, high: 1, low: 1, close: 1 }]);
    expect(percCandlesFill([], 60)).toEqual([]);
  });
  it("refuses a non-positive bucket", () => {
    const c = [{ time: 0, open: 1, high: 1, low: 1, close: 1 }, { time: 120, open: 2, high: 2, low: 2, close: 2 }];
    expect(percCandlesFill(c, 0)).toEqual(c);
  });
});

describe("percCandlesJoin", () => {
  it("opens each candle at the close before it and widens high and low to hold that price", () => {
    const c = [{ time: 0, open: 10, high: 12, low: 9, close: 11 }, { time: 60, open: 13, high: 14, low: 13, close: 14 }, { time: 120, open: 9, high: 9, low: 8, close: 8 }];
    expect(percCandlesJoin(c)).toEqual([
      { time: 0, open: 10, high: 12, low: 9, close: 11 },
      { time: 60, open: 11, high: 14, low: 11, close: 14 },
      { time: 120, open: 14, high: 14, low: 8, close: 8 },
    ]);
  });
  it("never changes a close or the first candle", () => {
    const c = [{ time: 0, open: 1, high: 1, low: 1, close: 1 }, { time: 60, open: 2, high: 2, low: 2, close: 2 }];
    const j = percCandlesJoin(c);
    expect(j.map((x) => x.close)).toEqual([1, 2]);
    expect(j[0]).toEqual(c[0]);
    expect(percCandlesJoin([])).toEqual([]);
  });
});
