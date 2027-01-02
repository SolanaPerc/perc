/**
 * The markets on the new engine: what each of them has, and the words that go with them. Pure. The numbers of SOL's
 * market stand in `perc-beta-markets.ts`.
 *
 * One exchange, one market, one pool. The site's server takes their addresses from its own setting, never from a request.
 * Without it the market does not exist for the site: no page, no reading. SOL's addresses are in `docs/sol-market.json`.
 */
export type PercBetaAddresses = {
  /** The four programs. */
  core: string; adapterProgram: string; propAmm: string; poolOracle: string;
  /** The exchange, its one market, the market's price link and price feed. */
  dex: string; market: string; adapter: string; feed: string;
  /** PERC's own pool: the trading account that takes the other side, and the account with its price rules. */
  poolAccount: string; poolRules: string;
  /** Where fees and the market's rent go. Read back from the market and compared. */
  rewardRecipient: string; rentTo: string;
};

/** The coin everything is paid in. */
export const PERC_BETA_USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

/** What a market, its price link and its pool must say on Solana. The first two can never be changed, so a market with others is not ours. The pool's can: with others this site opens nothing. */
export type PercBetaTerms = {
  market: { readonly imBps: bigint; readonly mmBps: bigint; readonly liqFeeBps: bigint; readonly tradeFeeBps: bigint; readonly maxMoveBps: bigint; readonly maxOi: bigint; readonly minMm: bigint; readonly maxStaleness: bigint; readonly fundingCfg: bigint; readonly maxFrontBps: number };
  adapter: { readonly maxFeedAge: bigint; readonly maxConfBps: bigint };
  pool: { readonly halfSpreadBps: bigint; readonly impactBps: bigint; readonly maxFillQty: bigint; readonly maxAge: bigint; readonly maxConfBps: bigint; readonly staleCentiBps: bigint };
};
/** This site's own limits. They are stricter than the programs' and bind only this site. Money in millionths of a USDC, sizes in millionths of the traded coin. */
export type PercBetaLimits = {
  /** In tenths: the position against the money that is left after the order's own cost. The engine takes a little more. */
  readonly leverageTenths: bigint;
  readonly orderUsdc: bigint; readonly orderUnits: bigint; readonly orderLeastUsdc: bigint;
  readonly walletUsdc: bigint; readonly totalUsdc: bigint;
  /** The place for newcomers: when the total above is reached, a wallet can still bring its money here up to `newUsdc`, until all together have `newTotalUsdc`. So nobody shuts the others out by filling the first total. */
  readonly newUsdc: bigint; readonly newTotalUsdc: bigint;
  /** Slots after which nobody has shown the feed an honest pool for too long, and after which the market's own price counts as old here. */
  readonly lookSlots: bigint; readonly priceSlots: bigint;
};
/** Mainnet's measured slot time in milliseconds, used only to show slots as seconds. */
export const PERC_BETA_SLOT_MS = 217;

/** The label. Shown on the market, before the first deposit and before the first order, word for word. */
export const PERC_BETA_LABEL = "Beta. Nobody independent has checked this code. In a fast crash winners may not be paid in full and the market can close for good. Put in only what you can lose.";
/** The one clear line beside the order box, in the label's own words. The label itself stands in "How this market works" and in the review. */
export const PERC_BETA_SHORT = "Beta, with real money. Nobody independent has checked this code. Put in only what you can lose.";
/** What a very fast market does to an order. It stands in the order box, so that it is read before an order and not after one. */
export const PERC_BETA_FAST = [
  "After a very sudden price jump this market can pause for some minutes. Orders then wait until its price has caught up, closing ones too.",
  "If the other side runs out of money in such a jump, your winning position can be closed for you at the current price, without an order from you.",
] as const;
/** Who can change the programs, from what Solana says now. `authorities` null: not read. */
export function percBetaChangers(authorities: readonly (string | null)[] | null): string {
  if (!authorities?.length) return "Who can change the programs could not be read from Solana just now. Treat them as changeable.";
  const keys = [...new Set(authorities.filter((a): a is string => a !== null))];
  if (!keys.length) return "Nobody can change these programs any more. That also means that a mistake in them cannot be repaired.";
  return `The programs can be changed by ${keys.length === 1 ? "one key" : `${keys.length} keys`}: ${keys.join(", ")}. Whoever holds it could change the rules your money is held under.`;
}

