import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PERC_NOT_PROVED, PERC_PROGRAM_RECORDS, PERC_PROOF_KINDS, PERC_PROOF_REGISTRY, PERC_RESEARCH_PROBLEMS, PERC_THEOREMS, percProofSearch } from "@/lib/perc-registry";
import { PERC_MAINNET_PROGRAMS } from "@/lib/perc-mainnet";

describe("proof registry", () => {
  it("gives every entry a known kind, a unique id, a limit and working-looking links", () => {
    const kinds = new Set<string>(PERC_PROOF_KINDS.map((k) => k.id)), ids = new Set<string>();
    for (const e of PERC_PROOF_REGISTRY) {
      expect(kinds.has(e.kind)).toBe(true);
      expect(ids.has(e.id)).toBe(false); ids.add(e.id);
      expect(e.limits.length).toBeGreaterThan(20);
      for (const l of e.links) expect(l.url).toMatch(/^https:\/\/(solscan\.io|github\.com\/SolanaPerc\/perc|solanapercolator\.com)\//);
    }
  });
  it("lists the three engine programs with the published fingerprints and with the rebuild stated as PERC's own", () => {
    const programs = PERC_PROOF_REGISTRY.filter((e) => e.kind === "bytecode");
    expect(programs.map((p) => p.program?.sha256).sort()).toEqual(Object.values(PERC_MAINNET_PROGRAMS).map((p) => p.elf).sort());
    for (const p of programs) { expect(p.program?.upgradeAuthority).toBeNull(); expect(p.limits).toMatch(/no outside party has repeated it/); }
    expect(PERC_PROGRAM_RECORDS.reduce((n, p) => n + p.bytes, 0)).toBe(113_664 + 25_152 + 35_472);
  });
  it("names only theorems that exist in the Lean source", () => {
    for (const t of PERC_THEOREMS) expect(readFileSync(`programs/perc-governance/PercGov/${t.file}`, "utf8")).toMatch(new RegExp(`^theorem ${t.name}\\b`, "m"));
    for (const e of PERC_PROOF_REGISTRY.filter((x) => x.kind === "model")) { expect(e.where).toBe("Lean model"); expect(e.limits).toMatch(/No program was built from these rules|account handling is unproven/); expect(readFileSync(e.theorem!.file, "utf8")).toMatch(new RegExp(`^theorem ${e.theorem!.name}\\b`, "m")); }
  });
  it("keeps private-chain runs apart from mainnet receipts", () => {
    for (const e of PERC_PROOF_REGISTRY.filter((x) => x.kind === "tested")) {
      if (e.where === "Solana mainnet") expect(e.links[0]?.url).toMatch(/^https:\/\/solscan\.io\/tx\/[1-9A-HJ-NP-Za-km-z]{64,88}$/);
      else { expect(e.where).toBe("Private chain"); expect(e.status).toMatch(/not yet run with real money/); }
    }
  });
  it("states what is not proved and funds no bounty by implication", () => {
    expect(PERC_NOT_PROVED.map((n) => n.title).join(" ")).toMatch(/outside PERC has repeated the engine rebuild/);
    expect(PERC_PROOF_REGISTRY.filter((e) => e.kind === "assumption")).toHaveLength(PERC_NOT_PROVED.length);
    expect(JSON.stringify(PERC_RESEARCH_PROBLEMS)).not.toMatch(/reward|prize|\$/i);
  });
  it("separates the kinds of evidence a reader needs to tell apart", () => {
    const ids = PERC_PROOF_KINDS.map((k) => k.id);
    for (const need of ["model", "source", "compiled", "build", "bytecode", "tested", "review"]) expect(ids).toContain(need);
    // PERC has no compiled-execution proof and no independent review: those classes stay empty rather than being
    // filled with something weaker and counted toward them.
    expect(PERC_PROOF_REGISTRY.filter((e) => e.kind === "compiled")).toHaveLength(0);
    expect(PERC_PROOF_REGISTRY.filter((e) => e.kind === "review")).toHaveLength(0);
    expect(PERC_PROOF_REGISTRY.filter((e) => e.kind === "build").length).toBeGreaterThan(0);
    expect(PERC_PROOF_REGISTRY.filter((e) => e.kind === "source").length).toBeGreaterThan(0);
  });

  it("searches by words, address, theorem name and kind", () => {
    expect(percProofSearch(PERC_PROOF_REGISTRY, "settled_once").map((e) => e.id)).toEqual(["lean-settled_once"]);
    expect(percProofSearch(PERC_PROOF_REGISTRY, PERC_MAINNET_PROGRAMS.core.address).map((e) => e.id)).toEqual(["program-core"]);
    expect(percProofSearch(PERC_PROOF_REGISTRY, "", "bytecode")).toHaveLength(3);
    expect(percProofSearch(PERC_PROOF_REGISTRY, "liquidated runner", "model")).toHaveLength(0);
    expect(percProofSearch(PERC_PROOF_REGISTRY, "no-such-word-xyz")).toHaveLength(0);
  });
});
