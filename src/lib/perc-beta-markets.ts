/**
 * The markets on the new engine. Pure. Everything in which they differ stands here, and the code around it takes one of
 * them at a time. SOL is open. Bitcoin is coming; its numbers will stand here when it opens.
 *
 * The site's server reads a market's addresses from its own settings. SOL's are in `docs/sol-market.json`. Each market has
 * an exchange of its own, so money, positions and losses of one never touch the other.
 */
import { PERC_BETA_FAST, PERC_BETA_SLOT_MS, PERC_BETA_WORDS, percBetaBtc, percBetaUsd, type PercBetaAddresses, type PercBetaLimits, type PercBetaTerms } from "./perc-beta";
import { ENGINES, FIRST_ENGINE, engineOf, isEngine, runs, type Engine } from "./perc-engine-table";

export const PERC_BETA_COINS = ["SOL"] as const;
export type PercBetaCoin = (typeof PERC_BETA_COINS)[number];
/** The addresses of one market, and which market it is. `guard`: the key that signs the depth guard's notices. */
export type PercBetaPlace = PercBetaAddresses & { coin: PercBetaCoin; guard?: string; /** Which version of the engine its programs are (`perc-engine-table.ts`), when it is not the first one. */ engine?: string };

export type PercBetaSpec = {
  coin: PercBetaCoin; name: string; pair: string;
  /** What people call it. */
  called: string;
  /** The traded coin. Sizes are millionths of it. */
  unit: string;
  /** The Orca pool the price comes from. `mint` set: read by the many-coin price program, which wants the coin's mint too. */
  orcaPool: string; mint: string | null;
  /** The least liquidity of that pool for which the feed takes a price, written into the feed once. Null: this feed has no such setting. */
  floor: bigint | null;
  terms: PercBetaTerms;
  limits: PercBetaLimits;
  /** True: a guard watches how deep the price's pool is. Without its fresh "open" nothing is opened or deposited. */
  guarded: boolean;
};
/** Every market here is the first one in its exchange. An older one could stand before it when money is paid out. */
export const PERC_BETA_FIRST = 1n;

/** SOL. Its terms on Solana, about 56 dollars a side at a price of 59.46, and this site's limits. */
const SOL: PercBetaSpec = {
  coin: "SOL", name: "SOL beta", pair: "SOL / USDC", called: "SOL", unit: "SOL",
  orcaPool: "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE", mint: "So11111111111111111111111111111111111111112", floor: 2_000_000_000_000n,
  terms: {
    market: { imBps: 2597n, mmBps: 2077n, liqFeeBps: 50n, tradeFeeBps: 10n, maxMoveBps: 100n, maxOi: 941_873n, minMm: 100_000n, maxStaleness: 9000n, fundingCfg: 10n << 32n, maxFrontBps: 5000 },
    adapter: { maxFeedAge: 150n, maxConfBps: 300n },
    pool: { halfSpreadBps: 100n, impactBps: 0n, maxFillQty: 753_498n, maxAge: 150n, maxConfBps: 300n, staleCentiBps: 5n },
  },
  limits: { leverageTenths: 30n, orderUsdc: 20_000_000n, orderUnits: 753_498n, orderLeastUsdc: 5_000_000n, walletUsdc: 10_000_000n, totalUsdc: 60_000_000n, newUsdc: 5_000_000n, newTotalUsdc: 120_000_000n, lookSlots: 63n, priceSlots: 300n },
  guarded: true,
};
export const PERC_BETA_SPECS: Readonly<Record<PercBetaCoin, PercBetaSpec>> = {
  SOL,
};
/** The terms that differ on the newer engine, which SOL's open market runs: the trade fee. Of the first engine's markets nothing changes. */
const onNewer = (s: PercBetaSpec): PercBetaSpec => ({ ...s, terms: { ...s.terms, market: { ...s.terms.market, tradeFeeBps: 5n } } });
const LATER: Readonly<Record<PercBetaCoin, PercBetaSpec>> = { SOL: onNewer(PERC_BETA_SPECS.SOL) };
/** An unknown coin is an error, never the first market. `engine`: the market's own, said by the setting; its terms can be others. */
export function percBetaSpec(a: { coin: PercBetaCoin; engine?: string }): PercBetaSpec {
  const all = isEngine(a.engine) && "minBufferBps" in ENGINES[a.engine].createMarket ? LATER : PERC_BETA_SPECS, s = Object.hasOwn(all, a.coin) ? all[a.coin] : undefined;
  if (!s) throw new Error("No such market.");
  return s;
}

// ---- the words, made from the numbers above, so that they cannot say something else ----

