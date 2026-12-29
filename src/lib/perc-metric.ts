/**
 * PERC metric feeds (`programs/perc-metric`): markets on numbers that are not coin prices. Pure: the three metrics'
 * fixed terms, the byte layouts of the program's two instructions and two accounts, the step rule of a post, and the
 * snapshot a post is computed from. Nothing here signs, sends or reads the network.
 *
 * Trust: one site-held poster key decides every number, inside each feed's limits. Never described as a
 * decentralised oracle.
 */
import { sha256 } from "@noble/hashes/sha2.js";

/** True since the owner's word of 28 Dec 2026 23:57 UTC: the three feeds are open and each order on their markets carries a post. Pages and launch code quote this. */
export const PERC_METRIC_LIVE = true;
/** On Solana mainnet since 28 Dec 2026, read back byte for byte and equal to `PERC_METRIC_BUILD`; PERC's deploy wallet can still replace it. */
export const PERC_METRIC_PROGRAM: string | null = "2eeNrUqBaZGMcLQDLDsW9iiNChxEB729XTV9nswtuj7z";
export const PERC_METRIC_DEPLOY_TX = "4uCLzPu9NtXHwDGfW6izBvGcUkfqoX6sNpi8G6n9tEagbyohpLBmaaaP12rMwhsBgtSeXxpfN2ahSErV89AakSt8";
/** The only key the program lets post; derived from the sealed mainnet seed, public address only. Not the coin-price poster. */
export const PERC_METRIC_POSTER = "8KDtVSKHyuznTUkypcoJhfATFfNzoBKPzYwZU4JneFPa", PERC_METRIC_POSTER_TAG = "perc-metric-poster-v1";
export const PERC_METRIC_BUILD = { bytes: 77_560, sha256: "e17bfcac88745fcc727c2ff7ef5d94abb2bf305270e3e513a6675d64cb330881" } as const;
export const PERC_METRIC_FEED_SIZE = 32, PERC_METRIC_SPEC_SIZE = 160, PERC_METRIC_MAX_PRICE = 1_000_000_000_000n, PERC_METRIC_MOVE_CAP_BPS = 2_500n;
export const PERC_METRIC_REFUSALS: Record<number, string> = {
  1: "Only the poster key can post a number.", 2: "That is not a feed of this program, or not the feed these terms belong to.", 3: "That number is zero or above what a market can take.",
  4: "This feed is already open.", 5: "These terms are not allowed.", 6: "That post moves the number further than one step.", 7: "The feed's wait since its last post is not over.",
};

