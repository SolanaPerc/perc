// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { percCrispPosition, percCrispSpacing, percCrispZoom, percFrame, percGlide, percGlidingScale, percPlaceOf, percTimeLabel, percTimeOf } from "@/lib/perc-chart-motion";

describe("the price scale", () => {
  it("draws the first range as it is, then glides and arrives exactly", () => {
    const g = percGlide(70); expect(g.step({ minValue: 10, maxValue: 20 }, 0)).toEqual({ range: { minValue: 10, maxValue: 20 }, done: true });
    const first = g.step({ minValue: 10, maxValue: 30 }, 16); expect(first.done).toBe(false); expect(first.range.maxValue).toBeGreaterThan(20); expect(first.range.maxValue).toBeLessThan(24);
    let last = first; for (let t = 32; t < 1000 && !last.done; t += 16) last = g.step({ minValue: 10, maxValue: 30 }, t);
    expect(last).toEqual({ range: { minValue: 10, maxValue: 30 }, done: true });
    g.reset(); expect(g.step({ minValue: 900, maxValue: 950 }, 1001).range).toEqual({ minValue: 900, maxValue: 950 });
  });
  it("is drawn again once per frame for both scales, until both have arrived", () => {
    const due: (() => void)[] = []; let now = 0, drawn = 0; vi.stubGlobal("requestAnimationFrame", (f: () => void) => due.push(f)); vi.stubGlobal("cancelAnimationFrame", () => {}); vi.spyOn(performance, "now").mockImplementation(() => now);
    let high = 20; const draw = () => { drawn += 1; for (const s of [price, volume]) s.provider(() => ({ priceRange: { minValue: 10, maxValue: high } })); }, again = percFrame(draw), price = percGlidingScale(again.ask), volume = percGlidingScale(again.ask);
    draw(); expect(due).toHaveLength(0); high = 30; draw(); expect(due).toHaveLength(1);
    for (let i = 0; i < 200 && due.length; i++) { now += 4; const was = drawn; due.shift()!(); expect(drawn).toBe(was + 1); expect(due.length).toBeLessThanOrEqual(1); }
    expect(due).toHaveLength(0); expect(price.provider(() => ({ priceRange: { minValue: 10, maxValue: 30 } }))!.priceRange).toEqual({ minValue: 10, maxValue: 30 });
    vi.unstubAllGlobals(); vi.restoreAllMocks();
  });
});
describe("the time under the pointer", () => {
  it("is written as before, and the month's name is asked for once", () => {
    const name = vi.spyOn(Date.prototype, "toLocaleString"), label = percTimeLabel("en-US");
    expect(label(Date.UTC(2026, 11, 28, 5, 30) / 1000)).toBe("28 Dec '26   05:30"); expect(label(Date.UTC(2026, 11, 3, 23, 5) / 1000)).toBe("03 Dec '26   23:05"); expect(name).toHaveBeenCalledTimes(1);
    expect(label(Date.UTC(2027, 0, 1) / 1000)).toBe("01 Jan '27   00:00"); expect(name).toHaveBeenCalledTimes(2); name.mockRestore();
  });
});
describe("the distance between candles", () => {
  it("is always a whole number of the screen's pixels, and no candle stands between two", () => {
    for (const ratio of [1, 1.1, 1.25, 1.5, 2, 3]) for (const wish of [0.4, 2.5, 3.4, 7.04, 21.3, 400]) {
      const s = percCrispSpacing(wish, ratio), px = s * ratio; expect(px).toBeCloseTo(Math.round(px), 9); expect(px).toBeGreaterThanOrEqual(2); expect(s).toBeLessThanOrEqual(60.5);
      const p = percCrispPosition(6, s, ratio) * s * ratio; expect(p - Math.floor(p)).toBeCloseTo(0.07, 6);
    }
  });
});
describe("zooming with the wheel", () => {
  afterEach(() => { document.body.innerHTML = ""; });
  it("keeps the candle under the pointer in its place, stops the page from scrolling, and lets go when the chart goes", () => {
    const box = document.createElement("div"); document.body.append(box); vi.spyOn(box, "getBoundingClientRect").mockReturnValue({ left: 100 } as DOMRect);
    let spacing = 8, position = 6; const time = { options: () => ({ barSpacing: spacing }), width: () => 800, scrollPosition: () => position, scrollToPosition: (p: number) => { position = p; }, applyOptions: (o: { barSpacing?: number }) => { spacing = o.barSpacing ?? spacing; } };
    const zoom = percCrispZoom(box, { timeScale: () => time } as never), under = () => position - (800 - 300) / spacing, was = under();
    const turn = (deltaY: number, deltaX = 0) => { const e = new WheelEvent("wheel", { deltaY, deltaX, clientX: 400, cancelable: true }); box.dispatchEvent(e); return e.defaultPrevented; };
    expect(turn(100)).toBe(true); expect(spacing).toBe(7); expect(Math.abs(under() - was) * spacing).toBeLessThan(1);
    // Small turns add up instead of being rounded away.
    const now = spacing; for (let i = 0; i < 12; i++) turn(-10); expect(spacing).toBeGreaterThan(now);
    for (let i = 0; i < 80; i++) turn(100); expect(spacing).toBe(2);
    expect(turn(1, 50)).toBe(false); zoom.stop(); expect(turn(-100)).toBe(false); expect(spacing).toBe(2);
  });
});
describe("a range and two fingers", () => {
  afterEach(() => { document.body.innerHTML = ""; vi.unstubAllGlobals(); });
  /** Like the library: what it is told holds from the next frame on. */
  const lab = () => {
    const box = document.createElement("div"), due: (() => void)[] = []; document.body.append(box); let spacing = 7, position = 6, lock = false, wide = 800; const later = (f: () => void) => { due.push(f); return due.length; };
    vi.stubGlobal("requestAnimationFrame", later); vi.stubGlobal("cancelAnimationFrame", () => {});
    const time = { options: () => ({ barSpacing: spacing }), width: () => wide, scrollPosition: () => position, scrollToPosition: (p: number) => { later(() => { position = p; }); }, applyOptions: (o: { barSpacing?: number; lockVisibleTimeRangeOnResize?: boolean }) => { later(() => { spacing = o.barSpacing ?? spacing; lock = o.lockVisibleTimeRangeOnResize ?? lock; }); } };
    const frame = () => { for (const f of due.splice(0)) f(); }, touch = (type: string, ...x: number[]) => { const e = new Event(type, { cancelable: true }); Object.defineProperty(e, "touches", { value: x.map((clientX) => ({ clientX, clientY: 0 })) }); box.dispatchEvent(e); return e.defaultPrevented; };
    return { box, chart: { timeScale: () => time } as never, frame, touch, narrow: (to: number) => { wide = to; }, now: () => ({ spacing, position, lock, left: position - 800 / spacing + 1 }) };
  };
  it("shows exactly so many candles from side to side, also after a press on the chart, and whole pixels again at the next zoom", () => {
    const l = lab(), zoom = percCrispZoom(l.box, l.chart); zoom.span(289, 6); l.frame(); expect(l.now().spacing).toBeCloseTo(800 / 295, 9); expect(l.now().left).toBeCloseTo(-288, 6); expect(l.now().lock).toBe(true);
    l.box.dispatchEvent(new Event("pointerdown")); l.box.dispatchEvent(new Event("pointerup")); window.dispatchEvent(new Event("resize")); l.frame(); expect(l.now().spacing).toBeCloseTo(800 / 295, 9);
    l.box.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, clientX: 400 })); l.box.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, clientX: 400 })); l.frame(); expect(l.now().spacing).toBe(3); expect(l.now().lock).toBe(false); zoom.stop();
  });
  it("shows the whole range also when the price scale takes more room in the frame that draws it", () => {
    const l = lab(), zoom = percCrispZoom(l.box, l.chart); zoom.span(366, 6); l.frame(); l.narrow(780); for (let i = 0; i < 9; i++) l.frame(); expect(l.now().spacing).toBeCloseTo(780 / 372, 9); expect(l.now().position).toBe(6); zoom.stop();
  });
  it("follows two fingers one to one, however many steps come within one frame, and the place between them stays", () => {
    const l = lab(), zoom = percCrispZoom(l.box, l.chart), under = () => l.now().position - (800 - 200) / l.now().spacing, was = under(); l.touch("touchstart", 150); l.touch("touchstart", 150, 250); expect(l.touch("touchmove", 125, 275)).toBe(true); l.touch("touchmove", 100, 300); l.touch("touchmove", 100, 300); l.frame(); expect(l.now().spacing).toBeCloseTo(14, 9); expect(under()).toBeCloseTo(was, 6);
    // The finger that stays longer does not drag the chart along.
    const heard = vi.fn(), paper = l.box.appendChild(document.createElement("canvas")); paper.addEventListener("touchmove", heard); const e = new Event("touchmove", { bubbles: true, cancelable: true }); l.touch("touchend", 300); Object.defineProperty(e, "touches", { value: [{ clientX: 500, clientY: 0 }] }); paper.dispatchEvent(e); expect(heard).not.toHaveBeenCalled(); l.touch("touchend"); zoom.stop();
  });
  it("hands over to another size where its own candles end, with the distance that is wanted", () => {
    const l = lab(), other = vi.fn((each: number) => each < 2), zoom = percCrispZoom(l.box, l.chart, other); for (let i = 0; i < 40; i++) { l.box.dispatchEvent(new WheelEvent("wheel", { deltaY: 100, clientX: 400 })); l.frame(); } expect(l.now().spacing).toBe(2); expect(other.mock.calls.some(([each]) => each < 2 && each > 1.7)).toBe(true); zoom.stop();
  });
  it("finds a moment's place among candles with holes, and back", () => {
    const times = [0, 60, 120, 300, 360]; for (const [t, p] of [[90, 1.5], [150, 2.5], [250, 3], [300, 3], [330, 3.5], [480, 6], [-60, -1]] as const) expect(percPlaceOf(times, 60, t)).toBeCloseTo(p, 9);
    for (const p of [-2, 0, 1.25, 3.5, 7]) expect(percPlaceOf(times, 60, percTimeOf(times, 60, p))).toBeCloseTo(p, 9); expect(percPlaceOf([], 60, 5)).toBe(0);
  });
});
