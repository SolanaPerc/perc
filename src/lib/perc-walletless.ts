/**
 * Walletless coin launches on pump.fun and Meteora: the visitor pays SOL to a one-time address the site holds the key
 * of, the site launches the coin from it, makes the stated first buy, and hands the coins and every leftover lamport to
 * the address the visitor named at the start. That key signs nothing else: its own coin's launch, one capped first buy
 * (on pump.fun a buy, on Meteora one capped swap of SOL into PERC that the launch then spends on the coin), and
 * transfers to that one address. Each transaction is saved before it is sent, and the next step waits until it settled.
 */
export const PERC_WALLETLESS_TAG = "perc-walletless-v1";
/** What an order must hold before the site launches: launch rent and fees, the fee wallet's network-fee SOL, the first buy at its stated most, and the hand-over. The rest comes back. */
export const PERC_WALLETLESS_NEED_LAMPORTS = 60_000_000n;
/** The same for a Meteora coin, which also pays for its curve's settings, its pool and the coin wallet's SOL (measured on the private chain: about 0.053 SOL used). */
export const PERC_WALLETLESS_METEORA_NEED_LAMPORTS = 80_000_000n;
export type PercWalletlessVenue = "pump" | "meteora";
export const percWalletlessNeed = (venue: PercWalletlessVenue) => (venue === "meteora" ? PERC_WALLETLESS_METEORA_NEED_LAMPORTS : PERC_WALLETLESS_NEED_LAMPORTS);
/** The most a hand-over's network fee may be; the exact fee is asked from Solana so the address ends empty. */
export const PERC_WALLETLESS_FEE_LAMPORTS = 25_000n;
/** A leftover smaller than this is not sent: an address that does not exist yet cannot receive less than Solana's minimum balance. */
export const PERC_WALLETLESS_DUST_LAMPORTS = 1_000_000n;

export type PercWalletlessState = "awaiting" | "swapping" | "swapped" | "settling" | "settled" | "launching" | "launched" | "buying" | "bought" | "sweeping" | "done" | "returning" | "returned";
export type PercWalletlessSent = "confirmed" | "failed" | "unknown";
export type PercWalletlessNext = { act: "wait" } | { act: "swap" } | { act: "settings" } | { act: "launch" } | { act: "buy" } | { act: "sweep" } | { act: "move"; state: PercWalletlessState; note?: string } | { act: "none" };

/**
 * The one thing an order does next. A sent transaction is settled before anything else is built: confirmed moves on,
 * failed or expired steps back (the swap, the settings, the launch and the hand-over are tried again; a pump.fun first
 * buy that missed is skipped, so the order can never buy twice), and one still in flight waits. A Meteora order swaps
 * its first-buy SOL into PERC, creates the curve's settings, then the coin with the buy inside it.
 */
export function percWalletlessNext(s: { venue?: PercWalletlessVenue; state: PercWalletlessState; funded: boolean; sent: PercWalletlessSent | null; expired: boolean; /** Where a return that did not land steps back to. */ resume?: PercWalletlessState | null }): PercWalletlessNext {
  const gone = s.sent === "failed" || (s.sent === "unknown" && s.expired), meteora = s.venue === "meteora";
  switch (s.state) {
    case "awaiting": return s.funded ? { act: meteora ? "swap" : "launch" } : { act: "wait" };
    case "swapping": return s.sent === "confirmed" ? { act: "move", state: "swapped" } : gone ? { act: "move", state: "awaiting", note: "The swap for the first buy did not land and was not charged. It is tried again." } : { act: "wait" };
    case "swapped": return { act: "settings" };
    case "settling": return s.sent === "confirmed" ? { act: "move", state: "settled" } : gone ? { act: "move", state: "swapped" } : { act: "wait" };
    case "settled": return { act: "launch" };
    case "launching": return s.sent === "confirmed" ? { act: "move", state: "launched" } : gone ? { act: "move", state: meteora ? "settled" : "awaiting", note: "The launch did not land and was not charged. It is tried again." } : { act: "wait" };
    // A Meteora coin's first buy is inside its launch, so there is no buy of its own to send.
    case "launched": return meteora ? { act: "move", state: "bought" } : { act: "buy" };
    case "buying": return s.sent === "confirmed" ? { act: "move", state: "bought" } : gone ? { act: "move", state: "bought", note: "The first buy did not go through, so nothing was spent on it." } : { act: "wait" };
    case "bought": return { act: "sweep" };
    case "sweeping": return s.sent === "confirmed" ? { act: "move", state: "done" } : gone ? { act: "move", state: "bought" } : { act: "wait" };
    case "returning": return s.sent === "confirmed" ? { act: "move", state: "returned" } : gone ? { act: "move", state: s.resume && percWalletlessCanReturn(s.resume) ? s.resume : "awaiting" } : { act: "wait" };
    default: return { act: "none" };
  }
}

/** An order can be called off only before its coin's launch is sent: then everything at its address, SOL and any PERC already bought, goes to the receiver. */
export const percWalletlessCanReturn = (state: PercWalletlessState) => state === "awaiting" || state === "swapped" || state === "settled";

/** What the first-buy swap may cost beyond the SOL swapped: its network fee and the deposit of the PERC account it opens. */
export const PERC_WALLETLESS_SWAP_EXTRA_LAMPORTS = 2_039_280n + 60_000n;
/** Why a rehearsed first-buy swap must not be signed, or null: it spends at most the stated SOL plus fee and deposit, and delivers at least the quoted PERC to the one-time address's own account. */
export function percWalletlessSwapProblem(m: { lamportsBefore: bigint; lamportsAfter: bigint; percBefore: bigint; percAfter: bigint; swap: bigint; atLeast: bigint }): string | null {
  if (m.atLeast <= 0n || m.percAfter - m.percBefore < m.atLeast) return "The swap would deliver less PERC than quoted. Nothing was sent.";
  const spent = m.lamportsBefore - m.lamportsAfter;
  if (spent < 0n || spent > m.swap + PERC_WALLETLESS_SWAP_EXTRA_LAMPORTS) return "The swap would spend more SOL than the first buy. Nothing was sent.";
  return null;
}

const SYSTEM = "11111111111111111111111111111111", BUDGET = "ComputeBudget111111111111111111111111111111", ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const TOKENS = ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"];
export type PercWalletlessStep = { program: string; accounts: readonly string[]; data: Uint8Array };
/**
 * Why a transfer out of a one-time address must not be signed, or null: it may only open the receiver's own token
 * account, move coins into that account, close its emptied account back to itself, and send SOL to the receiver.
 */
export function percWalletlessOutProblem(steps: readonly PercWalletlessStep[], w: { payer: string; receiver: string; /** The receiver's own token accounts for the coins handed over. */ receiverAccounts: readonly string[] }): string | null {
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
      if (s.data.length !== 1 || s.data[0] !== 1 || s.accounts[0] !== w.payer || !w.receiverAccounts.includes(s.accounts[1] ?? "") || s.accounts[2] !== w.receiver) return bad;
    } else if (TOKENS.includes(s.program)) {
      if (s.data[0] === 12) { if (!w.receiverAccounts.includes(s.accounts[2] ?? "") || s.accounts[3] !== w.payer) return bad; moved = true; }
      else if (s.data[0] === 9) { if (s.accounts[1] !== w.payer || s.accounts[2] !== w.payer) return bad; }
      else return bad;
    } else return bad;
  }
  return moved ? null : bad;
}
