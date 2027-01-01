import type { AutoscaleInfo, IChartApi } from "lightweight-charts";

/**
 * How a chart moves. Two things made candles flicker while the chart was dragged: the price scale jumped each time a high or
 * low came into view or left it, and candles whose distance is not a whole number of screen pixels were each rounded another
 * way in every frame. Here the scale glides to its new place, and the distance is always a whole number of pixels.
 * A screen of 240 pictures a second leaves four milliseconds for each, so what a drag asks for is done once per frame.
 */

/** Runs `run` in the next frame, once, however often it is asked for until then. */
export function percFrame(run: () => void) {
  let frame = 0;
  return { ask: () => { frame ||= requestAnimationFrame(() => { frame = 0; run(); }); }, stop: () => { cancelAnimationFrame(frame); frame = 0; } };
}

type Range = { minValue: number; maxValue: number };
/** Follows a price range with a short glide. `step` gives the range to draw now and whether it has arrived. */
export function percGlide(ms = 70) {
  let shown: Range | null = null, at = 0;
  return {
    /** The next range is drawn as it is: another coin, another interval, the first candles. */
    reset: () => { shown = null; },
    step: (to: Range, now: number): { range: Range; done: boolean } => {
      const span = Math.max(to.maxValue - to.minValue, 0), k = shown ? 1 - Math.exp(-Math.max(0, now - at) / ms) : 1;
      at = now;
      if (!shown || !(span > 0)) { shown = { ...to }; return { range: shown, done: true }; }
      const next: Range = { minValue: shown.minValue + (to.minValue - shown.minValue) * k, maxValue: shown.maxValue + (to.maxValue - shown.maxValue) * k };
      const done = Math.abs(next.minValue - to.minValue) + Math.abs(next.maxValue - to.maxValue) < span * 0.001;
      shown = done ? { ...to } : next;
      return { range: shown, done };
    },
  };
}

/** A series' own scale with that glide. `again` asks for the chart to be drawn once more. */
export function percGlidingScale(again: () => void, own: (range: Range) => Range = (r) => r) {
  const glide = percGlide(), calm = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  let still = calm;
  return {
    provider: (base: () => AutoscaleInfo | null): AutoscaleInfo | null => {
      const got = base(), range = got?.priceRange;
      if (!got || !range) return got;
      const to = own({ minValue: range.minValue, maxValue: range.maxValue });
      if (still) glide.reset();
      const { range: now, done } = glide.step(to, performance.now());
      if (!done) again();
      return { ...got, priceRange: now };
    },
    reset: glide.reset,
    /** While it is on, every range is drawn where it belongs: for a picture of the chart. */
    still: (on: boolean) => { still = on || calm; },
  };
}

/** The time under the pointer, written as the chart library writes it ("28 Dec '26   05:30"). The library asks the browser for the month's name again at every movement, which cost more than drawing the candles. */
export function percTimeLabel(locale?: string): (time: number) => string {
  const months = new Map<number, string>(), two = (n: number) => String(n).padStart(2, "0");
  return (time) => {
    const at = new Date(time * 1000), month = at.getUTCMonth(), name = months.get(month) ?? new Date(at.getUTCFullYear(), month, 1).toLocaleString(locale, { month: "short" });
    months.set(month, name);
    return `${two(at.getUTCDate())} ${name} '${two(at.getUTCFullYear() % 100)}   ${two(at.getUTCHours())}:${two(at.getUTCMinutes())}`;
  };
}

const LEAST = 2, MOST = 60;
/** The nearest distance between candles that is a whole number of the screen's own pixels, two at least. */
export const percCrispSpacing = (spacing: number, ratio: number): number => Math.min(Math.round(MOST * ratio), Math.max(LEAST, Math.round(spacing * ratio))) / ratio;
/** The nearest place to `position` (candles from the right edge) where no candle stands on the border between two pixels: there rounding would go either way. */
export const percCrispPosition = (position: number, spacing: number, ratio: number): number => (Math.round(position * spacing * ratio) + 0.07) / (spacing * ratio);

