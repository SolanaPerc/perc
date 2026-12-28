import { describe, expect, it } from "vitest";
import { PERC_TRIGGER_EXIT_SLIPPAGE_BPS, PERC_TRIGGER_MAX_OPEN, percTriggerDue, percTriggerPlan, percTriggerProblem, percTriggerSay, percTriggerWorst, type PercTrigger } from "@/lib/perc-triggers";

const U = 1_000_000n, t = (kind: PercTrigger["kind"], long: boolean, price: bigint, qty = 1n): PercTrigger => ({ kind, long, qty: qty * U, price: price * U });
const fmt = { qty: (v: bigint) => String(v / U), price: (v: bigint) => String(v / U) };

describe("when a waiting order is due", () => {
  it("a buy limit waits for a lower price, a sell limit for a higher one", () => {
    expect(percTriggerDue(t("limit", true, 90n), 91n * U)).toBe(false);
    expect(percTriggerDue(t("limit", true, 90n), 90n * U)).toBe(true);
    expect(percTriggerDue(t("limit", false, 110n), 109n * U)).toBe(false);
    expect(percTriggerDue(t("limit", false, 110n), 111n * U)).toBe(true);
  });
  it("a stop on a long sells when the price falls; on a short it buys when the price rises", () => {
    expect(percTriggerDue(t("stop", false, 90n), 95n * U)).toBe(false);
    expect(percTriggerDue(t("stop", false, 90n), 89n * U)).toBe(true);
    expect(percTriggerDue(t("stop", true, 110n), 105n * U)).toBe(false);
    expect(percTriggerDue(t("stop", true, 110n), 110n * U)).toBe(true);
  });
  it("a take-profit on a long sells when the price rises; on a short it buys when the price falls", () => {
    expect(percTriggerDue(t("take_profit", false, 120n), 119n * U)).toBe(false);
    expect(percTriggerDue(t("take_profit", false, 120n), 120n * U)).toBe(true);
    expect(percTriggerDue(t("take_profit", true, 80n), 81n * U)).toBe(false);
    expect(percTriggerDue(t("take_profit", true, 80n), 79n * U)).toBe(true);
  });
  it("is never due without a price", () => {
    expect(percTriggerDue(t("limit", true, 90n), 0n)).toBe(false);
  });
});

describe("what is sent", () => {
  it("a limit never accepts a price past its own; an exit accepts a bounded distance from the market price", () => {
    expect(percTriggerWorst(t("limit", true, 90n), 89n * U)).toBe(90n * U);
    expect(percTriggerWorst(t("limit", false, 110n), 112n * U)).toBe(110n * U);
    const sell = percTriggerWorst(t("stop", false, 90n), 100n * U);
    expect(sell).toBe((100n * U * BigInt(10_000 - PERC_TRIGGER_EXIT_SLIPPAGE_BPS)) / 10_000n);
    expect(percTriggerWorst(t("stop", true, 110n), 100n * U)).toBeGreaterThan(100n * U);
  });
  it("a stop or take-profit only reduces: cut to the position, and ended when the position is gone or on the other side", () => {
    expect(percTriggerPlan(t("stop", false, 90n, 5n), { long: true, size: 2n * U })).toEqual({ qty: 2n * U });
    expect(percTriggerPlan(t("take_profit", false, 120n, 1n), { long: true, size: 2n * U })).toEqual({ qty: 1n * U });
    expect(percTriggerPlan(t("stop", false, 90n), null)).toHaveProperty("end");
    expect(percTriggerPlan(t("stop", false, 90n), { long: false, size: U })).toHaveProperty("end");
  });
  it("a limit against the own position is cut to it, as every order is", () => {
    expect(percTriggerPlan(t("limit", false, 110n, 5n), { long: true, size: 2n * U })).toEqual({ qty: 2n * U });
    expect(percTriggerPlan(t("limit", true, 90n, 5n), null)).toEqual({ qty: 5n * U });
  });
});

describe("saving a waiting order", () => {
  const s = { mark: 100n * U, position: { long: true, size: 2n * U }, open: 0 };
  it("accepts orders on the waiting side of the market price", () => {
    expect(percTriggerProblem(t("limit", true, 90n), s)).toBeNull();
    expect(percTriggerProblem(t("stop", false, 90n), s)).toBeNull();
    expect(percTriggerProblem(t("take_profit", false, 120n), s)).toBeNull();
  });
  it("refuses one that would fire at once, an exit without a position or on the wrong side, and too many", () => {
    expect(percTriggerProblem(t("limit", true, 105n), s)).toMatch(/already/);
    expect(percTriggerProblem(t("stop", false, 105n), s)).toMatch(/already passed/);
    expect(percTriggerProblem(t("stop", false, 90n), { ...s, position: null })).toMatch(/none on this market/);
    expect(percTriggerProblem(t("stop", true, 110n), s)).toMatch(/must sell/);
    expect(percTriggerProblem(t("limit", true, 90n), { ...s, open: PERC_TRIGGER_MAX_OPEN })).toMatch(/Cancel one/);
    expect(percTriggerProblem(t("limit", true, 90n), { ...s, mark: 0n })).toMatch(/not read/);
    expect(percTriggerProblem({ ...t("limit", true, 90n), qty: 0n }, s)).toMatch(/size/);
  });
  it("says each order plainly", () => {
    expect(percTriggerSay(t("limit", true, 90n, 2n), "SOL", fmt)).toBe("Buy 2 SOL when the price is at or below $90");
    expect(percTriggerSay(t("stop", false, 90n, 2n), "SOL", fmt)).toBe("Sell up to 2 SOL to close when the price falls to $90");
    expect(percTriggerSay(t("take_profit", true, 80n), "SOL", fmt)).toBe("Buy up to 1 SOL to close when the price falls to $80");
  });
});
