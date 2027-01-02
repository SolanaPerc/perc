import { describe, expect, it } from "vitest";
import { PERC_ALERTS_MAX, percAlertDue, percAlertProblem, percAlertsFired, percAlertsLoad, type PercAlert, type PercAlertReading } from "@/lib/perc-alerts";

const U = 1_000_000n, M = "KmhgTep2JN4UvtGefrF9gyBHWnQ4fgx2TF5P9EBJNzT1", fmt = (v: bigint) => String(v / U);
const a = (over: Partial<PercAlert>): PercAlert => ({ id: "1", market: M, symbol: "SOL", kind: "above", price: (100n * U).toString(), percent: null, armed: true, firedAt: null, ...over });
const r = (over: Partial<PercAlertReading>): PercAlertReading => ({ mark: 90n * U, feed: 90n * U, feedAge: 5, feedLimit: 120, liquidation: null, long: null, ...over });

describe("alerts", () => {
  it("a price alert fires at or past its level and not before", () => {
    expect(percAlertDue(a({}), r({ feed: 99n * U }), fmt)).toBeNull();
    expect(percAlertDue(a({}), r({ feed: 100n * U }), fmt)).toBe("SOL perp is at $100, at or above your $100 alert.");
    expect(percAlertDue(a({ kind: "below", price: (80n * U).toString() }), r({ feed: 79n * U }), fmt)).toMatch(/at or below your \$80/);
    expect(percAlertDue(a({ kind: "below", price: (80n * U).toString() }), r({ feed: 81n * U }), fmt)).toBeNull();
  });
  it("a price alert follows the price feed, never the price the engine stored earlier", () => {
    expect(percAlertDue(a({}), r({ mark: 150n * U, feed: 90n * U }), fmt)).toBeNull();
    expect(percAlertDue(a({}), r({ mark: 150n * U, feed: null }), fmt)).toBeNull();
  });
  it("never fires on a number that was not read, or when switched off", () => {
    expect(percAlertDue(a({}), r({ feed: null }), fmt)).toBeNull();
    expect(percAlertDue(a({ kind: "feed_stale" }), r({ feedAge: null }), fmt)).toBeNull();
    expect(percAlertDue(a({ kind: "near_liquidation", percent: 5 }), r({ mark: 100n * U, liquidation: null, long: true }), fmt)).toBeNull();
    expect(percAlertDue(a({ armed: false }), r({ feed: 200n * U }), fmt)).toBeNull();
  });
  it("a stale-feed alert fires only past the engine's limit", () => {
    expect(percAlertDue(a({ kind: "feed_stale" }), r({ feedAge: 120 }), fmt)).toBeNull();
    expect(percAlertDue(a({ kind: "feed_stale" }), r({ feedAge: 121 }), fmt)).toMatch(/stale/);
    // A market whose price is posted inside each order never raises the stale alert.
    expect(percAlertDue(a({ kind: "feed_stale" }), r({ feedAge: 18_000, feedLimit: 150, postedWithOrder: true }), fmt)).toBeNull();
  });
  it("a liquidation alert fires within the chosen distance, for longs and shorts", () => {
    const near = a({ kind: "near_liquidation", percent: 5 });
    expect(percAlertDue(near, r({ mark: 100n * U, liquidation: 90n * U, long: true }), fmt)).toBeNull();
    expect(percAlertDue(near, r({ mark: 100n * U, liquidation: 96n * U, long: true }), fmt)).toMatch(/4\.00% from/);
    expect(percAlertDue(near, r({ mark: 100n * U, liquidation: 103n * U, long: false }), fmt)).toMatch(/3\.00% from/);
    expect(percAlertDue(near, r({ mark: 100n * U, liquidation: 101n * U, long: true }), fmt)).toMatch(/0\.00% from/);
  });
  it("refuses an alert without a usable level, and more than the device keeps", () => {
    expect(percAlertProblem({ kind: "above", price: null, percent: null }, 0)).toMatch(/price/);
    expect(percAlertProblem({ kind: "near_liquidation", price: null, percent: 80 }, 0)).toMatch(/between/);
    expect(percAlertProblem({ kind: "feed_stale", price: null, percent: null }, 0)).toBeNull();
    expect(percAlertProblem({ kind: "feed_stale", price: null, percent: null }, PERC_ALERTS_MAX)).toMatch(/Remove one/);
  });
  it("a fired alert switches off; damaged storage loads as no alerts", () => {
    const after = percAlertsFired([a({}), a({ id: "2" })], ["1"], 5);
    expect(after.map((x) => x.armed)).toEqual([false, true]);
    expect(after[0]!.firedAt).toBe(5);
    expect(percAlertsLoad("nope")).toEqual([]);
    expect(percAlertsLoad(JSON.stringify([a({}), { id: "x", market: "bad", symbol: "S", kind: "above" }, a({ id: "3", symbol: "<b>SOL" })]))).toEqual([a({}), a({ id: "3", symbol: "bSOL" })]);
  });
});