export type PercMetricKey = "holders" | "volume" | "profit";
export type PercMetricTerms = {
  key: PercMetricKey; name: string; symbol: string;
  /** The public definition. Its SHA-256 is part of the feed's address, so the wording can never change for that feed. */
  definition: string;
  /** Millionths of a dollar per one unit of the metric. */
  unit: bigint;
  /** The furthest one post may move the price, in hundredths of a percent of the last one. */
  maxMoveBps: bigint;
  /** The least number of slots between two posts. */
  minSlots: bigint;
  /** The feed's two accounts on Solana, derived from the terms above (tested); markets are priced by `feed`. */
  feed: string; spec: string;
  /** What the project's own market on it launches with. */
  leverage: 2 | 5; feeBps: 30;
};
/** One post per 150 slots (about a minute) and 2% a post: a number can at most double in about 35 posts. */
const PACE = { maxMoveBps: 200n, minSlots: 150n } as const;
export const PERC_METRICS: readonly PercMetricTerms[] = [
  { key: "holders", name: "PERC holders", symbol: "HOLDERS", unit: 10_000n, ...PACE, feed: "9xrpyLxvhUgr8yJzj2vagAuDdHZB9MXvET261f1Ht4kV", spec: "2GZczqy2AKo49F11e3qDo7KjtYrspsu89VHZ5FTZr4h9", leverage: 5, feeBps: 30,
    definition: "PERC holders, v1. The number of SPL token accounts of mint 2egvfkeDNvEShcRkRCyWitcm7eR5pRxJaarHyyXRperc on Solana mainnet that hold more than zero, counted from one finalized reading of every account of that mint. One holder is priced at $0.01. Token accounts are counted, not people: one person with two accounts counts twice, and a pool or an exchange counts once." },
  // Version 2, before any feed was opened: a floor of 100 so that one dollar is at most 1% (a value of 24 could never move inside a 2% step), and 10% a post because a day's volume can change many times over.
  { key: "volume", name: "PERC 24h volume", symbol: "VOLUME", unit: 10_000n, maxMoveBps: 1_000n, minSlots: 150n, feed: "BRL6U7jgb7oobxevJXBYDu3njiubkZFJunkw9hhUQGBA", spec: "B3ofkPVahSjAaFPxAaqeck2V8ReUTthgyhk3kRWAQXKw", leverage: 2, feeBps: 30,
    definition: "PERC 24-hour volume, v2. One hundred, plus the whole US dollars of confirmed buys and sells in the 24 hours before the reading, over every market listed by PERC on Solana mainnet whose margin coin is USDC: for each fill, quantity (six decimals) times price (six decimals), summed and rounded down to a dollar. Liquidations and markets margined in other coins are not counted. One dollar of volume is priced at $0.01. The added hundred keeps the number above zero on a day without trades and one dollar within one step." },
  { key: "profit", name: "PERC trader result", symbol: "PNL", unit: 10_000n, ...PACE, feed: "6va84BVSaaFn4CbaTSPCUAMXTC3sPAnTFkivsDgoW443", spec: "8GLwFz9XyCCMzh11fak17ZfBFzSFwtEMNkcDL8TbJcSj", leverage: 5, feeBps: 30,
    definition: "PERC trader result, v1. 100,000, plus the whole US dollars by which what traders hold and have taken out exceeds what they put in, over every USDC-margined market listed by PERC on Solana mainnet: (free balance of every trader account at the reading, plus all confirmed withdrawals) minus (all confirmed deposits), pool accounts excluded, rounded down to a dollar, and never less than 1. Unrealised gains and losses of open positions are not counted until they are closed. One dollar is priced at $0.01. The added 100,000 keeps the number above zero while traders are down by less than that." },
] as const;
export const percMetric = (key: string): PercMetricTerms | null => PERC_METRICS.find((m) => m.key === key) ?? null;
/** The metric a price account belongs to, or null: a market whose saved underlying is this address is a metric market. */
export const percMetricByFeed = (address: string | null | undefined): PercMetricTerms | null => (address ? PERC_METRICS.find((m) => m.feed === address) ?? null : null);
/** A saved reading is used for posts this long before the number is computed again. */
export const PERC_METRIC_READING_MS = 5 * 60_000;
/**
 * The project's markets on these feeds start with a pool of one USDC (owner's choice, 29 Dec 2026). The engine's usual
 * smallest margin of one coin would leave such a pool unable to take any order, so these markets set it to a cent:
 * one order is then about ten cents at most.
 */
export const PERC_METRIC_POOL = 1_000_000n, PERC_METRIC_MIN_MARGIN = 10_000n;
/** The only wallet whose market on a metric feed is listed. */
export const PERC_METRIC_LAUNCHER = "7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB";
/** What every page showing a metric market says about its price. */
export const PERC_METRIC_TRUST = "This number is computed by PERC's server from public data and written by one key the site holds. The program limits how far and how often it moves and keeps the hash of each reading; it cannot check the number, and nobody outside has reviewed it. It moves only when someone posts, one step at a time, so it can lag the real figure.";

const u64 = (v: bigint): Uint8Array => { if (v < 0n || v >= 1n << 64n) throw new Error("That number does not fit."); const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, v, true); return b; };
const join = (...parts: Uint8Array[]): Uint8Array => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const text = (s: string) => new TextEncoder().encode(s);
export const percMetricHex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