const percent = (tenBps: number): string => `${tenBps / 10}%`;
/** How far the price may go against a position with the highest leverage of this site until it can be taken over, in tenths of a percent, rounded down. By the market's own margin rule, funding left out. */
export function percBetaReach(spec: PercBetaSpec): { down: number; up: number } {
  const l = 10 / Number(spec.limits.leverageTenths), mm = Number(spec.terms.market.mmBps) / 10_000;
  return { down: Math.floor((1 - (1 - l) / (1 - mm)) * 1000), up: Math.floor(((1 + l) / (1 + mm) - 1) * 1000) };
}
export const percBetaLeverage = (spec: PercBetaSpec): string => `${Number(spec.limits.leverageTenths) / 10}x`;
/** What this market offers, in one line. */
export const percBetaLead = (spec: PercBetaSpec): string => `Go long or short on ${spec.called} with up to ${percBetaLeverage(spec)}, from ${spec.limits.orderLeastUsdc / 1_000_000n} dollars. Your trading account belongs to your wallet, and one signature opens a position.`;
/** What somebody has to know before using it. */
export function percBetaFacts(spec: PercBetaSpec): string[] {
  const { market: m, pool } = spec.terms, far = percBetaReach(spec), fee = Number(m.tradeFeeBps) / 10, half = Number(pool.halfSpreadBps) / 10, minutes = Math.floor((Number(m.maxStaleness) * PERC_BETA_SLOT_MS) / 60_000), hours = Math.floor((72_000 * PERC_BETA_SLOT_MS) / 3_600_000);
  return [
    `At ${percBetaLeverage(spec)}, the most this page allows, your position, or a part of it, can be liquidated when the price falls about ${percent(far.down)} (long) or rises about ${percent(far.up)} (short). Less leverage gives you more room. A liquidation costs ${percent(Number(m.liqFeeBps) / 10)} of what is liquidated; what is left after it is yours.`,
    `Opening or adding to a position costs a fee of ${percent(fee)}; closing costs no fee. Every order, also one that closes, pays PERC's spread of ${percent(half)} or a little more. Opening and closing together cost about ${percent(fee + 2 * half)} of the position. Longs and shorts can also pay each other up to ${percent(Number(m.fundingCfg >> 32n) / 10)} in about ${hours} hours.`,
    `PERC's own pool, with PERC's own money, is on the other side of every order. ${spec.guarded ? "If it runs out of money, you cannot close until it is back or the market ends." : "While it is paused or out of money, no order is filled, also none that closes, until it is back or the market ends. Free money can still be taken out."}`,
    ...(spec.guarded ? [
      "The price comes from one trading pool on Solana, and PERC watches how much money is in it. When it gets too little, opening and depositing stop and PERC's pool is halted; you then close through PERC's guard, and your wallet asks twice. If none of PERC's guards answers just then, closing waits until one is back. Free money can still be taken out while the price is fresh.",
      "If the price itself looks false, closing usually waits about a minute. Then you get the market's price or that of the big exchanges, whichever is worse for you. If the two are about 4% apart or more, it waits until they are nearer.",
      "Whoever pushes that one pool's price for some minutes can liquidate a position that would have held at the true price. Less leverage gives you more room for that too.",
    ] : []),
    "One person can fill this market. It is small: when a side is full, nobody else can open there until somebody closes.",
    `If there is no new price for ${minutes} minutes, anybody can end this market for good. Positions then close at the last price. Until a new price arrives you may not be able to close or take money out.`,
    "The Percolator engine under this market is new and has no outside audit.",
  ];
}

/** What stands in the order box, so that it is read before an order: what a very fast market does, and in a guarded one the halt, the wait and a pushed price. */
export const percBetaFast = (spec: Pick<PercBetaSpec, "guarded" | "called">): readonly string[] => (spec.guarded ? [...PERC_BETA_FAST,
  `When the pool behind ${spec.called}'s price gets thin, PERC halts its own pool. You then close through PERC's guard, and your wallet asks twice.`,
  "If the price looks false, closing usually waits about a minute. A price pushed for some minutes can liquidate positions: leave yourself room."] : PERC_BETA_FAST);

