// @vitest-environment node
import { describe, expect, it } from "vitest";
import txs from "./fixtures/perc-activity-txs.json";
import accounts from "./fixtures/perp-trade-accounts.json";
import { percActivityRead, percBoard, percChartPoints, type PercTxJson } from "@/lib/perp-activity";
import { percFeedPaused } from "@/lib/perp-trade";

// Real mainnet transactions of the first PERC market (27 Dec 2026).
const MARKET = "KmhgTep2JN4UvtGefrF9gyBHWnQ4fgx2TF5P9EBJNzT", TRADER = "9i8o8YLf9anPuCX3EoAtf9xsdo8cCgSZJyysDfcPuYGi", ACCOUNT = "AsSH5NoHiy4EVma6LwaAS7nXgtJYrG4ZGHHtHXscPtHL";
const tx = (name: keyof typeof txs) => txs[name] as unknown as PercTxJson;

describe("PERC activity read from Solana transactions", () => {
  it("reads the first market's real long: side, size, wallet and the market price the pool was asked at", () => {
    expect(percActivityRead(tx("long"), MARKET)).toEqual([{ idx: 2, kind: "buy", wallet: TRADER, account: ACCOUNT, qty: 100_000n, price: 60_577_598n }]);
  });
  it("reads the real short as a sell", () => {
    const rows = percActivityRead(tx("short"), MARKET);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "sell", wallet: TRADER, qty: 100_000n });
    expect(rows[0]!.price! > 50_000_000n && rows[0]!.price! < 70_000_000n).toBe(true);
  });
  it("reads the runner's real mainnet takeover as one liquidation of a long, not as a liquidation plus a trade", () => {
    expect(percActivityRead(tx("takeover"), MARKET)).toEqual([{ idx: 1, kind: "liq_long", wallet: null, account: "CKc13rd4XprcrnpuH3hx1NMsTA7sLMsFJzs9NJrNSwp5", qty: 110_000n, price: 60_988_801n }]);
  });
  it("reports nothing for a withdrawal, for another market or for a failed transaction", () => {
    expect(percActivityRead(tx("withdraw"), MARKET)).toEqual([]);
    expect(percActivityRead(tx("long"), TRADER)).toEqual([]);
    const failed = structuredClone(txs.long) as unknown as NonNullable<PercTxJson>;
    failed.meta!.err = { InstructionError: [2, { Custom: 130 }] };
    expect(percActivityRead(failed, MARKET)).toEqual([]);
    expect(percActivityRead(null, MARKET)).toEqual([]);
  });
  it("keeps one chart value per second, oldest first, and drops unreadable prices", () => {
    expect(percChartPoints([{ time: 20, price: "61000000" }, { time: 10, price: "60000000" }, { time: 20, price: "61500000" }, { time: 30, price: "x" }, { time: 40, price: "0" }])).toEqual([{ time: 10, value: 60 }, { time: 20, value: 61.5 }]);
  });
  it("shows the pool apart from traders on the board", () => {
    const k = accounts.keys, data = (n: keyof typeof accounts.accounts) => new Uint8Array(Buffer.from(accounts.accounts[n].data, "base64"));
    const board = percBoard([{ address: k.pool, data: data("pool") }, { address: k.trader, data: data("trader") }, { address: "junk", data: new Uint8Array(976) }], k.market, k.pool, { insurance: 5n, oiLong: 1n, oiShort: 1n }, "now");
    expect(board.positions.map((p) => p.account)).toEqual([k.trader]);
    expect(board.positions[0]).toMatchObject({ long: true, size: "1000000" });
    expect(board.pool).toMatchObject({ long: false, size: "1000000" });
    expect(board.insurance).toBe("5");
  });
});

describe("stale price feed", () => {
  it("pauses orders once the feed is older than two minutes, and never judges an unread feed", () => {
    expect(percFeedPaused(1_000, 1_120)).toBe(false);
    expect(percFeedPaused(1_000, 1_121)).toBe(true);
    expect(percFeedPaused(null, 5_000)).toBe(false);
    expect(percFeedPaused(1_000, 0)).toBe(false);
  });
});
