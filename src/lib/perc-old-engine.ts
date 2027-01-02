/**
 * The first engine is closing. Pure. While `PERC_OLD_ENGINE_CLOSING` is true nothing new starts on it through this
 * site: no position, no deposit, no market, no vault deposit. Closing, reducing and withdrawing are never refused.
 * It is a rule of this website; the engine itself cannot be told to refuse a wallet that calls its programs directly.
 */
export const PERC_OLD_ENGINE_CLOSING: boolean = true;
/**
 * The closing date, UTC. People get seven full days, so it is the eighth day after the day on which this went live.
 */
export const PERC_OLD_ENGINE_DATE = "2027-01-08";
/** The moment it starts. */
export const PERC_OLD_ENGINE_ENDS = Date.parse(`${PERC_OLD_ENGINE_DATE}T00:00:00Z`);
const DAY = new Date(PERC_OLD_ENGINE_ENDS).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** The first sentence while no new market is there, in two parts: the first one keeps its place unseen until the state of the opening is known. */
export const PERC_OLD_ENGINE_BEFORE = ["New Bitcoin and SOL markets are coming; ", `close your position in these old ones before ${DAY}.`] as const;
/** Shown on every market and vault page of the first engine and on the front page: one sentence that always stands there (this one once a new market is there, and what is said of the new ones follows it: `PercNewSaid`), and the rest behind "More". */
export const PERC_OLD_ENGINE_NOTICE = [
  `Close your position in these old markets before ${DAY}.`,
  "The old markets take no new trades or deposits. Your money stays yours: you can withdraw it here before and after that date. A position still open then closes at the last market price.",
] as const;
/** Beside a control that is switched off. */
export const PERC_OLD_ENGINE_SHUT = "These markets are closing: you can no longer open or deposit here. You can still close, reduce and withdraw.";
/** Beside, and in answer to, a new coin whose fees would go into one of these markets: the plan is fixed at launch, and they could never be put in. */
export const PERC_OLD_ENGINE_FEES = "PERC's markets are closing, so the fees of a new coin cannot be put into one of them. Choose another use for them. Nothing was saved or sent.";
/** What a refused transaction is answered with. */
export const PERC_OLD_ENGINE_REFUSED = "These markets run on our first engine and are closing. You can no longer open or deposit here, so nothing was sent. Closing and withdrawing still work.";

type Call = { program: string; data: Uint8Array };
/** A new exchange (0), a new market (2), a deposit (6) or a two-sided trade (11) that is not reduce-only (1) on the engine, or a deposit (2) into its vault program. */
export function percOldEngineStarts(calls: readonly Call[], p: { engine: string; vault: string }): string | null {
  return calls.some((c) => (c.program === p.engine && ([0, 2, 6].includes(c.data[0] ?? -1) || (c.data[0] === 11 && c.data[1] !== 1))) || (c.program === p.vault && c.data[0] === 2)) ? PERC_OLD_ENGINE_REFUSED : null;
}
