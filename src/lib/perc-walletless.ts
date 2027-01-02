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
/** How many swaps, settings and launches of one order may be sent without landing. After that many everything left goes back by itself. */
export const PERC_WALLETLESS_TRIES = 5;
/** The most network fee one of them may have cost: Solana keeps it when a step fails. A swap's is capped at 25,000, a launch's is 25,000. */
export const PERC_WALLETLESS_TRY_LAMPORTS = 60_000n;
/** What a paid order must still hold to go on: the whole payment, less the fees its own failed tries may have cost. Before a first try that is the whole payment. */
export const percWalletlessFloor = (venue: PercWalletlessVenue, tries: number) => percWalletlessNeed(venue) - BigInt(Math.min(tries, PERC_WALLETLESS_TRIES)) * PERC_WALLETLESS_TRY_LAMPORTS;
/** For how long the next step may be refused at every rehearsal before everything goes back by itself. */
export const PERC_WALLETLESS_REFUSED_MS = 3_600_000;
/** SOL to the last lamport and without rounding, so that a payment that is not all there never reads as if it were. */
export const percWalletlessSol = (lamports: bigint): string => { const part = (lamports % 1_000_000_000n).toString().padStart(9, "0").replace(/0+$/, ""); return `${lamports / 1_000_000_000n}${part ? `.${part}` : ""}`; };
/** The most a hand-over's network fee may be; the exact fee is asked from Solana so the address ends empty. */
export const PERC_WALLETLESS_FEE_LAMPORTS = 25_000n;
/** From this much on a leftover can go to any wallet. A smaller one goes to a wallet that exists, or to a new one if it is at least Solana's minimum balance, which is asked from Solana. */
export const PERC_WALLETLESS_DUST_LAMPORTS = 1_000_000n;

/**
 * What stays at the address when a payment out could not take everything in one go: enough for the next one's fee, for opening
 * the receiver's account, and for the address to stay on Solana whatever a stranger adds to it. It follows with a later look.
 */
export const PERC_WALLETLESS_KEEP_LAMPORTS = 3_000_000n;
/** How many accounts strangers opened at the address one payment out also empties, and how many of those may be ones it cannot close. */
export const PERC_WALLETLESS_EXTRAS = { most: 6, unclosable: 3 } as const;
/** For how many days the five-minute job looks at the address of an order that is finished, and of one that was not paid. The page looks at any age. */
export const PERC_WALLETLESS_WATCH_DAYS = { finished: 30, unpaid: 90 } as const;
export const PERC_WALLETLESS_TOO_LITTLE = "What is at the payment address is too little to send to a wallet that is not on Solana yet. It goes back to you once the wallet exists or more arrives.";
export const PERC_WALLETLESS_COINS_LEFT = "Some coins are still at the payment address. They are sent to your address by themselves as soon as they can be. Solana’s fees for that need about 0.003 SOL at the payment address; what is not used comes to you.";
/** The order's reference in what a visitor pasted, or null. */
export const percWalletlessReference = (text: string): string | null => text.toLowerCase().match(/(?<![0-9a-f-])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![0-9a-f-])/)?.[0] ?? null;

export type PercWalletlessState = "awaiting" | "swapping" | "swapped" | "settling" | "settled" | "launching" | "launched" | "buying" | "bought" | "sweeping" | "done" | "returning" | "returned";
export type PercWalletlessSent = "confirmed" | "failed" | "unknown";
export type PercWalletlessNext = { act: "wait" } | { act: "swap" } | { act: "settings" } | { act: "launch" } | { act: "buy" } | { act: "sweep" } | { act: "return" } | { act: "forward" } | { act: "move"; state: PercWalletlessState; note?: string; /** How many steps have not landed by now, when this is one of them. */ tries?: number } | { act: "none" };

/** What the page says while a step that did not land is tried again. A step that failed cost its fee; one that never landed cost nothing. */
const tryAgain = (what: string, failed: boolean) => `${what} ${failed ? "failed on Solana, which kept its network fee" : "did not land on Solana in time and cost nothing"}. It is tried again by itself; after ${PERC_WALLETLESS_TRIES} tries that do not go through, everything left is sent back to you.`;

/**
 * The one thing an order does next. A sent transaction is settled before anything else is built: confirmed moves on,
 * failed or expired steps back (the swap, the settings, the launch and the hand-over are tried again; a pump.fun first
 * buy that missed is skipped, so the order can never buy twice), and one still in flight waits. Swaps, settings and launches
 * are tried `PERC_WALLETLESS_TRIES` times in all; then the order goes back as if it was cancelled. A Meteora order swaps
 * its first-buy SOL into PERC, creates the curve's settings, then the coin with the buy inside it.
 * A cancelled order only ever goes back: whatever step was in flight is settled first, a launch that landed all the same is
 * finished and handed over, and everything else is returned. A return that did not land is sent again; it never steps back
 * to a state from which the order could swap, settle or launch.
 * A finished order never changes its state again: what still arrives at its address is only sent on to the receiver.
 */
