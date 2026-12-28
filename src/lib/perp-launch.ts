/**
 * PERC: the rules of a perpetual market launched on the Percolator engine. Pure: no Solana library, no network.
 * The transaction is built in `perp-launch-tx.ts`; a market is listed only by `perp-markets.server.ts`.
 */
import { z } from "zod";
import { PERC_NET, percExplorer } from "./perp-network";

export const PERC_NAME = "PERC";
/** The public address of the site, for links people share. */
export const PERC_SITE = "https://solanapercolator.com";
export const PERC_NETWORK: string = PERC_NET.name;
/** True when real money is at stake. */
export const PERC_REAL: boolean = PERC_NET.real;
/** Percolator core on the chosen network (`perp-network.ts`). */
export const PERC_PROGRAM: string = PERC_NET.program;
export const PERC_MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
export const PERC_RPC: string = PERC_NET.rpc;
export const PERC_EXPLORER = (address: string, kind: "address" | "tx" = "address") => percExplorer(PERC_NET.id, address, kind);

export const PERC_DEX_SIZE = 136, PERC_MARKET_SIZE = 464, PERC_MINT_SIZE = 82, PERC_TOKEN_ACCOUNT_SIZE = 165;
/** The engine keeps its books in 6-decimal units, so the margin coin has 6 decimals. */
export const PERC_DECIMALS = 6;
/** Test coins minted to the launcher with the market. They have no value. */
export const PERC_TEST_SUPPLY = 1_000_000;
/** 500x was withdrawn on 27 Dec 2026: measured on a private copy of Solana with the mainnet programs, no order fills on a 500x market, because the pool quotes further from the feed than such a market lets a trade be. */
export const PERC_LEVERAGES = [2, 5, 10, 20, 100] as const;
export const PERC_FEES_BPS = [0, 10, 30, 100] as const;
export type PercLeverage = (typeof PERC_LEVERAGES)[number];
/**
 * Measured 27 Dec 2026 on a private copy of Solana with the mainnet programs (`trading/rehearse-leverage.ts`), a 100
 * pool and a 0.1% trade fee: the largest leverage a trader could really open, and what opening and closing that
 * position cost as a share of the margin put in. Fees and the pool's spread come out of the margin first.
 */
export const PERC_LEVERAGE_MEASURED: Partial<Record<PercLeverage, { opens: number; roundTripPct: number }>> = { 10: { opens: 9.7, roundTripPct: 3.4 }, 20: { opens: 18.9, roundTripPct: 6.6 }, 100: { opens: 78.5, roundTripPct: 27.3 } };

export const percBriefSchema = z.object({
  name: z.string().trim().min(2).max(28).regex(/^[\x20-\x7e]+$/, "Use plain letters, numbers and spaces.").refine((v) => !v.includes(":"), "The name cannot contain a colon."),
  symbol: z.string().regex(/^[A-Z0-9]{2,10}$/, "2 to 10 capital letters or numbers."),
  price: z.number().positive().min(0.000001).max(1_000_000),
  leverage: z.union([z.literal(2), z.literal(5), z.literal(10), z.literal(20), z.literal(100)]),
  feeBps: z.union([z.literal(0), z.literal(10), z.literal(30), z.literal(100)]),
});
export type PercBrief = z.infer<typeof percBriefSchema>;

export type PercParams = { initPrice: bigint; imBps: bigint; mmBps: bigint; liqFeeBps: bigint; tradeFeeBps: bigint; maxMoveBps: bigint; maxOi: bigint; maxStaleness: bigint; minMm: bigint; };

/**
 * The engine settings for a brief. Opening margin is 1 / leverage; a position is liquidated at half of that; the
 * price may move a tenth of the liquidation margin per update; the liquidator earns a fifth of it.
 */
export function percParams(brief: PercBrief): PercParams {
  const imBps = BigInt(10_000 / brief.leverage), mmBps = imBps / 2n;
  return { initPrice: BigInt(Math.round(brief.price * 1e6)), imBps, mmBps, liqFeeBps: mmBps / 5n, tradeFeeBps: BigInt(brief.feeBps), maxMoveBps: mmBps / 10n,
    maxOi: 1_000_000n * 1_000_000n, maxStaleness: 9_000n, minMm: 1_000_000n };
}

/** Why the engine would refuse these settings, or null. The engine's own CreateMarket checks, restated. */
export function percParamsProblem(m: PercParams): string | null {
  if (m.minMm <= 0n) return "The smallest margin must be above zero.";
  if (m.initPrice <= 0n || m.initPrice > 1_000_000_000_000n) return "The starting price is out of range.";
  if (m.maxStaleness < 1n || m.maxStaleness > 9_000n) return "The price age limit is out of range.";
  if (!(m.mmBps > 0n && m.mmBps < m.imBps && m.imBps <= 10_000n)) return "The liquidation margin must be below the opening margin.";
  if (m.liqFeeBps > m.mmBps || m.maxMoveBps > 1_500n) return "The liquidation fee or the price step is too large.";
  const k5 = 5n * m.maxMoveBps + (m.maxMoveBps * m.maxMoveBps * 12n + 9_999n) / 10_000n;
  const liq = m.liqFeeBps + (m.liqFeeBps * k5 + 9_999n) / 10_000n;
  if (k5 + liq > m.mmBps) return "Five price steps plus the liquidation fee would exceed the liquidation margin.";
  if (m.mmBps + m.maxMoveBps > m.imBps) return "The liquidation margin plus one price step exceeds the opening margin.";
  if (m.tradeFeeBps > 1_000n || m.maxOi <= 0n || m.maxOi > 10_000_000_000_000n) return "The trade fee or the size limit is out of range.";
  return null;
}

export const percMemo = (brief: Pick<PercBrief, "name" | "symbol">) => `perc:1:${brief.symbol}:${brief.name.trim()}`;
/** The name and ticker a launch transaction carries, or null when the note is not a PERC launch note. */
export function percMemoRead(text: string): { name: string; symbol: string } | null {
  const m = /^perc:1:([A-Z0-9]{2,10}):([\x20-\x7e]{2,28})$/.exec(text);
  return m && !m[2]!.includes(":") && m[2]!.trim() === m[2] ? { symbol: m[1]!, name: m[2]! } : null;
}

export const percPercent = (bps: bigint | number) => `${(Number(bps) / 100).toFixed(Number(bps) % 100 === 0 ? 0 : Number(bps) % 10 === 0 ? 1 : 2)}%`;
/** A 6-decimal engine amount as text, trimmed. */
export function percUnits(raw: bigint | string): string {
  const v = BigInt(raw), whole = v / 1_000_000n, frac = (v % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return `${whole.toLocaleString("en-US")}${frac ? `.${frac}` : ""}`;
}
export const percShort = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;

/** One listed market: its saved name plus what Solana's test network holds for it right now (null when unread). */
export type PercMarket = {
  market: string; dex: string; coin: string; launcher: string; name: string; symbol: string; signature: string; confirmedAt: string;
  /** Where the market's trade fees go, fixed at launch: the launcher's wallet, or PERC's burn wallet. */
  feeDestination: "dev" | "burn";
  /** The pump.fun mint behind a custom-feed market; null for a Pyth market. */
  underlying?: string | null;
  /** The market's price link, pool rules, pool account and price feed; null when it has no pool and cannot be traded here. */
  pool: { cfg: string; rules: string; account: string; feed: string } | null;
  live: { status: string; price: string; leverage: number; mmBps: number; feeBps: number; stepBps: number; oiLong: string; oiShort: string; insurance: string } | null;
};
