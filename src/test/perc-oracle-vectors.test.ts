import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { percHoldersValue, percMetricNextValue, percMetricStep, percProfitValue, percVolumeValue } from "@/lib/perc-metric";

// Differential test: PERC's TypeScript against the Lean model. The lines are printed by the Lean definitions
// (programs/perc-oracle/scripts/Vectors.lean); the same file is replayed against the compiled programs by the Rust tests.
const lines = readFileSync("programs/perc-oracle/vectors/oracle.txt", "utf8").split("\n").filter(Boolean).map((l) => l.split(" "));
const of = (kind: string) => lines.filter((l) => l[0] === kind);
const U64 = 1n << 64n;

describe("the TypeScript agrees with the Lean model", () => {
  it("steps a price as the model does, on every input the program can reach", () => {
    let compared = 0, outside = 0;
    for (const [, last, target, bps, want] of of("step")) {
      const l = BigInt(last!), t = BigInt(target!), m = BigInt(bps!);
      // The program only ever steps from a price of at least one with a step of at most 25%. Elsewhere the Rust
      // truncates, saturates or panics and the TypeScript, on unbounded integers, does not: not compared.
      if (l < 1n || m > 2_500n) { outside++; continue; }
      expect(want, `step ${last} ${target} ${bps}`).not.toBe("panic");
      expect(percMetricStep(l, t, m).toString(), `step ${last} ${target} ${bps}`).toBe(want);
      expect(BigInt(want!) < U64).toBe(true);
      compared++;
    }
    expect(compared).toBeGreaterThan(4_000);
    expect(compared + outside).toBe(of("step").length);
  });

  it("differs from the Rust only where the model says the Rust panics or wraps", () => {
    // Stated, not hidden: from a last price of zero the Rust subtraction underflows; the TypeScript returns zero.
    const panic = of("step").find((l) => l[1] === "0" && l[2] === "0" && l[3] === "200")!;
    expect(panic[4]).toBe("panic");
    expect(percMetricStep(0n, 0n, 200n)).toBe(0n);
  });

  it("picks the next whole value as the model does", () => {
    const rows = of("next");
    for (const [, unit, bps, last, target, want] of rows) expect(percMetricNextValue({ unit: BigInt(unit!), maxMoveBps: BigInt(bps!) }, BigInt(last!), BigInt(target!)).toString(), rows.length.toString()).toBe(want);
    expect(rows.length).toBe(3_000);
  });

  it("computes the three numbers as the model does", () => {
    for (const [, want, ...balances] of of("holders")) expect(percHoldersValue(balances.map(BigInt)).toString()).toBe(want);
    for (const [, want, ...fills] of of("volume")) {
      const got = percVolumeValue(fills.map((f) => { const [counted, qty, price] = f.split(":"); return { kind: counted === "1" ? "buy" : "liquidation", qty: BigInt(qty!), price: BigInt(price!) }; }));
      expect(got.toString()).toBe(want);
    }
    for (const row of of("profit")) {
      const b = row.indexOf("b"), d = row.indexOf("d"), w = row.indexOf("w"), n = (xs: string[]) => xs.map(BigInt);
      expect(percProfitValue({ balances: n(row.slice(b + 1, d)), deposits: n(row.slice(d + 1, w)), withdrawals: n(row.slice(w + 1)) }).toString(), row.join(" ")).toBe(row[1]);
    }
    expect(of("holders").length + of("volume").length + of("profit").length).toBe(1_500);
    // The floor of the trader-result number is exercised, not only stated.
    expect(of("profit").filter((r) => r[1] === "1").length).toBeGreaterThan(50);
  });
});