/** How far from the quote a close may fill, in basis points. */
export const PERC_BETA_SLIP = 100n;
export const PERC_BETA_WORDS = {
  catchUp: "The price is catching up, try again in a minute.",
  notOpen: "This beta is not open here.",
  exitOnly: "Only closing, reducing and taking money out work here now. Opening and depositing are switched off.",
  closeOnly: "Close-only: opening and depositing are paused. You can still close, reduce and take money out.",
  unprotected: "Our monitor reports a problem with this market, so opening and depositing wait. This does not stop closing or taking money out.",
  unknown: "We could not read a fresh report from our monitor, so opening and depositing wait. This does not stop closing or taking money out.",
  oldLook: "Nobody has confirmed the price for too long, so opening and depositing wait.",
  oldPrice: "The market's price is too old, so opening and depositing wait.",
  windingDown: "This market is ending. Nothing new can be opened.",
  terms: "The market on Solana does not match what this page was built for, so opening and depositing are off.",
  paused: "PERC's pool is paused, so orders are not filled now. This also stops closing until it is back. Free money can still be taken out.",
  poolGone: "PERC's pool cannot be found on Solana just now, so no order can be filled, also none that closes. Free money still comes out, and if the market ends, positions close at its last price.",
  otherWallet: "Another account in your wallet signed this, so it was not sent. Switch back to the connected one, or connect the other one here.",
  overtaken: "Your position just changed. Look at it and try again.",
  positionOrPrice: "Your position or the price just changed. Look at both and try again.",
  foreign: "This trading account also holds a position in a market that is not PERC's. Another market in the same account can empty it. Close that position first; nothing new is opened here with it.",
  unread: "Solana could not be read just now. Nothing was signed or sent.",
  notKnown: "Solana does not say yet whether this landed, but your account has changed. Look at it before you send anything again.",
  notRead: "Solana does not say yet whether this landed, and your account could not be read just now. Look at it before you send anything again.",
  oneWay: "Only one of our two connections to Solana answers just now, so opening and depositing wait. Closing and taking money out still work.",
  apart: "Our two connections to Solana do not agree just now, so opening and depositing wait. Closing and taking money out still work.",
  over: "Our two connections to Solana never agreed how this ended. Its time is over, and both show the same account now. Look at your balance and your position before you send it again.",
  second: "One of our two connections to Solana has answered, the other one is still being asked. Numbers stand here when both show the same. You can close and take money out already.",
  uncounted: "Our two connections to Solana do not both show the same trading accounts of yours, so depositing waits.",
  unsummed: "What all traders have here together could not be counted just now, so depositing waits. This page asks again by itself.",
  noUsdc: "There is no USDC in your wallet yet.",
  mostOwn: "You already have the most that one wallet may have here.",
  full: "The beta is full: all traders together already have the most this site takes.",
  lone: "After this, by the practice run of one of our two connections to Solana. The other one has not shown the same",
  hasOne: "This wallet already has a trading account here. Load this page again.",
  moved: "The price is no longer the one this order was made for, so nothing was opened. Look at the new numbers and try again.",
  onWay: "Your last deposit still holds its place here. Try again in two minutes.",
  othersOnWay: "Other deposits hold the last places here just now. Try again in two minutes.",
  oddRent: "Solana's answer about the cost of a new trading account cannot be right, so nothing was signed or sent. Try again in a minute.",
  timeOver: "Its time is over and Solana knows no such transaction. Look at your balance and your position before you send it again.",
  waits: "One transaction of yours is not settled yet, so opening and depositing wait. You can still close, reduce and take money out.",
  lagging: "Solana's answer was older than one this page already had. Nothing was signed or sent. Try again.",
} as const;

