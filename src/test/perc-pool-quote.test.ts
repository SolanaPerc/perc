import { describe, expect, it } from "vitest";
import { percPoolQuote } from "@/lib/perp-trade";

describe("percPoolQuote", () => {
  it("quotes the base spread either side of the feed price", () => {
    expect(percPoolQuote(60_000_000n, 5n)).toEqual({ buy: 60_030_000n, sell: 59_970_000n });
  });
  it("never rounds a buy below or a sell above the spread", () => {
    const q = percPoolQuote(59_471_333n, 5n);
    expect(q.buy).toBe(59_501_069n);
    expect(q.sell).toBe(59_441_598n);
  });
});
