/**
 * Which Solana network PERC's launch and trading run on. Pure. `PERC_NET_ID` is the one switch: every program
 * address, the margin coin, the chain endpoint and the explorer follow from it. Mainnet addresses are the engine
 * programs in `perc-mainnet.ts`, the same bytes as devnet with no upgrade authority.
 */
import { PERC_MAINNET_PROGRAMS, PERC_MAINNET_USDC } from "./perc-mainnet";

const USD = 1_000_000n;
export const PERC_NETS = {
  devnet: {
    id: "devnet", name: "Solana devnet", real: false,
    program: "6VQXXxrRcVPQbGTkY9qckiauKU2bAGcndA9ev97bLwrM", adapter: "He678eaLf4qjtsp79KoZJ9zXKBqobVvUcuAoJpYY87Ew", matcher: "2Ztf1nm23osPNSEBLzx2Ucn7ih3hwARFziPcZqjrNR7n",
    /** The worthless test coin only PERC's faucet can mint. */
    coin: "EhMLbwdc27oRKnrzscdnAVUTWcXHszym4omKq6YAU4hJ", coinName: "test dollars", coinFreezable: false,
    rpc: "https://api.devnet.solana.com",
    /** Pool sizes a launcher can pick, in 6-decimal coin units. */
    poolSizes: [100_000n * USD],
  },
  mainnet: {
    id: "mainnet", name: "Solana mainnet", real: true,
    program: PERC_MAINNET_PROGRAMS.core.address, adapter: PERC_MAINNET_PROGRAMS.adapter.address, matcher: PERC_MAINNET_PROGRAMS.matcher.address,
    /** USDC's issuer can freeze token accounts; the engine refuses such a coin unless the exchange says it accepts that. */
    coin: PERC_MAINNET_USDC, coinName: "USDC", coinFreezable: true,
    /** The site's own relay (`/api/perc-rpc`): browsers are refused by the public mainnet endpoint. */
    rpc: "/api/perc-rpc",
    poolSizes: [100n * USD, 1_000n * USD, 10_000n * USD],
  },
} as const;
export type PercNetId = keyof typeof PERC_NETS;
/** The PERC coin: six decimals, the classic token program, nobody can mint or freeze it (read from Solana 27 Dec 2026). */
export const PERC_MARGIN_PERC = "2egvfkeDNvEShcRkRCyWitcm7eR5pRxJaarHyyXRperc";
export const PERC_NET_ID: PercNetId = "mainnet";
export const PERC_NET: (typeof PERC_NETS)[PercNetId] = PERC_NETS[PERC_NET_ID];

/**
 * The coins a market can be margined in. A launcher picks one; it is fixed in the market's exchange for good, and the
 * market's pool, deposits, fees, profits and losses are all counted in it. In a PERC-margined market the price number
 * is the same feed, so a position gains and loses the coin's percentage move, paid in PERC.
 */
export type PercMargin = { coin: string; name: string; freezable: boolean; poolSizes: readonly bigint[] };
export const PERC_MARGINS: readonly PercMargin[] = [
  { coin: PERC_NET.coin, name: PERC_NET.coinName, freezable: PERC_NET.coinFreezable, poolSizes: PERC_NET.poolSizes },
  ...(PERC_NET.real ? [{ coin: PERC_MARGIN_PERC, name: "PERC", freezable: false, poolSizes: [10_000n * USD, 1_000_000n * USD, 10_000_000n * USD, 100_000_000n * USD] }] : []),
];
export const percMargin = (coin: string): PercMargin | null => PERC_MARGINS.find((m) => m.coin === coin) ?? null;
export const percMarginName = (coin: string): string => percMargin(coin)?.name ?? "coins";
/**
 * A market's name on the site: the coin it follows, then the coin it is counted in ("SOL / PERC").
 * `coin` is a margin coin's address or its name; without one the market is only a reference ("SOL perp").
 */
export const percMarketName = (symbol: string, coin?: string | null): string => {
  const paid = coin ? percMargin(coin)?.name ?? PERC_MARGINS.find((m) => m.name === coin)?.name ?? null : null;
  return paid ? `${symbol} / ${paid}` : `${symbol} perp`;
};

/** A page on a public explorer for an address or a transaction on the chosen network. */
export const percExplorer = (net: PercNetId, address: string, kind: "address" | "tx" = "address") =>
  net === "mainnet" ? `https://solscan.io/${kind === "tx" ? "tx" : "account"}/${address}` : `https://explorer.solana.com/${kind}/${address}?cluster=devnet`;

/** What a launch puts behind its market for a pool of `deposit`: a tenth more as bad-debt buffer and a tenth as insurance. */
export function percPoolParts(deposit: bigint, least: bigint = 100n * USD): { deposit: bigint; buffer: bigint; insurance: bigint; total: bigint } {
  if (deposit < least || deposit < 10n) throw new Error(`A pool needs at least ${least / USD} coins.`);
  const tenth = deposit / 10n;
  return { deposit, buffer: tenth, insurance: tenth, total: deposit + 2n * tenth };
}

// ---------------------------------------------------------------- paying in SOL
export const PERC_SOL_MINT = "So11111111111111111111111111111111111111112";
export const PERC_SWAP_API = "https://lite-api.jup.ag/swap/v1";
export const PERC_SWAP_SLIPPAGE_BPS = 50;
export type PercSwapQuote = { inputMint?: unknown; outputMint?: unknown; inAmount?: unknown; outAmount?: unknown; otherAmountThreshold?: unknown; swapMode?: unknown; slippageBps?: unknown };
/**
 * Reads a swap quote for paying `lamports` of SOL into the margin coin. Returns what arrives at least, or why the
 * quote is not the swap that was asked for: it must spend exactly that SOL, pay out the margin coin and keep the
 * agreed slippage.
 */
export function percSwapRead(quote: PercSwapQuote | null | undefined, lamports: bigint, coin: string): { ok: true; expected: bigint; atLeast: bigint } | { ok: false; error: string } {
  const bad = { ok: false as const, error: "The swap service did not return a usable price. Nothing was sent." };
  if (!quote || quote.inputMint !== PERC_SOL_MINT || quote.outputMint !== coin || quote.swapMode !== "ExactIn" || quote.slippageBps !== PERC_SWAP_SLIPPAGE_BPS) return bad;
  if (typeof quote.inAmount !== "string" || typeof quote.outAmount !== "string" || typeof quote.otherAmountThreshold !== "string" || !/^\d+$/.test(quote.outAmount) || !/^\d+$/.test(quote.otherAmountThreshold)) return bad;
  if (quote.inAmount !== lamports.toString()) return bad;
  const expected = BigInt(quote.outAmount), atLeast = BigInt(quote.otherAmountThreshold);
  if (atLeast <= 0n || atLeast > expected || atLeast * 10_000n < expected * BigInt(10_000 - PERC_SWAP_SLIPPAGE_BPS - 1)) return bad;
  return { ok: true, expected, atLeast };
}
/** SOL typed by a visitor as lamports, or null. At most 9 decimals. */
export function percParseSol(text: string): bigint | null {
  const m = /^(\d{1,7})(?:\.(\d{0,9}))?$/.exec(text.trim());
  if (!m) return null;
  const v = BigInt(m[1]!) * 1_000_000_000n + BigInt((m[2] ?? "").padEnd(9, "0") || "0");
  return v > 0n ? v : null;
}
