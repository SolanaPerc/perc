/**
 * The one rule for what our two Solana providers say. Every reading, preparing, sending and settling of a beta market goes through here,
 * in the page and on the server. Pure.
 *
 * 1. Both are asked, at the same moment, for everything that decides about money (`percAskBoth`).
 * 2. THE WAY OUT, closing and taking out, is there when either of them shows something to close or take out. It is made with the one that shows
 *    it, and with the other one when that fails (`percEither`). A false answer can then at worst offer a close that Solana refuses.
 * 3. THE WAY IN, depositing, opening, making an account, needs both, and both have to say the same (`percBothSay`).
 * 4. WHAT IS TOLD as true is what both say. Where they differ the page says that, and whose number is whose.
 */
/** What each of the two said, the first one first. Null: nothing that can be used. */
export type PercTwo<T> = readonly [T | null, T | null];
export type PercWay = 1 | 2;
export const PERC_WAYS = [1, 2] as const;
/** In milliseconds. `slower`: so much longer than the faster one the other may take. */
export const PERC_TWO_WAIT = { slower: 2_000, most: 8_000 };
export type PercAsked<T> = { /** Each by itself, there as soon as it has answered. */ each: readonly [Promise<T | null>, Promise<T | null>]; /** Both, or what came in time. */ both: Promise<PercTwo<T>> };

/** Asks both at once. An error, an empty answer and one that comes too late are all null. `slower`: see `PERC_TWO_WAIT`. */
export function percAskBoth<T>(ask: (way: PercWay) => Promise<T | null | undefined>, wait: { slower: number; most: number } = PERC_TWO_WAIT): PercAsked<T> {
  const got: [T | null, T | null] = [null, null], open = [true, true], tell: ((x: T | null) => void)[] = [], timers: ReturnType<typeof setTimeout>[] = [];
  const end = (i: number, x: T | null) => {
    if (!open[i]) return;
    open[i] = false; got[i] = x; tell[i]!(x);
    if (!open.some(Boolean)) timers.forEach(clearTimeout);
    else if (x !== null) timers.push(setTimeout(() => end(1 - i, null), wait.slower));
  };
  const each = PERC_WAYS.map((_, i) => new Promise<T | null>((yes) => { tell[i] = yes; })) as [Promise<T | null>, Promise<T | null>];
  PERC_WAYS.forEach((way, i) => {
    timers.push(setTimeout(() => end(i, null), wait.most));
    void (async () => ask(way))().then((x) => end(i, x ?? null), () => end(i, null));
  });
  return { each, both: Promise.all(each).then(() => got) };
}
/** The way out: the first answer that shows something, and whose it is, without waiting for the other. `first`: this one's answer is waited for before the other's counts. Null: neither shows anything. */
export async function percEither<T>(asked: PercAsked<T>, shows: (x: T) => boolean, first: PercWay | null = null): Promise<{ way: PercWay; value: T } | null> {
  const one = async (way: PercWay) => { const value = await asked.each[way - 1]!; return value !== null && shows(value) ? { way, value } : null; };
  if (first) return (await one(first)) ?? one(first === 1 ? 2 : 1);
  return new Promise((yes) => { let left = 2; for (const way of PERC_WAYS) void one(way).then((x) => { if (x) yes(x); else if (--left === 0) yes(null); }); });
}
/** What both say. `unlike` names the difference between two answers, or is null. `why` "silent": one or both of them said nothing that can be used. */
export function percBothSay<T, D = true>(two: PercTwo<T>, unlike: (x: T, y: T) => D | null): { ok: true; two: readonly [T, T] } | { ok: false; why: "silent" } | { ok: false; why: "apart"; by: D } {
  const [x, y] = two;
  if (x === null || y === null) return { ok: false, why: "silent" };
  const by = unlike(x, y);
  return by === null ? { ok: true, two: [x, y] } : { ok: false, why: "apart", by };
}
/**
 * One question put to both until both say the same, three times at most: an honest one may be a step behind. `good`: an answer that counts, not one
 * from before the last transaction. A silent one is not asked again here. `two`: what was said last.
 */
export async function percAgreed<T, D = true>(ask: () => Promise<PercTwo<T>>, unlike: (x: T, y: T) => D | null, o: { good?: (x: T) => boolean; wait?: ((ms: number) => Promise<void>) | undefined } = {}): Promise<{ ok: true; two: readonly [T, T] } | { ok: false; why: "silent" | "apart"; by: D | null; two: PercTwo<T> }> {
  for (let i = 0; ; i++) {
    const two = await ask(), said = percBothSay(two, unlike);
    if (said.ok && said.two.every((x) => o.good?.(x) ?? true)) return said;
    if (i === 2 || (!said.ok && said.why === "silent")) return { ok: false, why: said.ok ? "apart" : said.why, by: !said.ok && said.why === "apart" ? said.by : null, two };
    await (o.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))))(500);
  }
}
/** The same value, for what is compared whole. */
export const percUnlike = (x: unknown, y: unknown): true | null => (percText(x) === percText(y) ? null : true);
const percText = (x: unknown): string => JSON.stringify(x, (_, v) => (typeof v === "bigint" ? `${v}n` : v)) ?? "";