export const percMetricDefinitionHash = (t: Pick<PercMetricTerms, "definition">): Uint8Array => sha256(text(t.definition));
/** Why the program would refuse these terms, or null. */
export function percMetricTermsProblem(t: Pick<PercMetricTerms, "unit" | "maxMoveBps" | "minSlots">): string | null {
  if (t.unit <= 0n || t.unit > PERC_METRIC_MAX_PRICE) return "The price of one unit must be above zero and at most what a market can take.";
  if (t.maxMoveBps <= 0n || t.maxMoveBps > PERC_METRIC_MOVE_CAP_BPS) return "One post may move the number by at most 25%.";
  if (t.minSlots <= 0n) return "Two posts must be at least one slot apart.";
  return null;
}
/** A feed's name: the hash of everything fixed about it, as the program computes it. Both its addresses derive from this. */
export function percMetricId(t: Pick<PercMetricTerms, "definition" | "unit" | "maxMoveBps" | "minSlots">): Uint8Array {
  return sha256(join(text("perc-metric-v1"), percMetricDefinitionHash(t), u64(t.unit), u64(t.maxMoveBps), u64(t.minSlots)));
}
/** Program op 0: open a feed with these terms at its two derived addresses. */
export function percMetricOpenData(t: Pick<PercMetricTerms, "definition" | "unit" | "maxMoveBps" | "minSlots">, feedBump: number, specBump: number): Uint8Array {
  const problem = percMetricTermsProblem(t); if (problem) throw new Error(problem);
  return join(Uint8Array.of(0), percMetricDefinitionHash(t), u64(t.unit), u64(t.maxMoveBps), u64(t.minSlots), Uint8Array.of(feedBump, specBump));
}
/** Program op 1: post `value` (the metric in its own units) with the hash of the snapshot it was computed from. */
export function percMetricPostData(value: bigint, evidence: Uint8Array): Uint8Array {
  if (value <= 0n) throw new Error("A posted number must be above zero.");
  if (evidence.length !== 32) throw new Error("The snapshot hash is 32 bytes.");
  return join(Uint8Array.of(1), u64(value), evidence);
}
/** The price a post may write: the target, or as far towards it as one post may go. Always at least one unit, as in the program. */
export function percMetricStep(last: bigint, target: bigint, maxMoveBps: bigint): bigint {
  const share = (last * maxMoveBps) / 10_000n, room = share > 1n ? share : 1n;
  if (target > last) return target < last + room ? target : last + room;
  return target > last - room ? target : last - room;
}
/**
 * The value to post next so that the feed moves towards `target` without being refused: whole units of the metric,
 * the furthest one post may go. `last` is the feed's value now, or null before its first post (which is free).
 */
export function percMetricNextValue(t: Pick<PercMetricTerms, "unit" | "maxMoveBps">, last: bigint | null, target: bigint): bigint {
  if (target <= 0n) throw new Error("A metric's value must be above zero.");
  if (target * t.unit > PERC_METRIC_MAX_PRICE) throw new Error("That value is above what a market can take.");
  if (last === null) return target;
  const price = percMetricStep(last * t.unit, target * t.unit, t.maxMoveBps);
  // Whole units only: round towards the last value, so the post never lands past its step.
  const value = target > last ? price / t.unit : (price + t.unit - 1n) / t.unit;
  return value === last && target !== last && t.unit === 1n ? percMetricStep(last, target, t.maxMoveBps) : value;
}

/**
 * The value a post should carry now. Before the first post: the target. While the feed's wait since its last move is
 * not over, or the target is where the feed already is: the feed's own value again, which only renews its slot.
 * Otherwise one step towards the target. `spec` is the chain's record, `slot` the chain's slot now.
 */
