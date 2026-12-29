import { describe, expect, it } from "vitest";
import { PERC_FILL_RECORD, PERC_WITHDRAW_TERMS, percFreshness, percOrderPreview } from "@/lib/perc-preview";
import { PERC_TRIGGER_EVERY_MINUTES, PERC_TRIGGER_FACTS } from "@/lib/perc-triggers";

const U = 1_000_000n;
// A SOL market at $100, 10x: 10% to open, 5% liquidation margin, 0.1% fee, at least 1 unit of margin.
const market = { mark: 100n * U, feeBps: 10n, imBps: 1_000n, mmBps: 500n, minMargin: 1n * U, maxFillQty: 5n * U };

describe("order preview arithmetic", () => {
  it("prices an opening long from the market price, the fee rate and the chosen limit", () => {
    const p = percOrderPreview({ ...market, long: true, size: 2n * U, position: null, free: 50n * U, locked: 0n, slippageBps: 50 })!;
    expect(p.qty).toBe(2n * U);
    expect(p.value).toBe(200n * U);          // 2 SOL at $100
    expect(p.fee).toBe(200_000n);            // 0.1% of 200
    expect(p.limit).toBe(100_500_000n);      // 0.5% above $100
    expect(p.slippageCost).toBe(1n * U);     // 2 x $0.50
    expect(p.margin).toBe(20n * U);          // 10% of 200
    expect(p.freeAfter).toBe(50n * U - 20n * U - 200_000n);
    expect(p.fits).toBe(true);
    expect(p.position).toEqual({ long: true, size: 2n * U });
  });
  it("puts a short's limit below the market price", () => {
    const p = percOrderPreview({ ...market, long: false, size: 1n * U, position: null, free: 50n * U, locked: 0n, slippageBps: 100 })!;
    expect(p.limit).toBe(99n * U);
    expect(p.slippageCost).toBe(1n * U);
  });
  it("cuts an order against the trader's own position to that position, locks no new margin and gives no free-after figure", () => {
    const p = percOrderPreview({ ...market, long: false, size: 9n * U, position: { long: true, size: 3n * U }, free: 5n * U, locked: 30n * U, slippageBps: 50 })!;
    expect(p).toMatchObject({ qty: 3n * U, reduces: true, cut: true, margin: 0n, freeAfter: null, position: null, liquidation: null });
    expect(p.fits).toBe(true);
  });
  it("says when an opening order is larger than one order may be", () => {
    const p = percOrderPreview({ ...market, long: true, size: 6n * U, position: null, free: 500n * U, locked: 0n, slippageBps: 50 })!;
    expect(p.fits).toBe(false);
    expect(p.largest).toBe(5n * U);
  });
  it("never shows a negative free balance", () => {
    expect(percOrderPreview({ ...market, long: true, size: 2n * U, position: null, free: 1n * U, locked: 0n, slippageBps: 50 })!.freeAfter).toBe(0n);
  });
  it("gives the liquidation price of the position the order would leave", () => {
    // 2 SOL long on 50 of equity less the fee: liquidated where equity falls to 5% of the position's value.
    const p = percOrderPreview({ ...market, long: true, size: 2n * U, position: null, free: 50n * U, locked: 0n, slippageBps: 50 })!;
    expect(p.liquidation).toBe(((200n * U * U - (50n * U - 200_000n) * U) * 10_000n) / (2n * U * 9_500n));
    expect(p.liquidation! < market.mark).toBe(true);
  });
  it("has nothing to say without a size or a market price", () => {
    expect(percOrderPreview({ ...market, long: true, size: 0n, position: null, free: 1n, locked: 0n, slippageBps: 50 })).toBeNull();
    expect(percOrderPreview({ ...market, mark: 0n, long: true, size: 1n, position: null, free: 1n, locked: 0n, slippageBps: 50 })).toBeNull();
  });
});

describe("price freshness", () => {
  it("never calls an unread feed fresh", () => {
    expect(percFreshness({ read: false, age: 3, paused: false })).toBe("unread");
    expect(percFreshness({ read: true, age: null, paused: false })).toBe("unread");
  });
  it("follows the market's own pause", () => {
    expect(percFreshness({ read: true, age: 3, paused: false })).toBe("fresh");
    expect(percFreshness({ read: true, age: 500, paused: true })).toBe("paused");
  });
});

describe("wording about fills, withdrawals and waiting orders", () => {
  const all = [PERC_FILL_RECORD, ...PERC_WITHDRAW_TERMS, ...PERC_TRIGGER_FACTS.map((f) => `${f.title} ${f.text}`)].join(" ");
  it("never calls anything instant or guaranteed", () => { expect(all).not.toMatch(/\binstant|guarantee[sd]?\b/i); });
  it("says the fill price is not in the transaction", () => { expect(PERC_FILL_RECORD).toContain("not a field of the transaction"); });
  it("says how often waiting orders are looked at, who holds the key and that there is no reduce-only setting", () => {
    expect(all).toContain(`Every ${PERC_TRIGGER_EVERY_MINUTES} minutes`);
    expect(all).toContain("which the site holds");
    expect(all).toContain("no reduce-only setting");
    expect(all).toContain("nothing rests in a market");
  });
});

describe("what a price move does to the position after the order", () => {
  it("values a 1% move at one hundredth of the position's worth, whichever way it goes", () => {
    const p = percOrderPreview({ ...market, long: true, size: 2n * U, position: null, free: 50n * U, locked: 0n, slippageBps: 50 })!;
    expect(p.onePercent).toBe(2n * U);   // 2 SOL at $100 is $200; 1% of it is $2
    const added = percOrderPreview({ ...market, long: true, size: 1n * U, position: { long: true, size: 3n * U }, free: 50n * U, locked: 30n * U, slippageBps: 50 })!;
    expect(added.onePercent).toBe(4n * U); // the whole position after the order, 4 SOL
  });
  it("is zero for an order that closes the position", () => {
    const p = percOrderPreview({ ...market, long: false, size: 3n * U, position: { long: true, size: 3n * U }, free: 20n * U, locked: 30n * U, slippageBps: 50 })!;
    expect(p.position).toBeNull();
    expect(p.onePercent).toBe(0n);
    expect(p.roomBps).toBeNull();
  });
  it("measures the room before liquidation from the same estimate the screen shows", () => {
    // Long 2 SOL at $100 with $49.80 left after the fee: liquidation where 2p - 200 + 49.8 = 5% of 2p, p = 150.2 / 1.9.
    const p = percOrderPreview({ ...market, long: true, size: 2n * U, position: null, free: 50n * U, locked: 0n, slippageBps: 50 })!;
    expect(p.liquidation).toBe(79_052_631n);
    expect(p.roomBps).toBe(2_094n);       // 20.94% below $100
    const short = percOrderPreview({ ...market, long: false, size: 2n * U, position: null, free: 50n * U, locked: 0n, slippageBps: 50 })!;
    expect(short.liquidation).toBe(118_952_380n); // (200 + 49.8) / 2.1
    expect(short.roomBps).toBe(1_895n);
  });
});
