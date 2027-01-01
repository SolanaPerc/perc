// @vitest-environment node
/** How much a finished swap brought: read from what Solana wrote down with the transaction, never guessed. */
import { describe, expect, it } from "vitest";
import { swapCameRead } from "@/lib/perc-swap-check";
import { PERC_SOL_MINT as SOL } from "@/lib/perp-network";


const MINE = "7".repeat(87), ME = "B".repeat(43), POOL = "C".repeat(43), PERC = "P".repeat(43), row = (accountIndex: number, mint: string, owner: string | undefined, amount: string) => ({ accountIndex, mint, ...(owner ? { owner } : {}), uiTokenAmount: { amount } });
type Meta = Record<string, unknown>;
const tx = (meta: Meta | null, keys = [ME, "D".repeat(43), "E".repeat(43), POOL]) => ({ transaction: { signatures: ["M".repeat(87), MINE], message: { accountKeys: keys } }, meta: meta && { err: null, fee: 5_415, preBalances: [100_000_000, 0, 0, 9], postBalances: [77_955_305, 2_039_280, 0, 9], preTokenBalances: [row(3, PERC, POOL, "900000000000")], postTokenBalances: [row(3, PERC, POOL, "888693402854"), row(1, PERC, ME, "11306597146")], ...meta } });

describe("what came", () => {
  it("counts the bought coin in this wallet only, to the last unit, also where the coin was held before", () => {
    expect(swapCameRead(tx({}), ME, PERC)).toBe(11_306_597_146n);
    expect(swapCameRead(tx({ preTokenBalances: [row(1, PERC, ME, "1000000")] }), ME, PERC)).toBe(11_305_597_146n);
    expect(swapCameRead(tx({}), ME, "Q".repeat(43))).toBe(0n); expect(swapCameRead(tx({}), "F".repeat(43), PERC)).toBe(0n);
  });
  it("counts SOL in the wallet and in its own places, without the network fee when this wallet paid it", () => {
    const sold = { preBalances: [100, 2_039_280, 0, 9], postBalances: [10_000_100 - 5_415, 2_039_280, 0, 9], preTokenBalances: [row(1, PERC, ME, "50")], postTokenBalances: [row(1, PERC, ME, "0")] };
    expect(swapCameRead(tx(sold), ME, SOL)).toBe(10_000_000n);
    expect(swapCameRead(tx({ ...sold, postBalances: [10_000_100, 2_039_280, 0, 9] }, [POOL, "D".repeat(43), "E".repeat(43), ME]), POOL, SOL)).toBe(10_005_415n);
    // Somebody else paid the network.
    expect(swapCameRead(tx({ ...sold, preBalances: [7, 2_039_280, 0, 100], postBalances: [2, 2_039_280, 0, 10_000_100] }, [POOL, "D".repeat(43), "E".repeat(43), ME]), ME, SOL)).toBe(10_000_000n);
    // The place of a coin that was opened on the way is still the visitor's SOL.
    expect(swapCameRead(tx({ ...sold, preBalances: [2_039_380, 0, 0, 9], postBalances: [10_000_100 - 5_415, 2_039_280, 0, 9], preTokenBalances: [] }), ME, SOL)).toBe(10_000_000n);
  });
  it("says nothing about a failed transaction, or where Solana left something out", () => {
    for (const raw of [null, undefined, {}, tx(null), tx({ err: { InstructionError: [1, { Custom: 6001 }] } }), tx({ err: undefined }), tx({ postTokenBalances: undefined }), tx({ preTokenBalances: null }), tx({ postTokenBalances: [row(1, PERC, undefined, "5")] }), tx({ postTokenBalances: [row(1, PERC, ME, "5.5")] })]) expect(swapCameRead(raw, ME, PERC), JSON.stringify(raw)?.slice(0, 80)).toBeNull();
    expect(swapCameRead(tx({}, [POOL]), ME, SOL)).toBeNull(); expect(swapCameRead(tx({ fee: undefined }), ME, SOL)).toBeNull(); expect(swapCameRead(tx({ postBalances: [1] }), ME, SOL)).toBeNull();
  });
});