export function percMetricPostValue(t: Pick<PercMetricTerms, "unit" | "maxMoveBps" | "minSlots">, spec: Pick<PercMetricSpec, "posts" | "value" | "slot"> | null, slot: bigint, target: bigint): bigint {
  if (!spec || spec.posts === 0n) return percMetricNextValue(t, null, target);
  // One slot of slack: a post rehearsed now must still be allowed when it lands.
  if (target === spec.value || slot < spec.slot + t.minSlots + 1n) return spec.value;
  return percMetricNextValue(t, spec.value, target);
}

export type PercMetricFeed = { price: bigint; conf: bigint; slot: bigint };
export function percMetricReadFeed(data: Uint8Array | null | undefined): PercMetricFeed | null {
  if (!data || data.length !== PERC_METRIC_FEED_SIZE) return null;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return v.getUint32(0, true) === 0x44454546 ? { price: v.getBigUint64(8, true), conf: v.getBigUint64(16, true), slot: v.getBigUint64(24, true) } : null;
}
export type PercMetricSpec = { id: string; definitionHash: string; unit: bigint; maxMoveBps: bigint; minSlots: bigint; price: bigint; slot: bigint; posts: bigint; value: bigint; evidence: string };
/** A feed's terms and last post as the chain holds them, or null when the bytes are not a spec account. */
export function percMetricReadSpec(data: Uint8Array | null | undefined): PercMetricSpec | null {
  if (!data || data.length !== PERC_METRIC_SPEC_SIZE) return null;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength), n = (at: number) => v.getBigUint64(at, true), hex = (at: number) => percMetricHex(data.subarray(at, at + 32));
  if (v.getUint32(0, true) !== 0x50534d50) return null;
  return { id: hex(8), definitionHash: hex(40), unit: n(72), maxMoveBps: n(80), minSlots: n(88), price: n(96), slot: n(104), posts: n(112), value: n(120), evidence: hex(128) };
}

// ---------------------------------------------------------------- the three numbers, from the data they are defined on
const DOLLAR = 1_000_000n;
/** Holders: token accounts with more than zero. */
export const percHoldersValue = (balances: readonly bigint[]): bigint => BigInt(balances.filter((b) => b > 0n).length);
/** 24-hour volume: one hundred, plus whole dollars of buys and sells. `qty` and `price` carry six decimals. */
export function percVolumeValue(fills: readonly { kind: string; qty: bigint | null; price: bigint | null }[]): bigint {
  let micro = 0n;
  for (const f of fills) if ((f.kind === "buy" || f.kind === "sell") && f.qty !== null && f.price !== null && f.qty > 0n && f.price > 0n) micro += (f.qty * f.price) / DOLLAR;
  return 100n + micro / DOLLAR;
}
/** Trader result: 100,000 plus whole dollars of (free balances + withdrawals - deposits), never under 1. All in USDC's six decimals. */
export function percProfitValue(r: { balances: readonly bigint[]; deposits: readonly bigint[]; withdrawals: readonly bigint[] }): bigint {
  const sum = (xs: readonly bigint[]) => xs.reduce((n, x) => n + (x > 0n ? x : 0n), 0n);
  const net = sum(r.balances) + sum(r.withdrawals) - sum(r.deposits);
  // Round down to a dollar, also below zero.
  const dollars = net >= 0n ? net / DOLLAR : -((-net + DOLLAR - 1n) / DOLLAR), value = 100_000n + dollars;
  return value > 1n ? value : 1n;
}

/** What a post was computed from, in one fixed wording: the poster publishes this text, and its SHA-256 goes on chain with the number. */
export type PercMetricSnapshot = { metric: PercMetricKey; id: string; value: string; at: string; slot: string; inputs: Record<string, string | string[]> };
export function percMetricSnapshotText(s: PercMetricSnapshot): string {
  const inputs = Object.keys(s.inputs).sort().map((k) => [k, s.inputs[k]] as const);
  return JSON.stringify({ metric: s.metric, id: s.id, value: s.value, at: s.at, slot: s.slot, inputs: Object.fromEntries(inputs) });
}
export const percMetricEvidence = (s: PercMetricSnapshot): Uint8Array => sha256(text(percMetricSnapshotText(s)));
