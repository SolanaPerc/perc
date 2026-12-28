/**
 * Walletless coin launches on pump.fun: the visitor pays SOL to a one-time address the site holds the key of, the site
 * launches the coin from it, makes the stated first buy, and hands the coins and every leftover lamport to the address
 * the visitor named at the start. That key signs nothing else: its own coin's launch, one capped pump.fun buy, and
 * transfers to that one address. Each transaction is saved before it is sent, and the next step waits until it settled.
 */
export const PERC_WALLETLESS_TAG = "perc-walletless-v1";
/** What an order must hold before the site launches: launch rent and fees, the fee wallet's network-fee SOL, the first buy at its stated most, and the hand-over. The rest comes back. */
export const PERC_WALLETLESS_NEED_LAMPORTS = 60_000_000n;
/** Lamports left for the network fee of the last transfer out of the one-time address. */
export const PERC_WALLETLESS_FEE_LAMPORTS = 25_000n;
/** A leftover smaller than this is not sent: an address that does not exist yet cannot receive less than Solana's minimum balance. */
export const PERC_WALLETLESS_DUST_LAMPORTS = 1_000_000n;

export type PercWalletlessState = "awaiting" | "launching" | "launched" | "buying" | "bought" | "sweeping" | "done" | "returning" | "returned";
export type PercWalletlessSent = "confirmed" | "failed" | "unknown";
export type PercWalletlessNext = { act: "wait" } | { act: "launch" } | { act: "buy" } | { act: "sweep" } | { act: "move"; state: PercWalletlessState; note?: string } | { act: "none" };

/**
 * The one thing an order does next. A sent transaction is settled before anything else is built: confirmed moves on,
 * failed or expired steps back (the launch and the hand-over are tried again; a first buy that missed is skipped, so
 * the order can never buy twice), and one still in flight waits.
 */
export function percWalletlessNext(s: { state: PercWalletlessState; funded: boolean; sent: PercWalletlessSent | null; expired: boolean }): PercWalletlessNext {
  const gone = s.sent === "failed" || (s.sent === "unknown" && s.expired);
  switch (s.state) {
    case "awaiting": return s.funded ? { act: "launch" } : { act: "wait" };
    case "launching": return s.sent === "confirmed" ? { act: "move", state: "launched" } : gone ? { act: "move", state: "awaiting", note: "The launch did not land and was not charged. It is tried again." } : { act: "wait" };
    case "launched": return { act: "buy" };
    case "buying": return s.sent === "confirmed" ? { act: "move", state: "bought" } : gone ? { act: "move", state: "bought", note: "The first buy did not go through, so nothing was spent on it." } : { act: "wait" };
    case "bought": return { act: "sweep" };
    case "sweeping": return s.sent === "confirmed" ? { act: "move", state: "done" } : gone ? { act: "move", state: "bought" } : { act: "wait" };
    case "returning": return s.sent === "confirmed" ? { act: "move", state: "returned" } : gone ? { act: "move", state: "awaiting" } : { act: "wait" };
    default: return { act: "none" };
  }
}

/** SOL can be returned only before the launch is sent; after that the order finishes and hands everything over. */
export const percWalletlessCanReturn = (state: PercWalletlessState) => state === "awaiting";

const SYSTEM = "11111111111111111111111111111111", BUDGET = "ComputeBudget111111111111111111111111111111", ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const TOKENS = ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"];
export type PercWalletlessStep = { program: string; accounts: readonly string[]; data: Uint8Array };
/**
 * Why a transfer out of a one-time address must not be signed, or null: it may only open the receiver's own token
 * account, move coins into that account, close its emptied account back to itself, and send SOL to the receiver.
 */
export function percWalletlessOutProblem(steps: readonly PercWalletlessStep[], w: { payer: string; receiver: string; receiverAccount: string | null }): string | null {
  const bad = "The hand-over was not shaped as expected. Nothing was sent.";
  let moved = false;
  for (const s of steps) {
    if (s.program === BUDGET) continue;
    if (s.program === SYSTEM) {
      // Transfer: tag 2, from the one-time address to the receiver.
      if (s.data.length !== 12 || s.data[0] !== 2 || s.data[1] !== 0 || s.accounts[0] !== w.payer || s.accounts[1] !== w.receiver) return bad;
      moved = true;
    } else if (s.program === ATA) {
      // Create (idempotent): payer, the account, its owner, the coin.
      if (s.data.length !== 1 || s.data[0] !== 1 || s.accounts[0] !== w.payer || s.accounts[1] !== w.receiverAccount || s.accounts[2] !== w.receiver) return bad;
    } else if (TOKENS.includes(s.program)) {
      if (s.data[0] === 12) { if (!w.receiverAccount || s.accounts[2] !== w.receiverAccount || s.accounts[3] !== w.payer) return bad; moved = true; }
      else if (s.data[0] === 9) { if (s.accounts[1] !== w.payer || s.accounts[2] !== w.payer) return bad; }
      else return bad;
    } else return bad;
  }
  return moved ? null : bad;
}
