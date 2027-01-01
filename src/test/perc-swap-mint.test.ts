/** What a coin's own account on Solana says about its amounts: a coin that wallets multiply, or that earns interest, is not swapped. */
import { describe, expect, it } from "vitest";
import { swapClockRead, swapMintRead } from "@/lib/perc-swap";
import { T22, mintBytes, mintWith, scaled } from "./perc-swap-kit";

const T1 = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", grows = { data: mintWith(10, new Uint8Array(52)) };

describe("what a coin's own account says about its amounts", () => {
  const clock = swapClockRead(mintBytes("clock"))!, is = (d: Uint8Array, at: number | null = clock) => swapMintRead(d, T22, at)!.even;
  it("reads the multiplier that counts now, from real accounts", () => {
    expect(clock).toBe(new DataView(mintBytes("clock").buffer).getInt32(32, true)); expect(swapClockRead(new Uint8Array(39))).toBeNull();
    // ANTHROPIC's first multiplier still says 1; the 10 that counts stands beside it since November.
    expect(is(mintBytes("ANTHROPIC"))).toBe(false); expect(is(mintBytes("NVDA"))).toBe(false); expect(is(mintBytes("ANTHROPIC"), null)).toBe(false);
  });
  it("only exactly 1 is 1, and a change that is near counts already", () => {
    expect(is(scaled(1, 0, 1))).toBe(true); expect(is(scaled(1, 0, 1), null)).toBe(true); expect(is(scaled(10, 100, 1), 200)).toBe(true); expect(is(scaled(10, 100, 1), 99)).toBe(false);
    for (const x of [1.0000000001, 0.9999999999, 0, -1, NaN, Infinity]) expect(is(scaled(1, 0, x)), String(x)).toBe(false);
    expect(is(scaled(1, 10_000, 10), 9_000)).toBe(true); expect(is(scaled(1, 10_000, 10), 9_500)).toBe(false); expect(is(scaled(1, 10_000, 10), 10_000)).toBe(false); expect(is(scaled(1, 10_000, 10), null)).toBe(false);
    expect(is(mintWith(25, new Uint8Array(40)))).toBe(false); expect(is(grows.data)).toBe(false); expect(swapMintRead(mintBytes("NVDA").slice(0, 82), T1)!.even).toBe(true);
  });
});
