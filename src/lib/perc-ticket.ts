/**
 * What the order ticket says around an order: why it cannot be sent, how the connection is doing, how far a
 * rehearsed fill sits from the market price, the steps of a transaction, and the typed order kept across a reload.
 * Pure: it reads nothing and sends nothing, and it never turns a missing reading into a number.
 */

/** The one reason an order cannot be sent right now, most fundamental first; null when the ticket is usable. */
export function percTicketBlock(o: {
  online: boolean; connected: boolean; read: boolean; unread: boolean; active: boolean; paused: boolean; unsettled: boolean; busy: boolean;
  runsPool: boolean; hasAccount: boolean; typed: boolean; sizeProblem: string | null; unit: string; symbol: string;
}): string | null {
  if (!o.online) return "Your device is offline. What you typed is kept; the order can be reviewed when the connection returns.";
  if (!o.connected) return "Connect a wallet or sign in to a PERC account to send an order. Until then nothing can be signed.";
  if (o.busy) return "One transaction from this page is in progress. Wait for it to finish.";
  if (o.unsettled) return "An earlier transaction from this wallet is not settled yet. New ones wait until Solana says what happened to it.";
  if (!o.read) return o.unread ? "Solana is not answering, so the market could not be read. Nothing is sent on numbers that were not read; this page keeps trying." : "Reading the market from Solana…";
  if (o.runsPool) return "This wallet runs this market’s pool, so it cannot trade against it.";
  if (!o.active) return "This market is winding down on the engine and takes no new positions.";
  if (o.paused) return `The ${o.symbol} price is too old, so the engine would refuse an order. Orders open again when the price updates.`;
  if (!o.hasAccount) return `Deposit ${o.unit} into your trading account on this market first.`;
  if (o.sizeProblem) return o.sizeProblem;
  if (!o.typed) return "Enter a size to see the order’s cost before reviewing it.";
  return null;
}

export type PercConnection = { state: "live" | "slow" | "lost" | "offline"; words: string };
/** How current the ticket's own reading is. `lastReadAt` and `now` are milliseconds; 0 means never read. Readings are asked every three seconds. */
export function percConnection(o: { online: boolean; unread: boolean; lastReadAt: number; now: number }): PercConnection {
  if (!o.online) return { state: "offline", words: "Offline: your device has no connection" };
  if (!o.lastReadAt) return o.unread ? { state: "lost", words: "Solana is not answering" } : { state: "slow", words: "Connecting to Solana…" };
  const age = Math.max(0, Math.round((o.now - o.lastReadAt) / 1000));
  if (o.unread || age > 20) return { state: "lost", words: `Solana is not answering · last read ${age}s ago` };
  if (age > 8) return { state: "slow", words: `Slow connection · last read ${age}s ago` };
  return { state: "live", words: `Connected · read ${age}s ago` };
}

/**
 * How far a rehearsed fill sits from the market price, in hundredths of a percent, counted against the trader: a
 * buy above the market price or a sell below it is positive. Null when either price is missing.
 */
export function percImpactBps(o: { long: boolean; mark: bigint; fill: bigint | null | undefined }): number | null {
  if (!o.fill || o.fill <= 0n || o.mark <= 0n) return null;
  const diff = o.long ? o.fill - o.mark : o.mark - o.fill;
  return Number((diff * 1_000_000n) / o.mark) / 100;
}
export const percImpactWords = (bps: number | null): string => (bps === null ? "Not rehearsed" : bps === 0 ? "None" : `${Math.abs(bps / 100).toFixed(bps !== 0 && Math.abs(bps) < 1 ? 4 : 2)}% ${bps > 0 ? "worse" : "better"} than the market price`);

/** The steps one transaction goes through, in order. The page marks the current one; it never marks a later step done early. */
export const PERC_TX_STAGES = [
  { id: "check", name: "Rehearse", words: "Rehearsing on Solana. Nothing is signed yet." },
  { id: "sign", name: "Sign", words: "Waiting for the signature. A connected wallet asks you to approve; a PERC account signs by itself." },
  { id: "sent", name: "Sent", words: "Sent. Waiting for Solana to confirm. Do not send it again." },
  { id: "done", name: "Confirmed", words: "Solana confirmed it." },
] as const;
export type PercTxStage = (typeof PERC_TX_STAGES)[number]["id"];

/** The typed order, kept for this visit so a reload or a dropped connection does not lose it. Never a balance, a price or a key. */
export type PercDraft = { mode: "money" | "coin"; size: string; lev: number; slippage: number; amount: string };
export const percDraftKey = (market: string) => `perc-ticket-draft-v1:${market}`;
const NUMBERISH = /^[0-9.,\s]{0,40}$/;
export const percDraftSave = (d: PercDraft): string => JSON.stringify(d);
/** Anything damaged, oversized or not a plain typed number reads as nothing. `slippages` are the choices this market offers. */
export function percDraftRead(text: string | null | undefined, slippages: readonly number[]): PercDraft | null {
  try {
    const v = JSON.parse(text ?? "") as Partial<PercDraft> | null;
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    if (v.mode !== "money" && v.mode !== "coin") return null;
    if (typeof v.size !== "string" || !NUMBERISH.test(v.size) || typeof v.amount !== "string" || !NUMBERISH.test(v.amount)) return null;
    if (typeof v.lev !== "number" || !Number.isInteger(v.lev) || v.lev < 0 || v.lev > 100) return null;
    if (typeof v.slippage !== "number" || !slippages.includes(v.slippage)) return null;
    return { mode: v.mode, size: v.size, lev: v.lev, slippage: v.slippage, amount: v.amount };
  } catch { return null; }
}
