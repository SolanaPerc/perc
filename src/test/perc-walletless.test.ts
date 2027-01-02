import { describe, expect, it } from "vitest";
import { PERC_WALLETLESS_NEED_LAMPORTS, PERC_WALLETLESS_SWAP_EXTRA_LAMPORTS, PERC_WALLETLESS_TRIES, percWalletlessCanReturn, percWalletlessFloor, percWalletlessNeed, percWalletlessNext, percWalletlessOutProblem, percWalletlessSol, percWalletlessSwapProblem, type PercWalletlessState } from "@/lib/perc-walletless";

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
    // What still arrives is sent on, one payment at a time, without leaving the state.
    for (const s of ["done", "returned"] as const) for (const [sent, expired, act] of [[null, false, "forward"], ["unknown", false, "wait"], ["unknown", true, "forward"], ["failed", false, "forward"]] as const) expect(percWalletlessNext({ state: s, funded: true, left: true, sent, expired })).toEqual({ act });
  });
  it("retries a launch or hand-over that did not land, and never repeats a first buy", () => {
    expect(next("launching", { sent: "failed" })).toMatchObject({ act: "move", state: "awaiting" });
    expect(next("launching", { sent: "unknown", expired: true })).toMatchObject({ act: "move", state: "awaiting" });
    expect(next("sweeping", { sent: "unknown", expired: true })).toEqual({ act: "move", state: "bought" });
    expect(next("buying", { sent: "failed" })).toMatchObject({ act: "move", state: "bought" });
    expect(next("buying", { sent: "unknown", expired: true })).toMatchObject({ act: "move", state: "bought" });
  });
  it("counts what did not land, and gives back after the last try; an order that was tried never waits for more SOL", () => {
    for (const [venue, state, to] of [["pump", "launching", "awaiting"], ["meteora", "swapping", "awaiting"], ["meteora", "settling", "swapped"], ["meteora", "launching", "settled"]] as const) for (const o of [{ sent: "failed", expired: false }, { sent: "unknown", expired: true }] as const) for (let tries = 0; tries < PERC_WALLETLESS_TRIES; tries++) {
      expect(percWalletlessNext({ venue, state, funded: false, ...o, tries })).toMatchObject({ act: "move", state: tries + 1 < PERC_WALLETLESS_TRIES ? to : "returning", tries: tries + 1 });
    }
    for (const venue of ["pump", "meteora"] as const) {
      expect(percWalletlessNext({ venue, state: "awaiting", funded: false, sent: null, expired: false, tries: 1 })).toMatchObject({ act: "move", state: "returning" });
      expect(percWalletlessFloor(venue, 0)).toBe(percWalletlessNeed(venue)); expect(percWalletlessFloor(venue, 1)).toBe(percWalletlessNeed(venue) - 60_000n); expect(percWalletlessFloor(venue, 99)).toBe(percWalletlessNeed(venue) - 300_000n);
    }
  });
  it("writes SOL to the last lamport, never rounded up to the whole payment", () => {
    expect([0n, 1n, 79_990_000n, 59_985_000n, 80_000_000n, 1_000_000_000n, 12_345_678_901n].map(percWalletlessSol)).toEqual(["0", "0.000000001", "0.07999", "0.059985", "0.08", "1", "12.345678901"]);
  });
  it("returns SOL only before the launch is sent", () => {
    for (const s of ["awaiting", "swapped", "settled"] as const) expect(percWalletlessCanReturn(s)).toBe(true);
    for (const s of ["swapping", "settling", "launching", "launched", "buying", "bought", "sweeping", "done", "returning", "returned"] as const) expect(percWalletlessCanReturn(s)).toBe(false);
  });
});

