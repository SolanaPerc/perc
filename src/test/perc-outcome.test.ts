import { describe, expect, it } from "vitest";
import { percConfirm, percSettle } from "@/lib/perp-confirm";
import { PERC_OUTCOME_WORDS, percOutcome, percUnsettledRead, percUnsettledSave, type PercUnsettled } from "@/lib/perc-outcome";

type Status = { err: unknown; confirmationStatus?: string } | null;
/** A stand-in for the chain connection: each look takes the next scripted answer; "down" is a failed request. */
function chain(script: (Status | "down")[], height: number | "down" = 100, history: Status | "down" = null) {
  let looks = 0;
  const conn = {
    getSignatureStatuses: async (_s: string[], o?: { searchTransactionHistory?: boolean }) => {
      if (o?.searchTransactionHistory) { if (history === "down") throw new Error("Failed to fetch"); return { value: [history] }; }
      const next = script[Math.min(looks++, script.length - 1)];
      if (next === "down") throw new Error("Failed to fetch");
      return { value: [next ?? null] };
    },
    getBlockHeight: async () => { if (height === "down") throw new Error("Failed to fetch"); return height; },
  };
  return { conn: conn as never, looks: () => looks };
}
const quick = { wait: async () => {}, patience: 5 };

describe("what happened to a sent transaction", () => {
  it("is confirmed only on a confirmed or finalized status without an error", () => {
    expect(percOutcome({ status: { err: null, confirmationStatus: "confirmed" }, blockHeight: 1, lastValidBlockHeight: 9, searched: false })).toBe("confirmed");
    expect(percOutcome({ status: { err: null, confirmationStatus: "finalized" }, blockHeight: 1, lastValidBlockHeight: 9, searched: false })).toBe("confirmed");
    expect(percOutcome({ status: { err: null, confirmationStatus: "processed" }, blockHeight: 1, lastValidBlockHeight: 9, searched: false })).toBe("pending");
  });
  it("is failed whenever Solana recorded an error, however far it got", () => {
    expect(percOutcome({ status: { err: { InstructionError: [0, "Custom"] }, confirmationStatus: "processed" }, blockHeight: 1, lastValidBlockHeight: 9, searched: false })).toBe("failed");
    expect(percOutcome({ status: { err: "x", confirmationStatus: "finalized" }, blockHeight: 99, lastValidBlockHeight: 9, searched: true })).toBe("failed");
  });
  it("is expired only when its window has closed and Solana's history holds nothing", () => {
    const o = { status: null, lastValidBlockHeight: 9 };
    expect(percOutcome({ ...o, blockHeight: 10, searched: true })).toBe("expired");
    expect(percOutcome({ ...o, blockHeight: 10, searched: false })).toBe("pending"); // history not asked: it may have landed
    expect(percOutcome({ ...o, blockHeight: 9, searched: true })).toBe("pending");   // the window is still open
    expect(percOutcome({ ...o, blockHeight: null, searched: true })).toBe("pending"); // the height was not read
  });
  it("never tells the trader to send again while the first one can still land", () => {
    expect(PERC_OUTCOME_WORDS.pending).toMatch(/do not send it again/i);
    expect(PERC_OUTCOME_WORDS.pending).not.toMatch(/try again/i);
    expect(PERC_OUTCOME_WORDS.expired).toMatch(/nothing changed/i);
  });
});

describe("waiting for a sent transaction", () => {
  it("keeps waiting through a failed request instead of calling the transaction unsent", async () => {
    const c = chain(["down", "down", null, { err: null, confirmationStatus: "confirmed" }]);
    await expect(percConfirm(c.conn, "sig", 200, quick)).resolves.toEqual({ err: null });
  });
  it("reports Solana's error for a transaction that failed", async () => {
    const c = chain([null, { err: { InstructionError: [1, { Custom: 104 }] }, confirmationStatus: "confirmed" }]);
    await expect(percConfirm(c.conn, "sig", 200, quick)).resolves.toEqual({ err: { InstructionError: [1, { Custom: 104 }] } });
  });
  it("says expired only after the window closed with nothing in the history", async () => {
    await expect(percConfirm(chain([null], 201, null).conn, "sig", 200, quick)).rejects.toThrow(/block height exceeded/);
  });
  it("finds a transaction that landed just before its window closed", async () => {
    await expect(percConfirm(chain([null], 201, { err: null, confirmationStatus: "finalized" }).conn, "sig", 200, quick)).resolves.toEqual({ err: null });
  });
  it("gives up as unsettled, with the signature, when Solana cannot be read at all", async () => {
    const c = chain(["down"], "down");
    const e = await percConfirm(c.conn, "5ig", 200, quick).catch((x: unknown) => x) as Error & { signature?: string; lastValidBlockHeight?: number };
    expect(e.name).toBe("PercUnsettled");
    expect(e.signature).toBe("5ig");
    expect(e.lastValidBlockHeight).toBe(200);
    expect(c.looks()).toBe(5); // bounded: it does not ask forever
  });
  it("does not call a transaction expired when the history could not be read", async () => {
    const e = await percConfirm(chain([null], 201, "down").conn, "sig", 200, quick).catch((x: unknown) => x) as Error;
    expect(e.name).toBe("PercUnsettled");
  });
  it("a single look answers pending, confirmed, failed or expired and sends nothing", async () => {
    expect((await percSettle(chain([null], 100).conn, "s", 200)).outcome).toBe("pending");
    expect((await percSettle(chain([{ err: null, confirmationStatus: "confirmed" }]).conn, "s", 200)).outcome).toBe("confirmed");
    expect((await percSettle(chain([{ err: "bad" }]).conn, "s", 200)).outcome).toBe("failed");
    expect((await percSettle(chain([null], 201, null).conn, "s", 200)).outcome).toBe("expired");
  });
});

describe("an unsettled transaction kept for this visit", () => {
  const A = "8zWqR3vT1Qm5k2nF7pXcYb9LhJdG4sEaUoNiVtKwDA6P", B = "9FzNMBnpfJ5whdxnj4LxNqRJRtvzKMrZKk5u39DwATtJ", M = "4hEoQ1x2y3z4A5B6C7D8E9F1G2H3J4K5L6M7N8P9BJ1Y";
  const sig = "5".repeat(88), kept: PercUnsettled = { signature: sig, lastValidBlockHeight: 200, wallet: A, market: M, what: "Buy 1 SOL", at: 1_800_000_000 };
  it("comes back only for the wallet and market it was sent from", () => {
    const text = percUnsettledSave(kept);
    expect(percUnsettledRead(text, A, M)).toEqual(kept);
    expect(percUnsettledRead(text, B, M)).toBeNull();
    expect(percUnsettledRead(text, A, B)).toBeNull();
    expect(percUnsettledRead(text, null, M)).toBeNull();
  });
  it("reads damaged or foreign text as nothing", () => {
    for (const bad of [null, "", "{", "[]", JSON.stringify({ ...kept, signature: "not a signature!" }), JSON.stringify({ ...kept, lastValidBlockHeight: -1 }), JSON.stringify({ ...kept, what: "x".repeat(500) })]) expect(percUnsettledRead(bad, A, M)).toBeNull();
  });
});