const NAMES = ["core", "adapterProgram", "propAmm", "poolOracle", "dex", "market", "adapter", "feed", "poolAccount", "poolRules", "rewardRecipient", "rentTo"] as const satisfies readonly (keyof PercBetaAddresses)[];
/** What belongs to one market only. The programs and the receivers of fees may be the same for both. */
const OWN = ["dex", "market", "adapter", "feed", "poolAccount", "poolRules"] as const;
const isKey = (x: unknown): x is string => typeof x === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x);
/** The engine of this market: sizes and places of everything read or built for it. It is said by the setting for these programs, and never guessed from an account. */
export function percBetaEngine(a: PercBetaPlace): Engine {
  const name = a.engine ?? FIRST_ENGINE;
  for (const p of [a.core, a.adapterProgram, a.propAmm]) runs(p, name);
  return engineOf(a.core);
}
/** A market's addresses from the server's setting (JSON). Anything missing, unknown, named twice or without its guard: null, and there is no such market. */
export function percBetaPlaceRead(coin: PercBetaCoin, text: string | undefined): PercBetaPlace | null {
  try {
    const x = JSON.parse(text ?? "") as Record<string, unknown>, guarded = PERC_BETA_SPECS[coin].guarded, names: string[] = [...NAMES, ...(guarded ? ["guard"] : [])];
    if (typeof x !== "object" || x === null || x["coin"] !== coin || !isEngine(x["engine"]) || Object.keys(x).length !== names.length + 2 || names.some((n) => !isKey(x[n]))) return null;
    return new Set(OWN.map((n) => x[n])).size === OWN.length ? (x as PercBetaPlace) : null;
  } catch { return null; }
}
/**
 * The markets that exist. Two that share an exchange, a market, a price or a pool are not two markets: then the later one does not
 * exist. Nor does a later one that names another engine for a program of an earlier one: a slip in one setting never takes the other market away.
 */
export function percBetaApart(all: readonly (PercBetaPlace | null)[]): PercBetaPlace[] {
  const out: PercBetaPlace[] = [], used = new Set<string>(), engines = new Map<string, string>();
  for (const p of all) {
    const programs = p ? [p.core, p.adapterProgram, p.propAmm] : [], name = p?.engine ?? FIRST_ENGINE;
    if (!p || OWN.some((n) => used.has(p[n])) || programs.some((x) => (engines.get(x) ?? name) !== name)) continue;
    OWN.forEach((n) => used.add(p[n])); programs.forEach((x) => engines.set(x, name)); out.push(p);
  }
  return out;
}
/** The markets of a server's settings. SOL stands first: a slip in the setting of a later one must never cost SOL. */
export const percBetaSet = (env: Record<string, string | undefined>): PercBetaPlace[] => percBetaApart([percBetaPlaceRead("SOL", env["PERC_BETA_SOL"])]);

/** What the depth guard says. Null: this market has none. A notice that could not be read counts as "close_only". */
export type PercBetaDepth = { mode: "open" | "close_only" | "stopped"; text: string } | null;
export const PERC_BETA_DEPTH_UNREAD: NonNullable<PercBetaDepth> = { mode: "close_only", text: "The safety check of this market could not be read." };
/** Why nothing is opened or deposited, or null. */
export const percBetaDepthProblem = (spec: Pick<PercBetaSpec, "guarded">, depth: PercBetaDepth): string | null =>
  !spec.guarded || depth?.mode === "open" ? null
    : depth?.mode === "stopped" ? `Trading here is halted: the price may be false. ${depth.text} Money that no position needs can still be taken out. Closing through PERC's guard comes back after about a minute, as soon as enough exchanges can be read.`.replace(/ {2,}/g, " ")
      : !depth || depth.text === PERC_BETA_DEPTH_UNREAD.text ? `Opening and depositing are halted. ${PERC_BETA_DEPTH_UNREAD.text} You can still take free money out, and close while PERC's pool is open. While it is halted too, closing waits for PERC's guard.`
        : `Opening and depositing are halted. ${depth.text} You can still close, reduce and take money out.`.replace(/ {2,}/g, " ");

/** The guard's answer to a close: a transaction it has signed, or why not. */
export type PercBetaDoorAnswer = { ok: true; transaction: string; lastValidBlockHeight: number } | { ok: false; text: string; /** What it could sign now, when only the asked price was in the way (USDC times 10^6). */ price?: string };
/** What a wallet signs, as plain text, to show that it is the one that wants to close. It is no transaction. */
export const percBetaDoorText = (coin: PercBetaCoin, ask: { account: string; contracts: string; limit: string }, at: number): string => // a buyer's worst price is rounded up and a seller's down; the text does not say which it is, so it says all digits
  `PERC ${PERC_BETA_SPECS[coin].name}: I want to close up to ${percBetaBtc(BigInt(ask.contracts))} ${PERC_BETA_SPECS[coin].unit} of my position through PERC's guard, at a price not worse than ${percBetaUsd(BigInt(ask.limit), 6)} USDC.\nTrading account: ${ask.account}\nThis text moves no money. The transaction comes next.\nTime: ${at}`;
/** What it means for this market that PERC's pool is halted. */
export const percBetaPaused = (spec: Pick<PercBetaSpec, "guarded">): string => (spec.guarded ? "PERC's pool is halted, so nothing new is opened. You close through PERC's guard: press close below, and your wallet asks twice." : PERC_BETA_WORDS.paused);
