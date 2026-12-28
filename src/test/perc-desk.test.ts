import { describe, expect, it } from "vitest";
import { PERC_FAV_MAX, PERC_RECENT_MAX, percAfterOrder, percDeskRead, percDeskSort, percFavToggle, percRecentPush } from "@/lib/perc-desk";

const A = "KmhgTep2JN4UvtGefrF9gyBHWnQ4fgx2TF5P9EBJNzT1", B = "3PAK7dqyJwfuVSHXFpEcbyqrGFmAqCGh3J5qpbkgZsF7", C = "CD8iXoY6WgHvmmeULEcu1KdecKsEGucxD7YfkGEEnG4H", U = 1_000_000n;

describe("favourite and recent markets", () => {
  it("reads only real addresses and survives damaged storage", () => {
    expect(percDeskRead(null)).toEqual({ favs: [], recent: [] });
    expect(percDeskRead("{oops")).toEqual({ favs: [], recent: [] });
    expect(percDeskRead(JSON.stringify({ favs: [A, "<script>", A, 7], recent: "x" }))).toEqual({ favs: [A], recent: [] });
  });
  it("toggles a favourite and caps the list", () => {
    const one = percFavToggle({ favs: [], recent: [] }, A);
    expect(one.favs).toEqual([A]);
    expect(percFavToggle(one, B).favs).toEqual([B, A]);
    expect(percFavToggle(one, A).favs).toEqual([]);
    expect(percFavToggle(one, "nope")).toBe(one);
    expect(PERC_FAV_MAX).toBeGreaterThan(1);
  });
  it("keeps the newest opened market first, without repeats, up to the cap", () => {
    let d: { favs: string[]; recent: string[] } = { favs: [], recent: [] };
    for (const m of [A, B, A]) d = percRecentPush(d, m);
    expect(d.recent).toEqual([A, B]);
    expect(d.recent.length).toBeLessThanOrEqual(PERC_RECENT_MAX);
  });
  it("lists favourites first, then recent, then the rest in their given order", () => {
    const markets = [{ market: A }, { market: B }, { market: C }];
    expect(percDeskSort(markets, { favs: [C], recent: [B] }).map((m) => m.market)).toEqual([C, B, A]);
    expect(percDeskSort(markets, { favs: [], recent: [] }).map((m) => m.market)).toEqual([A, B, C]);
  });
});

describe("the account after an order, as an estimate", () => {
  const base = { equity: 100n * U, mark: 100n * U, feeBps: 10n, mmBps: 500n };
  it("opening a long takes the fee and gives a liquidation price below the market price", () => {
    const r = percAfterOrder({ ...base, position: null, long: true, size: 5n * U })!;
    expect(r.fee).toBe(500_000n); // 500 notional at 0.10%
    expect(r.equity).toBe(99_500_000n);
    expect(r.position).toEqual({ long: true, size: 5n * U });
    // (500 - 99.5) / (5 * 0.95) = 84.315789
    expect(r.liquidation).toBe(84_315_789n);
  });
  it("a short's liquidation price is above the market price", () => {
    const r = percAfterOrder({ ...base, position: null, long: false, size: 5n * U })!;
    // (500 + 99.5) / (5 * 1.05) = 114.190476
    expect(r.liquidation).toBe(114_190_476n);
  });
  it("adding to a position grows it; an opposite order only reduces it, never flips", () => {
    expect(percAfterOrder({ ...base, position: { long: true, size: 2n * U }, long: true, size: 1n * U })!.position).toEqual({ long: true, size: 3n * U });
    expect(percAfterOrder({ ...base, position: { long: true, size: 2n * U }, long: false, size: 1n * U })!.position).toEqual({ long: true, size: 1n * U });
    const closed = percAfterOrder({ ...base, position: { long: true, size: 2n * U }, long: false, size: 9n * U })!;
    expect(closed.position).toBeNull();
    expect(closed.liquidation).toBeNull();
    expect(closed.fee).toBe(200_000n);
  });
  it("gives nothing without a size or a price, and no liquidation price without equity", () => {
    expect(percAfterOrder({ ...base, position: null, long: true, size: 0n })).toBeNull();
    expect(percAfterOrder({ ...base, mark: 0n, position: null, long: true, size: U })).toBeNull();
    expect(percAfterOrder({ ...base, equity: 0n, position: null, long: true, size: U })!.liquidation).toBeNull();
  });
});
