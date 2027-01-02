// @vitest-environment node
/** The rule for two providers by itself, without a market: what may be made of two answers. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PERC_TWO_WAIT, percAgreed, percAskBoth, percBothSay, percEither, percUnlike, type PercTwo, type PercWay } from "@/lib/perc-two";

beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { vi.useRealTimers(); });
const at = <T,>(ms: number, x: T) => new Promise<T>((yes) => { setTimeout(() => yes(x), ms); }), never = () => new Promise<never>(() => {}), two = <T,>(x: () => Promise<T>, y: () => Promise<T>) => percAskBoth((way) => (way === 1 ? x() : y()));
/** What came of it, and after how long. */
const run = async <T,>(work: Promise<T>): Promise<[T, number]> => { const from = Date.now(); let end: [T, number] | null = null; void work.then((x) => { end = [x, Date.now() - from]; }); for (let i = 0; !end && i < 400; i++) await vi.advanceTimersByTimeAsync(50); if (!end) throw new Error("never"); return end; };
const swap = <T,>([x, y]: readonly [T, T]) => [[x, y], [y, x]] as const;

it("asks both at the same moment, and leaves no timer behind", async () => {
  const asked: PercWay[] = [], a = percAskBoth(async (way) => { asked.push(way); return way; }); expect(asked).toEqual([1, 2]); expect(await run(a.both)).toEqual([[1, 2], 0]); expect(vi.getTimerCount()).toBe(0);
});
it("an error, an empty answer and one that comes too late are all silence; the other one's answer is there at once", async () => {
  for (const bad of [async () => { throw new Error("down"); }, async () => null, async () => undefined, never, () => at(60_000, "late")]) for (const [x, y] of swap<() => Promise<unknown>>([bad as never, async () => "well"])) {
    const a = two(x, y), i = x === bad ? 1 : 0; expect((await run(a.each[i]!))).toEqual(["well", 0]); const [both, ms] = await run(a.both); expect(both).toEqual(i ? [null, "well"] : ["well", null]); expect(ms).toBeLessThanOrEqual(PERC_TWO_WAIT.slower);
  }
  expect((await run(two(never, never).both))).toEqual([[null, null], PERC_TWO_WAIT.most]);
});
it("the way out is the first that shows something, whoever says otherwise, and nobody is waited for; only 'nothing' needs both", async () => {
  const shows = (x: string) => x === "mine", out = (x: () => Promise<string>, y: () => Promise<string>, first?: PercWay) => run(percEither(two(x, y), shows, first));
  expect(await out(never, async () => "mine")).toEqual([{ way: 2, value: "mine" }, 0]); expect(await out(async () => "mine", async () => "none")).toEqual([{ way: 1, value: "mine" }, 0]); expect(await out(async () => "none", () => at(500, "mine"))).toEqual([{ way: 2, value: "mine" }, 500]);
  expect((await out(async () => "none", async () => "none"))[0]).toBeNull(); expect(await out(async () => "none", never)).toEqual([null, PERC_TWO_WAIT.slower]);
  expect((await out(async () => "mine", () => at(500, "mine"), 2))[0], "the one that is to come first").toMatchObject({ way: 2 }); expect((await out(async () => "mine", never, 2))[0]).toMatchObject({ way: 1 });
});
it("what both say is said by both, and the same; one alone says nothing", () => {
  expect(percBothSay(["a", "a"], percUnlike)).toEqual({ ok: true, two: ["a", "a"] }); expect(percBothSay(["a", "b"], percUnlike)).toEqual({ ok: false, why: "apart", by: true }); for (const x of [[null, "a"], ["a", null], [null, null]] as PercTwo<string>[]) expect(percBothSay(x, percUnlike)).toEqual({ ok: false, why: "silent" });
  expect(percUnlike({ a: 1n }, { a: 1n })).toBeNull(); expect(percUnlike({ a: 1n }, { a: 1 })).toBe(true); expect(percUnlike([null], [0])).toBe(true);
});
it("a step behind is asked again, three times in all; a silent one is not, and an answer that is too old never counts", async () => {
  const wait = async () => {}, ask = (...said: PercTwo<number>[]) => { let n = 0; return [async () => said[Math.min(n++, said.length - 1)]!, () => n] as const; };
  for (const [said, want, times] of [[[[1, 1]], { ok: true, two: [1, 1] }, 1], [[[1, 2], [2, 2]], { ok: true, two: [2, 2] }, 2], [[[1, 2]], { ok: false, why: "apart", by: true, two: [1, 2] }, 3], [[[1, null]], { ok: false, why: "silent", by: null, two: [1, null] }, 1], [[[0, 0]], { ok: false, why: "apart", by: null, two: [0, 0] }, 3]] as [PercTwo<number>[], object, number][]) { const [q, n] = ask(...said); expect(await percAgreed(q, percUnlike, { good: (x) => x > 0, wait })).toEqual(want); expect(n()).toBe(times); }
});
