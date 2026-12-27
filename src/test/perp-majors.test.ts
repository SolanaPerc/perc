import { describe, expect, it } from "vitest";
import { percCandlesRead, percDollars, percLine, percMajorPrice, percMajorsRead, percSigned, percWithLive } from "@/lib/perp-majors";

const answer = [
  { universe: [{ name: "BTC" }, { name: "PEPE" }, { name: "SOL" }, { name: "ETH" }] },
  [
    { markPx: "49928.0", prevDayPx: "49317.0", funding: "0.0000067392", dayNtlVlm: "1557642822.81" },
    { markPx: "0.00001", prevDayPx: "0.00001", funding: "0", dayNtlVlm: "1" },
    { markPx: "60.583", prevDayPx: "60.094", funding: "0.0000125", dayNtlVlm: "94419382.97" },
    { markPx: "0", prevDayPx: "1576.1", funding: "0", dayNtlVlm: "1" },
  ],
];

describe("PERC majors", () => {
  it("reads only the listed majors, in our order, with the source's own numbers", () => {
    const majors = percMajorsRead(answer);
    expect(majors.map((m) => m.symbol)).toEqual(["BTC", "SOL"]);
    expect(majors[0]).toMatchObject({ name: "Bitcoin", price: 49928, fundingHourly: 0.0000067392, volume24h: 1557642822.81 });
    expect(majors[0]!.change24h).toBeCloseTo((49928 - 49317) / 49317, 12);
  });
  it("leaves out a coin without a positive price and shows nothing for an answer it cannot read", () => {
    expect(percMajorsRead(answer).some((m) => m.symbol === "ETH")).toBe(false);
    for (const bad of [null, "unauthorized", [], [{}, []], [{ universe: "x" }, []]]) expect(percMajorsRead(bad)).toEqual([]);
  });
  it("formats prices, changes and volumes", () => {
    expect(percMajorPrice(49928)).toBe("49,928");
    expect(percMajorPrice(60.583)).toBe("60.58");
    expect(percMajorPrice(0.048654)).toBe("0.0487");
    expect(percSigned(0.01239)).toBe("+1.24%");
    expect(percSigned(-0.005)).toBe("−0.50%");
    expect(percDollars(1557642822)).toBe("$1.56B");
  });
  it("reads candle closes oldest first and drops what it cannot read", () => {
    expect(percCandlesRead([{ t: 2000, c: "11" }, { t: 1000, c: "10.5" }, { t: 3000, c: "x" }, { t: 4000, c: "0" }, null])).toEqual([{ t: 1000, c: 10.5 }, { t: 2000, c: 11 }]);
    expect(percCandlesRead("unauthorized")).toEqual([]);
  });
  it("ends the line at the live price and draws nothing from fewer than two points", () => {
    const saved = [{ t: 1000, c: 10 }, { t: 2000, c: 20 }];
    expect(percWithLive(saved, 15, 5000)).toEqual([...saved, { t: 5000, c: 15 }]);
    expect(percWithLive(saved, null, 5000)).toBe(saved);
    expect(percWithLive([], 15, 5000)).toEqual([]);
    expect(percLine([{ t: 1, c: 5 }], 100, 50)).toBeNull();
    const shape = percLine(saved, 100, 50, 0)!;
    expect(shape.line).toBe("M0.0 50.0L100.0 0.0");
    expect([shape.low, shape.high, shape.lastY]).toEqual([10, 20, 0]);
  });
});
