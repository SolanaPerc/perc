import { describe, expect, it } from "vitest";
import { PERC_TX_STAGES, percConnection, percDraftRead, percDraftSave, percImpactBps, percImpactWords, percTicketBlock } from "@/lib/perc-ticket";

const ok = { online: true, connected: true, read: true, unread: false, active: true, paused: false, unsettled: false, busy: false, runsPool: false, hasAccount: true, typed: true, sizeProblem: null, unit: "USDC", symbol: "SOL" };

describe("why an order cannot be sent", () => {
  it("a usable ticket has no reason", () => expect(percTicketBlock(ok)).toBeNull());
  it("gives the most fundamental reason first", () => {
    expect(percTicketBlock({ ...ok, online: false, connected: false, paused: true })).toMatch(/offline/);
    expect(percTicketBlock({ ...ok, connected: false, paused: true })).toMatch(/Connect a wallet/);
    expect(percTicketBlock({ ...ok, unsettled: true, paused: true })).toMatch(/not settled/);
    expect(percTicketBlock({ ...ok, read: false, unread: true })).toMatch(/not answering/);
    expect(percTicketBlock({ ...ok, read: false })).toMatch(/Reading the market/);
    expect(percTicketBlock({ ...ok, paused: true, hasAccount: false })).toMatch(/SOL price is too old/);
    expect(percTicketBlock({ ...ok, hasAccount: false, typed: false })).toBe("Deposit USDC into your trading account on this market first.");
    expect(percTicketBlock({ ...ok, sizeProblem: "Too big." })).toBe("Too big.");
    expect(percTicketBlock({ ...ok, typed: false })).toMatch(/Enter a size/);
  });
  it("a market the wallet runs, or one winding down, says so", () => {
    expect(percTicketBlock({ ...ok, runsPool: true })).toMatch(/runs this market/);
    expect(percTicketBlock({ ...ok, active: false })).toMatch(/winding down/);
  });
});

describe("connection status", () => {
  const now = 1_000_000;
  it("is live only on a recent reading", () => {
    expect(percConnection({ online: true, unread: false, lastReadAt: now - 2_000, now }).state).toBe("live");
    expect(percConnection({ online: true, unread: false, lastReadAt: now - 12_000, now }).state).toBe("slow");
    expect(percConnection({ online: true, unread: false, lastReadAt: now - 30_000, now }).state).toBe("lost");
    expect(percConnection({ online: true, unread: true, lastReadAt: now - 2_000, now }).state).toBe("lost");
  });
  it("never calls an unread market connected", () => {
    expect(percConnection({ online: true, unread: false, lastReadAt: 0, now }).state).toBe("slow");
    expect(percConnection({ online: true, unread: true, lastReadAt: 0, now }).state).toBe("lost");
    expect(percConnection({ online: false, unread: false, lastReadAt: now, now }).state).toBe("offline");
  });
});

describe("price impact of a rehearsed fill", () => {
  it("counts against the trader on both sides", () => {
    expect(percImpactBps({ long: true, mark: 100_000_000n, fill: 100_050_000n })).toBe(5);
    expect(percImpactBps({ long: false, mark: 100_000_000n, fill: 99_950_000n })).toBe(5);
    expect(percImpactBps({ long: true, mark: 100_000_000n, fill: 99_900_000n })).toBe(-10);
  });
  it("is unknown without a rehearsal, never zero", () => {
    expect(percImpactBps({ long: true, mark: 100_000_000n, fill: null })).toBeNull();
    expect(percImpactBps({ long: true, mark: 0n, fill: 5n })).toBeNull();
    expect(percImpactWords(null)).toBe("Not rehearsed");
    expect(percImpactWords(5)).toBe("0.05% worse than the market price");
    expect(percImpactWords(-10)).toBe("0.10% better than the market price");
    expect(percImpactWords(0)).toBe("None");
  });
});

describe("the typed order kept across a reload", () => {
  const d = { mode: "money" as const, size: "25.5", lev: 3, slippage: 50, amount: "" };
  it("round-trips", () => expect(percDraftRead(percDraftSave(d), [10, 50, 100])).toEqual(d));
  it("drops anything that is not a typed number or an offered choice", () => {
    expect(percDraftRead(percDraftSave({ ...d, size: "<script>" }), [50])).toBeNull();
    expect(percDraftRead(percDraftSave({ ...d, slippage: 5000 }), [10, 50, 100])).toBeNull();
    expect(percDraftRead(percDraftSave({ ...d, lev: 500 }), [50])).toBeNull();
    expect(percDraftRead("{", [50])).toBeNull();
    expect(percDraftRead(null, [50])).toBeNull();
    expect(percDraftRead(JSON.stringify({ ...d, mode: "x" }), [50])).toBeNull();
  });
  it("keeps only what was typed", () => expect(Object.keys(JSON.parse(percDraftSave(d))).sort()).toEqual(["amount", "lev", "mode", "size", "slippage"]));
});

it("the steps run check, sign, sent, done", () => expect(PERC_TX_STAGES.map((s) => s.id)).toEqual(["check", "sign", "sent", "done"]));
