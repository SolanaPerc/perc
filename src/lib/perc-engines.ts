/**
 * The two Percolator engines this site can meet, kept fully apart. Pure.
 *
 * "first" is the engine of PERC's earlier markets, which are closing; its builders are `perp-trade-tx.ts` and its parsers
 * `perp-trade.ts`. "next" is percolator-lean from a6c7e9d1 on, used by SOL's market and the ones that follow; its versions stand in `perc-engine-table.ts`, its builders and parsers are
 * `perc-engine-next.ts`. The same instruction number can mean something else on each: 12 takes over or liquidates a
 * position on the first and closes a broke position on the next. So nothing here, and nothing that uses it, may guess an
 * engine: it is named by the program that owns the account, or by the `engine` field of the market.
 */
import { PERC_PROGRAM } from "./perp-launch";
import { percRefusal } from "./perp-trade";
import { REFUSED } from "./perc-engine-next";

export type PercEngineId = "first" | "next";

/** Which engine a program is (`next`: the new engine's address, which only the server knows), or null for a program that is neither. An unknown program is never treated as one of them. */
export function percEngineOfProgram(program: string, next: string | null): PercEngineId | null {
  if (program === PERC_PROGRAM) return "first";
  return next !== null && program === next ? "next" : null;
}

/** What each instruction does, for each engine. Only what this site builds, reads or refuses. */
export const PERC_ENGINE_OPS: Readonly<Record<PercEngineId, Readonly<Record<number, string>>>> = {
  first: { 5: "open a trading account", 6: "deposit", 7: "withdraw", 10: "settle", 12: "take over or liquidate a position", 22: "name a pool", 23: "order against a pool" },
  next: {
    5: "open a trading account", 6: "deposit", 7: "withdraw", 10: "settle", 11: "trade signed by both sides", 12: "close a broke position", 13: "close a position in a wind-down",
    14: "start the wind-down", 15: "take over a position", 16: "end a market", 17: "pay out a gain", 19: "close a trading account", 22: "name a pool", 23: "order against a pool",
  },
};
export const percEngineOp = (engine: PercEngineId, op: number): string | null => PERC_ENGINE_OPS[engine][op] ?? null;

/** A refusal code in words, by the engine that gave it. The two engines number their refusals differently. */
export const percEngineRefusal = (engine: PercEngineId, code: number): string =>
  engine === "first" ? percRefusal(code) : REFUSED[code] ?? `code ${code}`;