/** The switch as it was read. Null: it could not be read, which counts as off. */
export type PercBetaSwitch = { mode: "off" | "test" | "on"; closeOnly: boolean; testWallets: readonly string[]; /** False: this market was never open for everybody, so only PERC's own wallets have accounts in it. Missing: it may have been. */ opened?: false } | null;
export type PercBetaView = "hidden" | "exit" | "full";
/** What a test wallet signs, as plain text, to see a market that is on test. It is no transaction. Good for `PERC_BETA_TEST_SECONDS`. */
export const percBetaTestText = (wallet: string, at: number): string => `PERC: show me the markets that are being tested.\nWallet: ${wallet}\nThis text moves no money.\nTime: ${at}`;
export const PERC_BETA_TEST_SECONDS = 12 * 3600;
/** Who gets which page. A wallet that already has an account here can always get its money out, whatever the switch says. Before the market was ever open it has to show that it is that wallet: else anybody who names one of ours would see the market. */
export function percBetaView(o: { exists: boolean; settings: PercBetaSwitch; wallet: string | null; hasAccount: boolean; /** The wallet itself has shown that it is the one (`percBetaTestText`, or its signature under a transaction). Only a market on test asks for that. */ signed?: boolean }): PercBetaView {
  if (!o.exists) return "hidden";
  const s = o.settings;
  if (s && (s.mode === "on" || (s.mode === "test" && o.signed === true && o.wallet !== null && s.testWallets.includes(o.wallet)))) return "full";
  return o.hasAccount && (o.signed === true || s?.opened !== false) ? "exit" : "hidden";
}
/** The settings row as it came from the database. Anything unexpected reads as not readable, never as on. */
export function percBetaSwitchRead(row: unknown): PercBetaSwitch {
  if (typeof row !== "object" || row === null) return null;
  const r = row as Record<string, unknown>, mode = r["mode"], wallets = r["test_wallets"];
  if ((mode !== "off" && mode !== "test" && mode !== "on") || typeof r["close_only"] !== "boolean") return null;
  if (!Array.isArray(wallets) || wallets.some((w) => typeof w !== "string")) return null;
  return { mode, closeOnly: r["close_only"], testWallets: wallets as string[], ...(r["opened"] === false && mode !== "on" ? { opened: false as const } : {}) };
}

type Room = { walletUsdc: bigint; totalUsdc: bigint; newUsdc: bigint; newTotalUsdc: bigint };
/**
 * How much this wallet may still bring, by this site's own limits. `held`: what it has here. `all`: what everybody has here
 * together, each wallet counted with at most `walletUsdc`. Null: one of the two is not known, so nothing for now.
 */
export function percBetaPlace(L: Room, held: bigint | null, all: bigint | null): { most: bigint; /** What stops it first: its own limit, everybody's, or everybody's with only the newcomers' place left. */ by: "own" | "all" | "new" } | null {
  if (held === null || all === null) return null;
  const least = (a: bigint, b: bigint) => (a < b ? a : b), own = L.walletUsdc - held, first = L.totalUsdc - all, late = least(L.newUsdc - held, L.newTotalUsdc - all), room = first > late ? first : late, most = least(own, room);
  return { most: most > 0n ? most : 0n, by: own <= room ? "own" : late > 0n && late >= first ? "new" : "all" };
}
/** The largest deposit that every limit and the wallet itself allow now. */
export function percBetaMostIn(L: Room, wallet: bigint, held: bigint | null, all: bigint | null): bigint {
  const most = percBetaPlace(L, held, all)?.most ?? 0n;
  return wallet < most ? wallet : most;
}