/** Where a moment stands among candles that begin at `times`: 3.5 is the middle of the fourth one. Candles stand side by side, so a stretch without any has no width; before the first and after the last they are thought to go on. */
export function percPlaceOf(times: readonly number[], step: number, time: number): number {
  const n = times.length; if (!n) return 0;
  if (time < times[0]!) return (time - times[0]!) / step;
  let a = 0, b = n - 1; while (a < b) { const m = (a + b + 1) >> 1; if (times[m]! <= time) a = m; else b = m - 1; }
  const part = (time - times[a]!) / step; return a + (a === n - 1 ? part : Math.min(1, part));
}
/** The other way round: the moment that stands at such a place. */
export function percTimeOf(times: readonly number[], step: number, place: number): number {
  const n = times.length, i = Math.min(n - 1, Math.max(0, Math.floor(place))); if (!n) return 0;
  return times[i]! + (place - i) * (i === n - 1 || place < 0 ? step : Math.min(step, times[i + 1]! - times[i]!));
}

/** At most this part of the chart stays free on the right when somebody zooms out: what he looks for lies to the left. */
const FREE = 0.25;
/**
 * Where the chart stands: the distance between candles, and how far the newest one is from the right side. The library does
 * what it is told in its next frame and until then answers with what was, so a second step within one frame would undo the
 * first. Here every step builds on the one before.
 */
export function percPlaced(chart: Pick<IChartApi, "timeScale">) {
  const time = chart.timeScale(); let told: { each: number; right: number } | null = null;
  const done = percFrame(() => { told = null; }), each = () => told?.each ?? time.options().barSpacing, right = () => told?.right ?? time.scrollPosition();
  const set = (next: number, at: number, more: object = {}) => { time.applyOptions({ barSpacing: next, ...more }); time.scrollToPosition(at, false); told = { each: next, right: at }; done.ask(); };
  return {
    each, right, set, stop: done.stop,
    /** The place from the right when the candles go to this distance and what is at `x` stays there. The free part on the right grows no further than `FREE`. */
    around: (next: number, x: number) => { const now = each(), was = right(), moved = was + Math.max(0, time.width() - x) * (1 / next - 1 / now); return next < now ? Math.min(moved, Math.max(was * now, time.width() * FREE) / next) : moved; },
  };
}
/** Two fingers on a chart: `move` hears how much further apart they are than a moment ago, and where their middle is. Until all fingers are off, the library hears nothing of it: it would drag the chart along with one of them. */
export function percPinch(box: HTMLElement, move: (ratio: number, x: number) => void): () => void {
  let on = false, apart = 0;
  const far = (e: TouchEvent) => { const a = e.touches[0], b = e.touches[1]; return a && b ? Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) : 0; };
  const start = (e: TouchEvent) => { if (e.touches.length === 2) on = true; apart = far(e); }, end = (e: TouchEvent) => { apart = 0; if (!e.touches.length) on = false; };
  const pinch = (e: TouchEvent) => { if (!on) return; e.stopPropagation(); if (e.cancelable) e.preventDefault(); const now = far(e), was = apart; apart = now; if (now && was) move(now / was, (e.touches[0]!.clientX + e.touches[1]!.clientX) / 2 - box.getBoundingClientRect().left); };
  box.addEventListener("touchstart", start, { passive: true, capture: true }); box.addEventListener("touchmove", pinch, { passive: false, capture: true }); box.addEventListener("touchend", end, { capture: true }); box.addEventListener("touchcancel", end, { capture: true });
  return () => { box.removeEventListener("touchstart", start, { capture: true }); box.removeEventListener("touchmove", pinch, { capture: true }); box.removeEventListener("touchend", end, { capture: true }); box.removeEventListener("touchcancel", end, { capture: true }); };
}
/**
 * Zooms by whole pixels around the pointer or between two fingers, and puts right what the time axis or another screen left
 * in between. `other` is asked first, with the distance that is wanted and where: true when candles of another size take
 * over. A range is the one view that may stand between two pixels (`span`), until somebody zooms.
 */
