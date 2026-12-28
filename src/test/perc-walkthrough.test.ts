import { describe, expect, it } from "vitest";
import { PERC_PROOF_KINDS, PERC_PROOF_REGISTRY, PERC_WALK_ORDER, percWalkthrough } from "@/lib/perc-registry";

/** The Proofs page walks a reader through one entry per kind of evidence. These hold that path to the registry. */
describe("the guided proof walkthrough", () => {
  const steps = percWalkthrough(PERC_PROOF_REGISTRY);

  it("walks every kind of evidence exactly once, in reading order", () => {
    expect(steps.map((s) => s.kind)).toEqual([...PERC_WALK_ORDER]);
    expect(new Set(steps.map((s) => s.kind)).size).toBe(PERC_PROOF_KINDS.length);
  });

  it("covers every kind the registry defines, with none added", () => {
    expect([...PERC_WALK_ORDER].sort()).toEqual(PERC_PROOF_KINDS.map((k) => k.id).sort());
  });

  it("picks the first registry entry of each kind, so the path cannot drift from the list", () => {
    for (const s of steps) {
      expect(s.entry).toBe(PERC_PROOF_REGISTRY.find((e) => e.kind === s.kind) ?? null);
    }
  });

  it("leaves the two classes PERC has nothing for empty rather than filling them in", () => {
    expect(steps.filter((s) => !s.entry).map((s) => s.kind)).toEqual(["compiled", "review"]);
  });

  it("never shows an entry under a different class than its own", () => {
    for (const s of steps) if (s.entry) expect(s.entry!.kind).toBe(s.kind);
  });
});