export function percWalletlessNext(s: { venue?: PercWalletlessVenue; state: PercWalletlessState; funded: boolean; sent: PercWalletlessSent | null; expired: boolean; /** The visitor called the order off, at any time before. */ cancelled?: boolean; /** SOL is at the address. Asked only of a finished order, whose `sent` is what was last sent on. */ left?: boolean; /** Swaps, settings and launches sent before that did not land. `funded` allows for what they cost. */ tries?: number }): PercWalletlessNext {
  const gone = s.sent === "failed" || (s.sent === "unknown" && s.expired), meteora = s.venue === "meteora";
  const back: PercWalletlessNext = { act: "move", state: "returning", note: "" };
  if (s.cancelled && (percWalletlessCanReturn(s.state) || ((s.state === "swapping" || s.state === "settling") && (gone || s.sent === "confirmed")) || (s.state === "launching" && gone))) return back;
  const before = s.tries ?? 0, tries = before + 1;
  const again = (state: PercWalletlessState, what: string): PercWalletlessNext => (tries >= PERC_WALLETLESS_TRIES ? { ...back, tries } : { act: "move", state, note: tryAgain(what, s.sent === "failed"), tries });
  switch (s.state) {
    // An order that was paid and tried never waits for more SOL: it goes on, or back.
    case "awaiting": return s.funded ? { act: meteora ? "swap" : "launch" } : before > 0 ? back : { act: "wait" };
    case "swapping": return s.sent === "confirmed" ? { act: "move", state: "swapped" } : gone ? again("awaiting", "The swap for the first buy") : { act: "wait" };
    case "swapped": return { act: "settings" };
    case "settling": return s.sent === "confirmed" ? { act: "move", state: "settled" } : gone ? again("swapped", "Creating the coin’s settings") : { act: "wait" };
    case "settled": return { act: "launch" };
    case "launching": return s.sent === "confirmed" ? { act: "move", state: "launched" } : gone ? again(meteora ? "settled" : "awaiting", "The launch") : { act: "wait" };
    // A Meteora coin's first buy is inside its launch, so there is no buy of its own to send.
    case "launched": return meteora ? { act: "move", state: "bought" } : { act: "buy" };
    case "buying": return s.sent === "confirmed" ? { act: "move", state: "bought" } : gone ? { act: "move", state: "bought", note: s.sent === "failed" ? "The first buy failed on Solana, so no coins were bought; only its network fee was spent." : "The first buy did not go through, so nothing was spent on it." } : { act: "wait" };
    case "bought": return { act: "sweep" };
    case "sweeping": return s.sent === "confirmed" ? { act: "move", state: "done" } : gone ? { act: "move", state: "bought" } : { act: "wait" };
    case "returning": return s.sent === "confirmed" ? { act: "move", state: "returned" } : gone || s.sent === null ? { act: "return" } : { act: "wait" };
    default: return !s.left ? { act: "none" } : s.sent === "unknown" && !s.expired ? { act: "wait" } : { act: "forward" };
  }
}

/** An order can be called off only before its coin's launch is sent: then everything at its address, SOL and any PERC already bought, goes to the receiver. */
export const percWalletlessCanReturn = (state: PercWalletlessState) => state === "awaiting" || state === "swapped" || state === "settled";
/** A step that is on its way when the visitor cancels: the cancellation is kept, and decides what follows once the step has settled. */
export const percWalletlessCancelLater = (state: PercWalletlessState) => state === "swapping" || state === "settling" || state === "launching";

/** What Solana says about an address: null when there is no account there yet. `bytes` is 0 for an account without data. */
export type PercWalletlessAccount = { owner: string; executable: boolean; bytes: number } | null;
export const PERC_WALLETLESS_NO_WALLET = "This address is not a wallet. Give the address of a Solana wallet you control: SOL and coins sent to a coin, a token account or a program are lost.";
/**
 * Why an address may not receive an order's coins and SOL, or null. An address nobody has used yet is a new, empty wallet and
 * may; an existing one must be a plain account of the System Program without data. Solana's own addresses never may,
 * whatever is there: they are written with a long run of ones, which no wallet's address has by chance.
 */
export function percWalletlessReceiverProblem(address: string, account: PercWalletlessAccount): string | null {
  if (/1{10}/.test(address)) return PERC_WALLETLESS_NO_WALLET;
  return account === null || (account.owner === SYSTEM && !account.executable && account.bytes === 0) ? null : PERC_WALLETLESS_NO_WALLET;
}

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
/** The two token programs, the older one first. */
export const PERC_TOKEN_PROGRAMS = ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"] as readonly string[];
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
    } else if (PERC_TOKEN_PROGRAMS.includes(s.program)) {
      if (s.data[0] === 12) { if (!w.receiverAccounts.includes(s.accounts[2] ?? "") || s.accounts[3] !== w.payer) return bad; moved = true; }
      else if (s.data[0] === 9) { if (s.accounts[1] !== w.payer || s.accounts[2] !== w.payer) return bad; }
      else return bad;
    } else return bad;
  }
  return moved ? null : bad;
}
