import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { PERC_WALLETLESS_NO_WALLET, percWalletlessNext, percWalletlessReceiverProblem, type PercWalletlessState } from "@/lib/perc-walletless";

const key = () => Keypair.generate().publicKey.toBase58(), SYSTEM = "11111111111111111111111111111111", TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

describe("a launch without a wallet", () => {
  it("sends coins and SOL only to a wallet", () => {
    const at = key();
    expect(percWalletlessReceiverProblem(at, null)).toBeNull();
    expect(percWalletlessReceiverProblem(at, { owner: SYSTEM, executable: false, bytes: 0 })).toBeNull();
    for (const account of [{ owner: TOKEN, executable: false, bytes: 165 }, { owner: SYSTEM, executable: false, bytes: 80 }, { owner: SYSTEM, executable: true, bytes: 0 }]) expect(percWalletlessReceiverProblem(at, account)).toBe(PERC_WALLETLESS_NO_WALLET);
    expect(percWalletlessReceiverProblem(SYSTEM, null)).toBe(PERC_WALLETLESS_NO_WALLET);
  });
  it("only goes back once it was cancelled, and finishes a launch that landed all the same", () => {
    const next = (state: PercWalletlessState, sent: "confirmed" | "failed" | "unknown" | null) => percWalletlessNext({ venue: "meteora", state, funded: true, sent, expired: false, cancelled: true });
    for (const state of ["awaiting", "swapped", "settled"] as const) expect(next(state, null)).toMatchObject({ act: "move", state: "returning" });
    for (const state of ["swapping", "settling"] as const) { expect(next(state, "unknown")).toEqual({ act: "wait" }); for (const sent of ["confirmed", "failed"] as const) expect(next(state, sent)).toMatchObject({ act: "move", state: "returning" }); }
    expect(next("launching", "unknown")).toEqual({ act: "wait" });
    expect(next("launching", "failed")).toMatchObject({ act: "move", state: "returning" });
    expect(next("launching", "confirmed")).toMatchObject({ act: "move", state: "launched" });
  });
});
