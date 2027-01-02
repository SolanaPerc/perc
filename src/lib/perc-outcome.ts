/**
 * What happened to a transaction after it was sent. Pure. A signature is not a result: a sent transaction is
 * confirmed, failed, expired or still unsettled, and only Solana's own answer moves it out of unsettled. Nothing here
 * sends anything, and an unsettled transaction is never called unsent, because it can still land until its window closes.
 */
export type PercSigStatus = { err: unknown; confirmationStatus?: string | null | undefined } | null | undefined;
export type PercOutcome = "confirmed" | "failed" | "expired" | "pending";

/**
 * The outcome from one look at Solana. `searched` says whether the status came from Solana's full history; without
 * that, or without a block height, a missing status proves nothing, so the transaction stays pending.
 */
export function percOutcome(o: { status: PercSigStatus; blockHeight: number | null; lastValidBlockHeight: number; searched: boolean }): PercOutcome {
  if (o.status?.err) return "failed";
  if (o.status) return o.status.confirmationStatus === "confirmed" || o.status.confirmationStatus === "finalized" ? "confirmed" : "pending";
  return o.searched && o.blockHeight !== null && o.blockHeight > o.lastValidBlockHeight ? "expired" : "pending";
}

/** What each outcome means for the trader. A confirmed transaction is not by itself a filled order: the page reads the account again. */
export const PERC_OUTCOME_WORDS: Record<PercOutcome, string> = {
  confirmed: "Solana confirmed it. Your balances and position are being read again.",
  failed: "Solana refused it, so nothing changed apart from the network fee.",
  expired: "It expired without landing, so nothing changed. You can send a new one.",
  pending: "It was sent, and Solana has not confirmed it yet. Do not send it again: it can still land until its approval window closes.",
};

/** For a transaction whose sending itself was cut off: it may or may not have gone out. */
export const PERC_UNSENT_WORDS = "The connection failed while sending, so it is not known whether it reached Solana. Do not send it again until this check says it expired.";
/** A sent transaction whose outcome is not known yet, kept for this visit so a refresh does not lose it. */
export type PercUnsettled = { signature: string; lastValidBlockHeight: number; wallet: string; market: string; what: string; at: number };
export const PERC_UNSETTLED_KEY = "perc-unsettled-v1";
const B58 = /^[1-9A-HJ-NP-Za-km-z]+$/;
export const percUnsettledSave = (u: PercUnsettled): string => JSON.stringify(u);
/** The kept transaction, only for the wallet and market it was sent from; anything damaged reads as nothing. */
export function percUnsettledRead(text: string | null | undefined, wallet: string | null, market: string): PercUnsettled | null {
  try {
    const v = JSON.parse(text ?? "") as Partial<PercUnsettled> | null;
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    const { signature, lastValidBlockHeight, what, at } = v;
    if (typeof signature !== "string" || signature.length < 64 || signature.length > 90 || !B58.test(signature)) return null;
    if (typeof lastValidBlockHeight !== "number" || !Number.isSafeInteger(lastValidBlockHeight) || lastValidBlockHeight <= 0) return null;
    if (typeof what !== "string" || what.length > 160 || typeof at !== "number" || !Number.isFinite(at)) return null;
    if (!wallet || v.wallet !== wallet || v.market !== market) return null;
    return { signature, lastValidBlockHeight, wallet, market, what, at };
  } catch { return null; }
}

/**
 * Several of them in one place: a way out may be sent while an earlier transaction is not settled, and then neither may be forgotten.
 * One alone is kept as it always was. Those of another wallet stay too.
 */
const unsettledAll = (text: string | null | undefined): unknown[] => { try { const v = JSON.parse(text ?? "null") as unknown; return Array.isArray(v) ? v : v ? [v] : []; } catch { return []; } };
const unsettledText = (all: unknown[]): string | null => (all.length ? JSON.stringify(all.length === 1 ? all[0] : all.slice(-12)) : null), signatureOf = (x: unknown) => (x as { signature?: unknown } | null)?.signature;
/** Those of this wallet in this market, the oldest first. */
export const percUnsettledList = (text: string | null | undefined, wallet: string | null, market: string): PercUnsettled[] => unsettledAll(text).flatMap((x) => percUnsettledRead(JSON.stringify(x), wallet, market) ?? []);
export const percUnsettledAdd = (text: string | null | undefined, u: PercUnsettled): string => unsettledText([...unsettledAll(text).filter((x) => signatureOf(x) !== u.signature), u])!;
/** What is left without this one; null: nothing. */
export const percUnsettledDrop = (text: string | null | undefined, signature: string): string | null => unsettledText(unsettledAll(text).filter((x) => signatureOf(x) !== signature));

/**
 * True when the chain itself refused a transaction before taking it (its check run failed, its blockhash was unknown,
 * or it had already been processed), so this send certainly put nothing new on the network. Anything else that goes
 * wrong while sending, a dropped connection above all, leaves it unknown whether the transaction went out.
 */
export const percSendRefused = (e: unknown): boolean => !!e && typeof e === "object" && (Array.isArray((e as { logs?: unknown }).logs) || /simulation failed|Transaction simulation|invalid transaction|Blockhash not found/i.test(String((e as { message?: unknown }).message ?? "")));
