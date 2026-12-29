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
  constructor(readonly signature: string, readonly lastValidBlockHeight: number, readonly sent = true) { super(sent ? PERC_OUTCOME_WORDS.pending : PERC_UNSENT_WORDS); }
}

/** One read-only look at a sent transaction. Sends nothing. Throws when Solana could not be asked. */
export async function percSettle(conn: Connection, signature: string, lastValidBlockHeight: number): Promise<{ outcome: PercOutcome; err: unknown }> {
  const status = (await conn.getSignatureStatuses([signature])).value[0];
  const first = percOutcome({ status, blockHeight: null, lastValidBlockHeight, searched: false });
  if (status) return { outcome: first, err: status.err ?? null };
  const blockHeight = await conn.getBlockHeight("confirmed");
  if (blockHeight <= lastValidBlockHeight) return { outcome: "pending", err: null };
  // The window has closed: only Solana's full history can say that it never landed.
  const last = (await conn.getSignatureStatuses([signature], { searchTransactionHistory: true })).value[0];
  return { outcome: percOutcome({ status: last, blockHeight, lastValidBlockHeight, searched: true }), err: last?.err ?? null };
}

/**
 * Waits until Solana says what happened. Returns the error of a refused transaction or null for a confirmed one,
 * throws "block height exceeded" for one that expired without landing, and throws `PercUnsettledError` when Solana
 * could not be read `patience` times in a row: a failed request says nothing about the transaction itself.
 */
export async function percConfirm(conn: Connection, signature: string, lastValidBlockHeight: number, o: { wait?: (ms: number) => Promise<void>; patience?: number } = {}): Promise<{ err: unknown }> {
  const wait = o.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))), patience = o.patience ?? 20;
  for (let unread = 0; ;) {
    try {
      const look = await percSettle(conn, signature, lastValidBlockHeight);
      unread = 0;
      if (look.outcome === "confirmed") return { err: null };
      if (look.outcome === "failed") return { err: look.err };
      if (look.outcome === "expired") throw new Error("block height exceeded");
    } catch (e) {
      if (e instanceof Error && e.message === "block height exceeded") throw e;
      if (++unread >= patience) throw new PercUnsettledError(signature, lastValidBlockHeight);
    }
    await wait(1500);
  }
}
/** The chain endpoint as a full address: the relay path is relative to the site. */
export const percRpcUrl = (rpc: string) => (rpc.startsWith("/") ? `${window.location.origin}${rpc}` : rpc);
