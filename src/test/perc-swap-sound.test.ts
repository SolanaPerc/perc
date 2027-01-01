/** The two sounds at the end of a swap, and the switch that turns them off. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { swapSound, swapSoundOn, swapSoundSet, swapTune } from "@/lib/perc-swap-sound";

/** A pretend browser: its memory, and a loudspeaker that notes what was opened and played. */
function browser(state = "running") {
  const kept = new Map<string, string>(), opened: string[] = [], heard: number[] = [];
  vi.stubGlobal("window", { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) }, addEventListener: () => undefined, removeEventListener: () => undefined });
  vi.stubGlobal("AudioContext", class {
    state = "suspended"; sampleRate = 48_000; destination = {};
    constructor() { opened.push("open"); }
    async resume() { this.state = state; }
    async close() { opened.push("closed"); }
    createBuffer(_: number, length: number) { return { length, copyToChannel: () => undefined }; }
    createBufferSource() { const player = { buffer: null as { length: number } | null, connect: () => undefined, start: () => void heard.push(player.buffer!.length) }; return player; }
  });
  return { kept, opened, heard };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("the sounds at the end of a swap", () => {
  it("are heard, never clipped, start and end at nothing, and differ", () => {
    for (const [name, seconds, peak] of [["done", 0.78, 0.34], ["failed", 0.52, 0.42]] as const) for (const rate of [44_100, 48_000]) {
      const t = swapTune(name, rate), top = t.reduce((m, v) => Math.max(m, Math.abs(v)), 0), power = Math.sqrt(t.reduce((s, v) => s + v * v, 0) / t.length);
      expect(t.length / rate).toBeCloseTo(seconds, 3); expect(top).toBeCloseTo(peak, 5); expect(power).toBeGreaterThan(0.03); expect(Math.abs(t[0]!)).toBeLessThan(0.001); expect(Math.abs(t.at(-1)!)).toBeLessThan(0.001);
    }
  });
  it("one swap plays one sound, whatever is told afterwards", async () => {
    vi.useFakeTimers(); const b = browser(); swapSoundSet(true); const s = swapSound(); expect(b.opened).toEqual(["open"]);
    s.end("done"); s.end("failed"); await vi.runAllTimersAsync(); expect(b.heard).toEqual([swapTune("done", 48_000).length]); expect(b.opened).toEqual(["open", "closed"]);
  });
  it("without a name nothing is played", async () => { vi.useFakeTimers(); const b = browser(); swapSoundSet(true); swapSound().end(); await vi.runAllTimersAsync(); expect(b.heard).toEqual([]); });
  it("switched off it stays silent, and the device remembers it", async () => {
    vi.useFakeTimers(); const b = browser(); swapSoundSet(false); expect(swapSoundOn()).toBe(false); expect([...b.kept.values()]).toEqual(["off"]);
    swapSound().end("done"); await vi.runAllTimersAsync(); expect(b.opened).toEqual([]); expect(b.heard).toEqual([]); swapSoundSet(true); expect(b.kept.size).toBe(0);
  });
  it("a browser that refuses stays silent and breaks nothing", async () => {
    vi.useFakeTimers(); const b = browser("suspended"); swapSoundSet(true); swapSound().end("done"); await vi.runAllTimersAsync(); expect(b.heard).toEqual([]);
    vi.stubGlobal("AudioContext", class { constructor() { throw new Error("no sound here"); } }); expect(() => swapSound().end("done")).not.toThrow();
  });
});