/** Millionths of a USDC as dollars and cents. Losses round away from zero and money you have rounds down, so nothing looks better than it is. */
export function percBetaUsd(units: bigint, places = 2): string {
  const step = 10n ** BigInt(6 - places), neg = units < 0n, abs = neg ? -units : units, cut = neg ? (abs + step - 1n) / step : abs / step;
  const whole = cut / 10n ** BigInt(places), frac = (cut % 10n ** BigInt(places)).toString().padStart(places, "0");
  return `${neg && cut > 0n ? "-" : ""}${whole.toString().replace(/\B(?=(\d{3})+$)/g, ",")}${places ? `.${frac}` : ""}`;
}
/** Millionths of the traded coin. */
export const percBetaBtc = (units: bigint): string => `${units / 1_000_000n}.${(units % 1_000_000n).toString().padStart(6, "0")}`;
/** Lamports as SOL. What is needed rounds up and what is there rounds down, so the two never look equal when they are not. */
export const percBetaSol = (lamports: bigint, up = false): string => `${(Number((lamports + (up ? 9_999n : 0n)) / 10_000n) / 100_000).toFixed(5).replace(/(\.\d\d\d*?)0+$/, "$1")} SOL`;
/** What a wallet with too little SOL is told. */
export const percBetaNoSol = (need: bigint, has: bigint | null): string => `Not enough SOL. This needs about ${percBetaSol(need, true)} in your wallet${has === null ? "" : `, and it has ${percBetaSol(has)}`}. Add SOL, then try again.`;
/** After the wallet has signed, until Solana says how it ended. Not knowing yet is not a failure, and is never told as one. */
/** What is told while the two connections to Solana do not agree how a transaction ended, or only one of them answers that it does not know it. */
export function percBetaDoubt(d: { outcome?: string; err?: unknown; alone?: true | undefined; split?: "seen" | "ends" | undefined }): string {
  const look = "Look at your position.";
  if (d.split === "ends") return `One of our two connections to Solana says it went through, the other says it was refused there. ${look}`;
  if (d.split) return `One of our two connections to Solana says it ${d.err ? "was refused there" : "landed"}, the other does not know it. ${look}`;
  if (d.alone && (d.outcome === "confirmed" || d.outcome === "failed")) return `One of our two connections to Solana says it ${d.outcome === "failed" ? "was refused there" : "landed"}, the other one does not answer. ${look}`;
  if (d.alone && d.outcome === "pending") return `One of our two connections to Solana has seen it and not confirmed it, the other one does not answer. ${look}`;
  return d.alone ? `One of our two connections to Solana does not know it, and the other one does not answer. ${look}` : `Solana does not say clearly how this ended. ${look}`;
}
export const PERC_BETA_SENT = "Sent. Waiting for Solana…";
/** The same when it takes longer than usual, or after a reload. */
export const PERC_BETA_SENT_LONG = "It can still land, so do not send it again. This page keeps asking.";
export const PERC_BETA_NO_STOPS = "No stop orders here yet";
/** Slots as a rough age in words. */
export function percBetaAge(slots: bigint): string {
  const s = Math.round((Number(slots < 0n ? 0n : slots) * PERC_BETA_SLOT_MS) / 1000);
  return s < 90 ? `${s} seconds` : s < 5400 ? `${Math.round(s / 60)} minutes` : `${Math.round(s / 3600)} hours`;
}
/** The same, rounded up: for a price that is the most somebody pays, and for the price at which a long is liquidated. */
export const percBetaUsdUp = (units: bigint, places = 2): string => { const step = 10n ** BigInt(6 - places); return percBetaUsd(units > 0n ? ((units + step - 1n) / step) * step : units, places); };
/** The price at which a position could be liquidated, never shown further away than it is. */
export const percBetaLiq = (price: bigint, long: boolean): string => (long ? percBetaUsdUp(price) : percBetaUsd(price));
