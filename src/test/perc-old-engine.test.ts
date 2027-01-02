import { describe, expect, it } from "vitest";
import { PERC_OLD_ENGINE_DATE, PERC_OLD_ENGINE_ENDS, PERC_OLD_ENGINE_NOTICE, PERC_OLD_ENGINE_REFUSED, percOldEngineStarts } from "@/lib/perc-old-engine";

const p = { engine: "engine", vault: "vault" }, call = (program: string, ...data: number[]) => ({ program, data: Uint8Array.from(data) });

describe("the closing of the first markets", () => {
  it("names one day everywhere", () => {
    expect(new Date(PERC_OLD_ENGINE_ENDS).toISOString()).toBe(`${PERC_OLD_ENGINE_DATE}T00:00:00.000Z`);
    expect(PERC_OLD_ENGINE_NOTICE[0]).toBe("Close your position in these old markets before 8 January 2027.");
  });
  it("starts nothing new", () => {
    for (const c of [call("engine", 0), call("engine", 2), call("engine", 6), call("engine", 11, 0), call("vault", 2)]) expect(percOldEngineStarts([call("other", 2), c], p)).toBe(PERC_OLD_ENGINE_REFUSED);
  });
  it("never stands in the way of closing, settling or taking out", () => {
    for (const c of [call("engine", 7), call("engine", 10), call("engine", 11, 1), call("engine", 17), call("vault", 3), call("other", 6), call("engine")]) expect(percOldEngineStarts([c], p)).toBeNull();
  });
});
