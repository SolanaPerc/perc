import { describe, expect, it } from "vitest";
import { percPlay } from "@/lib/perc-play";

describe("percPlay", () => {
  it("multiplies a move by the leverage", () => {
    const r = percPlay({ margin: 100, leverage: 10, movePct: 5, long: true });
    expect(r.size).toBe(1000);
    expect(r.pnl).toBe(50);
    expect(r.left).toBe(150);
    expect(r.returnPct).toBe(50);
    expect(r.wiped).toBe(false);
  });
  it("turns the same move into a loss for a short", () => {
    expect(percPlay({ margin: 100, leverage: 10, movePct: 5, long: false }).pnl).toBe(-50);
  });
  it("never loses more than the margin, and says when it is gone", () => {
    const r = percPlay({ margin: 100, leverage: 10, movePct: -10, long: true });
    expect(r.wiped).toBe(true);
    expect(r.left).toBe(0);
    expect(percPlay({ margin: 100, leverage: 20, movePct: -25, long: true }).pnl).toBe(-100);
    expect(percPlay({ margin: 100, leverage: 10, movePct: -9.5, long: true }).wiped).toBe(false);
  });
  it("puts the wipe-out move at one over the leverage", () => {
    expect(percPlay({ margin: 100, leverage: 20, movePct: 0, long: true }).wipeMovePct).toBe(5);
    expect(percPlay({ margin: 100, leverage: 2, movePct: 0, long: true }).wipeMovePct).toBe(50);
  });
});