describe("what a one-time address may sign on the way out", () => {
  const payer = "PAYER", receiver = "RECEIVER", account = "RECEIVER_ACCOUNT", w = { payer, receiver, receiverAccounts: [account] };
  const SYSTEM = "11111111111111111111111111111111", ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", T22 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
  const sol = (to: string, from = payer) => ({ program: SYSTEM, accounts: [from, to], data: new Uint8Array([2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]) });
  const open = (owner: string, acct = account) => ({ program: ATA, accounts: [payer, acct, owner, "MINT"], data: new Uint8Array([1]) });
  const coins = (to: string) => ({ program: T22, accounts: ["SOURCE", "MINT", to, payer], data: new Uint8Array([12, 1, 0, 0, 0, 0, 0, 0, 0, 6]) });
  const close = (to: string) => ({ program: T22, accounts: ["SOURCE", to, payer], data: new Uint8Array([9]) });
  it("accepts coins and SOL going to the receiver named at the start", () => {
    expect(percWalletlessOutProblem([open(receiver), coins(account), close(payer), sol(receiver)], w)).toBeNull();
    expect(percWalletlessOutProblem([sol(receiver)], { ...w, receiverAccounts: [] })).toBeNull();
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

describe("a no-wallet Meteora order", () => {
  const next = (state: PercWalletlessState, o: Partial<{ funded: boolean; sent: "confirmed" | "failed" | "unknown" | null; expired: boolean; cancelled: boolean }> = {}) => percWalletlessNext({ venue: "meteora", state, funded: false, sent: null, expired: false, ...o });
  it("asks for 0.08 SOL and goes swap, settings, coin with the buy inside, hand-over", () => {
    expect(percWalletlessNeed("meteora")).toBe(80_000_000n);
    expect(percWalletlessNeed("pump")).toBe(60_000_000n);
    expect(next("awaiting")).toEqual({ act: "wait" });
    expect(next("awaiting", { funded: true })).toEqual({ act: "swap" });
    expect(next("swapping", { sent: "confirmed" })).toEqual({ act: "move", state: "swapped" });
    expect(next("swapped")).toEqual({ act: "settings" });
    expect(next("settling", { sent: "confirmed" })).toEqual({ act: "move", state: "settled" });
    expect(next("settled")).toEqual({ act: "launch" });
    expect(next("launching", { sent: "confirmed" })).toEqual({ act: "move", state: "launched" });
    expect(next("launched")).toEqual({ act: "move", state: "bought" });
    expect(next("bought")).toEqual({ act: "sweep" });
  });
  it("waits while a step is in flight and retries one that did not land from where it stood", () => {
    for (const s of ["swapping", "settling", "launching"] as const) expect(next(s, { sent: "unknown" })).toEqual({ act: "wait" });
    expect(next("swapping", { sent: "failed" })).toMatchObject({ act: "move", state: "awaiting" });
    expect(next("settling", { sent: "unknown", expired: true })).toMatchObject({ act: "move", state: "swapped", tries: 1 });
    expect(next("launching", { sent: "failed" })).toMatchObject({ act: "move", state: "settled" });
  });
  it("a return that did not land is sent again and never steps back", () => {
    for (const cancelled of [true, false]) {
      expect(next("returning", { sent: "failed", funded: true, cancelled })).toEqual({ act: "return" });
      expect(next("returning", { sent: "confirmed", cancelled })).toMatchObject({ act: "move", state: "returned" });
    }
  });
  it("signs the first-buy swap only when it delivers the quoted PERC for no more than the stated SOL", () => {
    const m = { lamportsBefore: 100_000_000n, lamportsAfter: 100_000_000n - 10_000_000n - PERC_WALLETLESS_SWAP_EXTRA_LAMPORTS, percBefore: 0n, percAfter: 5_000n, swap: 10_000_000n, atLeast: 5_000n };
    expect(percWalletlessSwapProblem(m)).toBeNull();
    expect(percWalletlessSwapProblem({ ...m, percAfter: 4_999n })).not.toBeNull();
    expect(percWalletlessSwapProblem({ ...m, lamportsAfter: m.lamportsAfter - 1n })).not.toBeNull();
    expect(percWalletlessSwapProblem({ ...m, atLeast: 0n })).not.toBeNull();
  });
});