export function percCrispZoom(box: HTMLElement, chart: Pick<IChartApi, "timeScale">, other: (each: number, x: number) => boolean = () => false) {
  const time = chart.timeScale(), ratio = () => window.devicePixelRatio || 1, least = () => LEAST / ratio(), width = () => time.width() || Math.max(200, box.clientWidth - 60), at = percPlaced(chart), each = at.each;
  let wish = 0, mine = 0, exact = false, began = 0, middle = 0, pinched = false;
  const set = (next: number, right: number, range = false) => { exact = range; at.set(next, right, { lockVisibleTimeRangeOnResize: range }); };
  // The price scale takes its width from the candles it is about to draw, so the first frames of a range may leave it less room than was measured.
  let shown = { bars: 0, room: 0, frames: 0 }; const check = percFrame(() => { if (exact && shown.frames > 0) { shown.frames -= 1; fill(); } });
  const fill = () => { const next = width() / (shown.bars + shown.room); if (!exact || Math.abs(each() - next) > 1e-6) set(next, shown.room, true); check.ask(); };
  /** Another distance, with what stands at `x` staying there. */
  const to = (next: number, x: number, crisp = true) => {
    const now = each(); if (Math.abs(next - now) < 1e-6) return;
    const moved = at.around(next, x);
    set(next, crisp ? percCrispPosition(moved, next, ratio()) : moved);
  };
  const wheel = (e: WheelEvent) => {
    if (!e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    const now = each(), turn = (e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 120 : 1)) / 100, x = e.clientX - box.getBoundingClientRect().left;
    if (!wish || Math.abs(mine - now) > 1e-6) wish = now;
    wish = Math.min(MOST, wish * (1 - (Math.sign(turn) * Math.min(1, Math.abs(turn))) / 10));
    if (other(wish, x)) { wish = 0; return; }
    wish = Math.max(least(), wish);
    // From between two pixels the nearest whole one may lie the other way: then the next turn does it.
    const next = percCrispSpacing(wish, ratio()); if ((next - now) * (wish - now) > 0) to(next, x);
    mine = each();
  };
  // Two fingers: the candles follow them one to one.
  const down = () => { began = each(); shown.frames = 0; }, unpinch = percPinch(box, (ratio, x) => { const next = Math.min(MOST, each() * ratio); pinched = true; middle = x; if (!other(next, x)) to(Math.max(least(), next), x, false); });
  const settle = () => {
    // A press that zoomed nothing leaves a range as it is.
    if (exact && each() === began) return;
    const now = each(), x = pinched ? middle : now < least() ? time.width() : time.width() / 2; pinched = false;
    if (now < least() - 1e-6 && other(now, x)) return;
    to(percCrispSpacing(now, ratio()), x);
  };
  const resized = () => { if (!exact) settle(); };
  box.addEventListener("wheel", wheel, { passive: false }); box.addEventListener("pointerdown", down);
  box.addEventListener("touchstart", down, { passive: true });
  box.addEventListener("touchend", settle); box.addEventListener("pointerup", settle); window.addEventListener("resize", resized);
  return {
    least, each, right: at.right, width,
    /** Moves the chart by so many candles and leaves their distance. */
    shift: (by: number) => set(each(), at.right() + by, exact),
    /** How many candles fit side by side at the closest. */
    room: () => Math.floor(width() / Math.max(least(), time.options().minBarSpacing ?? 0)),
    /** Shows about `bars` candles with `room` free places on the right. */
    open: (bars: number, room: number) => { const next = percCrispSpacing(width() / (bars + room), ratio()); set(next, percCrispPosition(room, next, ratio())); return next; },
    /** Shows exactly the newest `bars` candles, from one side to the other, also when the window changes. */
    span: (bars: number, room: number) => { exact = false; shown = { bars, room, frames: 5 }; fill(); },
    /** Puts `place`, counted from the right end of the last candle, at `x`: the view of another size goes on where the one before was. */
    place: (place: number, x: number, wanted: number, free: number) => { const next = percCrispSpacing(wanted, ratio()), right = Math.min((width() - x) / next + place, Math.max(free, width() * FREE) / next); set(next, percCrispPosition(right, next, ratio())); },
    /** A view as it was. */
    back: (wanted: number, right: number) => set(wanted, right),
    stop: () => {
      at.stop(); check.stop(); box.removeEventListener("wheel", wheel); box.removeEventListener("pointerdown", down); box.removeEventListener("touchstart", down); unpinch();
      box.removeEventListener("touchend", settle); box.removeEventListener("pointerup", settle); window.removeEventListener("resize", resized);
    },
  };
}
