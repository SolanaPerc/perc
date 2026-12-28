import { describe, expect, it } from "vitest";
import { PERC_WALLETLESS_NEED_LAMPORTS, percWalletlessCanReturn, percWalletlessNext, percWalletlessOutProblem, type PercWalletlessState } from "@/lib/perc-walletless";

const next = (state: PercWalletlessState, o: Partial<{ funded: boolean; sent: "confirmed" | "failed" | "unknown" | null; expired: boolean }> = {}) => percWalletlessNext({ state, funded: false, sent: null, expired: false, ...o });
describe("walletless coin launch order", () => {
  it("asks for 0.06 SOL and launches only once it is there", () => {
    expect(PERC_WALLETLESS_NEED_LAMPORTS).toBe(60_000_000n);
    expect(next("awaiting")).toEqual({ act: "wait" });
    expect(next("awaiting", { funded: true })).toEqual({ act: "launch" });
  });
  it("never builds a new transaction while one is in flight", () => {
    for (const s of ["launching", "buying", "sweeping", "returning"] as const) expect(next(s, { sent: "unknown", funded: true })).toEqual({ act: "wait" });
  });
  it("goes launch, first buy, hand-over in that order", () => {
    expect(next("launching", { sent: "confirmed" })).toEqual({ act: "move", state: "launched" });
    expect(next("launched")).toEqual({ act: "buy" });
    expect(next("buying", { sent: "confirmed" })).toEqual({ act: "move", state: "bought" });
    expect(next("bought")).toEqual({ act: "sweep" });
    expect(next("sweeping", { sent: "confirmed" })).toEqual({ act: "move", state: "done" });
    expect(next("done", { funded: true })).toEqual({ act: "none" });
    expect(next("returned", { funded: true })).toEqual({ act: "none" });
  });
  it("retries a launch or hand-over that did not land, and never repeats a first buy", () => {
    expect(next("launching", { sent: "failed" })).toMatchObject({ act: "move", state: "awaiting" });
    expect(next("launching", { sent: "unknown", expired: true })).toMatchObject({ act: "move", state: "awaiting" });
    expect(next("sweeping", { sent: "unknown", expired: true })).toEqual({ act: "move", state: "bought" });
    expect(next("buying", { sent: "failed" })).toMatchObject({ act: "move", state: "bought" });
    expect(next("buying", { sent: "unknown", expired: true })).toMatchObject({ act: "move", state: "bought" });
  });
  it("returns SOL only before the launch is sent", () => {
    expect(percWalletlessCanReturn("awaiting")).toBe(true);
    for (const s of ["launching", "launched", "buying", "bought", "sweeping", "done", "returning", "returned"] as const) expect(percWalletlessCanReturn(s)).toBe(false);
  });
});

describe("what a one-time address may sign on the way out", () => {
  const payer = "PAYER", receiver = "RECEIVER", account = "RECEIVER_ACCOUNT", w = { payer, receiver, receiverAccount: account };
  const SYSTEM = "11111111111111111111111111111111", ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", T22 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
  const sol = (to: string, from = payer) => ({ program: SYSTEM, accounts: [from, to], data: new Uint8Array([2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]) });
  const open = (owner: string, acct = account) => ({ program: ATA, accounts: [payer, acct, owner, "MINT"], data: new Uint8Array([1]) });
  const coins = (to: string) => ({ program: T22, accounts: ["SOURCE", "MINT", to, payer], data: new Uint8Array([12, 1, 0, 0, 0, 0, 0, 0, 0, 6]) });
  const close = (to: string) => ({ program: T22, accounts: ["SOURCE", to, payer], data: new Uint8Array([9]) });
  it("accepts coins and SOL going to the receiver named at the start", () => {
    expect(percWalletlessOutProblem([open(receiver), coins(account), close(payer), sol(receiver)], w)).toBeNull();
    expect(percWalletlessOutProblem([sol(receiver)], { ...w, receiverAccount: null })).toBeNull();
  });
  it("refuses any other destination, any other instruction and an empty transaction", () => {
    expect(percWalletlessOutProblem([sol("SOMEONE")], w)).not.toBeNull();
    expect(percWalletlessOutProblem([open("SOMEONE"), coins(account), sol(receiver)], w)).not.toBeNull();
    expect(percWalletlessOutProblem([open(receiver), coins("OTHER_ACCOUNT"), sol(receiver)], w)).not.toBeNull();
    expect(percWalletlessOutProblem([close("SOMEONE"), sol(receiver)], w)).not.toBeNull();
    expect(percWalletlessOutProblem([{ program: T22, accounts: ["SOURCE", "SOMEONE", payer], data: new Uint8Array([6, 2]) }, sol(receiver)], w)).not.toBeNull(); // handing the account to someone else
    expect(percWalletlessOutProblem([{ program: "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P", accounts: [], data: new Uint8Array(8) }, sol(receiver)], w)).not.toBeNull();
    expect(percWalletlessOutProblem([], w)).not.toBeNull();
  });
});
