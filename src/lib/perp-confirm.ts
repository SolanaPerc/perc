/** Waits for a sent transaction by asking for its status, with no live subscription (the site's relay has none). */
import type { Connection } from "@solana/web3.js";
import { PERC_OUTCOME_WORDS, PERC_UNSENT_WORDS, percOutcome, type PercOutcome } from "./perc-outcome";

/**
 * A transaction that was sent and whose outcome could not be read. It is not a failure: the transaction can still
 * land, so nothing may tell the visitor to send it again. Carries what a later read-only look needs.
 */
export class PercUnsettledError extends Error {
  override name = "PercUnsettled";
  /** `sent` is false when the connection failed while sending, so it is not even known whether the transaction went out. */
  constructor(readonly signature: string, readonly lastValidBlockHeight: number, readonly sent = true, /** What two providers told of it that did not agree. */ readonly doubt: PercDoubt | null = null) { super(sent ? PERC_OUTCOME_WORDS.pending : PERC_UNSENT_WORDS); }
}

/** What is not known for sure: only one of two providers says it (`alone`), or the other one says something else (`split`, `percBetaStatuses`). `err`: what the one says. */
export type PercDoubt = { err: unknown; alone?: true; /** What the one says, when it is alone. */ outcome?: PercOutcome; split?: "seen" | "ends" };
/**
 * One read-only look at a sent transaction. Sends nothing. Throws when Solana could not be asked. What two providers do not both say is
 * "pending", with the `doubt`.
 */
export async function percSettle(conn: Connection, signature: string, lastValidBlockHeight: number): Promise<{ outcome: PercOutcome; err: unknown; /** The slot it landed in. */ slot?: number; doubt?: PercDoubt }> {
  type Told = { err: unknown; slot: number; alone?: true; split?: "seen" | "ends" } | null | undefined;
  const ask = async (all: boolean) => { const got = await (all ? conn.getSignatureStatuses([signature], { searchTransactionHistory: true }) : conn.getSignatureStatuses([signature])); return { status: got.value[0], told: got.value[0] as Told, single: (got.context as { alone?: unknown } | undefined)?.alone === true }; };
  let { status, told } = await ask(false);
  // A node forgets after some minutes what its history still holds: that is no disagreement.
  if (told?.split) ({ status, told } = await ask(true));
  const say = (outcome: PercOutcome, x: NonNullable<Told>) => x.split ? { outcome: "pending" as const, err: x.err ?? null, doubt: { err: x.err ?? null, split: x.split } } : x.alone ? { outcome: "pending" as const, err: x.err ?? null, doubt: { err: x.err ?? null, alone: true as const, outcome } } : { outcome, err: x.err ?? null, slot: x.slot };
  if (told) return say(percOutcome({ status, blockHeight: null, lastValidBlockHeight, searched: false }), told);
  const blockHeight = await conn.getBlockHeight("confirmed");
  if (blockHeight <= lastValidBlockHeight) return { outcome: "pending", err: null };
  // The window has closed: only Solana's full history can say that it never landed.
  const last = await ask(true), outcome = percOutcome({ status: last.status, blockHeight, lastValidBlockHeight, searched: true });
  return last.told ? say(outcome, last.told) : last.single ? { outcome: "pending", err: null, doubt: { err: null, alone: true, outcome } } : { outcome, err: null };
}

/**
 * Waits until Solana says what happened. Returns the error of a refused transaction or null for a confirmed one,
 * throws "block height exceeded" for one that expired without landing, and throws `PercUnsettledError` when Solana
 * could not be read `patience` times in a row: a failed request says nothing about the transaction itself.
 */
export async function percConfirm(conn: Connection, signature: string, lastValidBlockHeight: number, o: { wait?: (ms: number) => Promise<void>; patience?: number; /** Given up as "not known" after so many looks, or so many milliseconds: nothing that one provider says or keeps back may hold a page for long. */ looks?: number; ms?: number } = {}): Promise<{ err: unknown; slot?: number }> {
  const wait = o.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))), patience = o.patience ?? 20, begun = Date.now();
  let doubt: PercDoubt | null = null;
  for (let unread = 0, n = 1; ; n++) {
    try {
      const look = await percSettle(conn, signature, lastValidBlockHeight);
      unread = 0; doubt = look.doubt ?? null;
      if (look.outcome === "confirmed") return { err: null, ...(look.slot === undefined ? {} : { slot: look.slot }) };
      if (look.outcome === "failed") return { err: look.err };
      if (look.outcome === "expired") throw new Error("block height exceeded");
    } catch (e) {
      if (e instanceof Error && e.message === "block height exceeded") throw e;
      if (++unread >= patience) throw new PercUnsettledError(signature, lastValidBlockHeight);
    }
    if ((o.looks && n >= o.looks) || (o.ms && Date.now() - begun >= o.ms)) throw new PercUnsettledError(signature, lastValidBlockHeight, true, doubt);
    await wait(1500);
  }
}
/** The chain endpoint as a full address: the relay path is relative to the site. */
export const percRpcUrl = (rpc: string) => (rpc.startsWith("/") ? `${window.location.origin}${rpc}` : rpc);
