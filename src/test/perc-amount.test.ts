import { describe, expect, it } from "vitest";
import { percAmountRead, percAmountText } from "@/lib/perc-amount";
import { percMoney, percMoneyFine, percParse } from "@/lib/perp-trade";

const units = (t: string) => { const r = percAmountRead(t); return r.ok ? r.units : null; };
const why = (t: string) => { const r = percAmountRead(t); return r.ok ? null : r.why; };

describe("reading a typed amount", () => {
  it("reads plain amounts as whole millionths", () => {
    expect(units("1")).toBe(1_000_000n);
    expect(units("12.5")).toBe(12_500_000n);
    expect(units("0.000001")).toBe(1n);          // the smallest unit
    expect(units("  7.25 ")).toBe(7_250_000n);
    expect(units("999999999999.999999")).toBe(999_999_999_999_999_999n); // the largest
  });
  it("accepts an amount still being typed", () => {
    expect(units(".5")).toBe(500_000n);
    expect(units("5.")).toBe(5_000_000n);
    expect(units("007")).toBe(7_000_000n);
  });
  it("agrees with the engine-side reader wherever that one answers", () => {
    for (const t of ["1", "0.5", "12.345678", "100000", "0.000001"]) expect(units(t)).toBe(percParse(t));
  });
  it("accepts commas only as whole thousands groups", () => {
    expect(units("1,000")).toBe(1_000_000_000n);
    expect(units("12,345,678.9")).toBe(12_345_678_900_000n);
    expect(why("1,5")).toMatch(/dot for decimals/);
    expect(why("1,00")).toMatch(/dot for decimals/);
    expect(why("1,0000")).toMatch(/dot for decimals/);
    expect(why("1,000,00")).toMatch(/plain number/);
  });
  it("never rounds extra precision", () => {
    expect(why("1.0000001")).toMatch(/At most 6 decimal places/);
    expect(why("0.0000009")).toMatch(/At most 6 decimal places/);
  });
  it("says why other text is refused", () => {
    expect(percAmountRead("")).toEqual({ ok: false, empty: true, why: "" });
    expect(percAmountRead("   ")).toEqual({ ok: false, empty: true, why: "" });
    expect(why("-1")).toMatch(/negative/);
    expect(why("−1")).toMatch(/negative/);
    expect(why("0")).toMatch(/above zero/);
    expect(why("0.000000")).toMatch(/above zero/);
    expect(why(".")).toMatch(/plain number/);
    expect(why("1e6")).toMatch(/plain number/);
    expect(why("0x10")).toMatch(/plain number/);
    expect(why("1.2.3")).toMatch(/plain number/);
    expect(why("$5")).toMatch(/plain number/);
    expect(why("1 000")).toMatch(/plain number/);
    expect(why("NaN")).toMatch(/plain number/);
    expect(why("1000000000000")).toMatch(/more than this page can take/);
  });
  it("writes units back as text that reads to the same units", () => {
    for (const v of [1n, 10n, 999_999n, 1_000_000n, 1_500_000n, 123_456_789_012n, 999_999_999_999_999_999n]) expect(units(percAmountText(v))).toBe(v);
    expect(percAmountText(2_500_000n)).toBe("2.5");
    expect(percAmountText(0n)).toBe("");
  });
});

describe("showing a small cost", () => {
  it("never shows a real cost as 0.00", () => {
    expect(percMoney(290n)).toBe("0.00");            // the two-decimal form hides it
    expect(percMoneyFine(290n)).toBe("0.00029");
    expect(percMoneyFine(1n)).toBe("0.000001");
    expect(percMoneyFine(9_999n)).toBe("0.009999");
  });
  it("keeps two decimals from a cent up, and for zero", () => {
    expect(percMoneyFine(0n)).toBe("0.00");
    expect(percMoneyFine(10_000n)).toBe("0.01");
    expect(percMoneyFine(1_234_567_890n)).toBe("1,234.56");
    expect(percMoneyFine(-500n)).toBe("-0.0005");
  });
});
