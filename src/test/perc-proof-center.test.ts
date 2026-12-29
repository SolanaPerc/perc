import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { PERC_GUARANTEES, PERC_NEEDS_AUDIT, PERC_PROOF_FINDINGS, PERC_PROOF_LABELS, PERC_PROOF_PINS, PERC_VERIFY_ALL, percGuaranteeSearch, percGuaranteesBy } from "@/lib/perc-proof-center";
import { PERC_METRICS, percMetricEvidence, percMetricHex, percMetricId, percHoldersValue, type PercMetricSnapshot } from "@/lib/perc-metric";
// @ts-expect-error a plain Node script without types
import * as tool from "../../scripts/perc-metric/recompute.mjs";

const sha = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
const audited = (path: string, ns: string) => [...readFileSync(path, "utf8").matchAll(/^#print axioms (\S+)$/gm)].map((m) => (m[1]!.includes(".") ? m[1]! : `${ns}${m[1]!}`));

describe("the proof center's list", () => {
  it("names only theorems that exist in the file it names", () => {
    const theorems = PERC_GUARANTEES.filter((g) => g.theorem);
    expect(theorems.length).toBeGreaterThan(50);
    for (const g of theorems) {
      const text = readFileSync(g.theorem!.file, "utf8");
      expect(new RegExp(`^(private )?theorem ${g.theorem!.name}\\b`, "m").test(text), `${g.theorem!.name} in ${g.theorem!.file}`).toBe(true);
    }
  });

  it("lists every audited theorem of the price-program package, and audits every one it lists", () => {
    const fileNs = (f: string) => (f.endsWith("Feed.lean") ? "Coin." : f.endsWith("Formulas.lean") ? "Formulas." : "");
    const listed = PERC_GUARANTEES.filter((g) => g.theorem?.file.startsWith("programs/perc-oracle/")).map((g) => `${fileNs(g.theorem!.file)}${g.theorem!.name}`).sort();
    expect(listed).toEqual(audited("programs/perc-oracle/scripts/AxiomAudit.lean", "").sort());
    const vault = PERC_GUARANTEES.filter((g) => g.theorem?.file.startsWith("programs/perc-vault/")).map((g) => g.theorem!.name);
    for (const name of vault) expect(audited("programs/perc-vault/scripts/AxiomAudit.lean", "")).toContain(name);
  });

  it("contains no placeholder proof and no declared axiom", () => {
    for (const dir of ["programs/perc-oracle/PercOracle", "programs/perc-vault/PercVault"]) {
      let found = "";
      // grep exits 1 when nothing matches, which is the passing case.
      try { found = execFileSync("grep", ["-rnE", "\\b(sorry|admit|native_decide)\\b|^\\s*(axiom|unsafe|opaque)\\b", dir, "--include=*.lean"], { encoding: "utf8" }); } catch (e) { if ((e as { status: number }).status !== 1) throw e; }
      const out = found.trim().split("\n").filter(Boolean);
      expect(out, dir).toEqual([]);
    }
  }, 20_000);

  it("pins sources, binaries and vectors by hashes that match the files", () => {
    for (const pin of [PERC_PROOF_PINS.metricSource, PERC_PROOF_PINS.coinSource, PERC_PROOF_PINS.clientSource, PERC_PROOF_PINS.metricBinary, PERC_PROOF_PINS.coinBinary, PERC_PROOF_PINS.vectors]) expect(sha(pin.file), pin.file).toBe(pin.sha256);
    const kinds = readFileSync(PERC_PROOF_PINS.vectors.file, "utf8").split("\n").filter(Boolean).map((l) => l.split(" ")[0]!);
    for (const [kind, n] of Object.entries(PERC_PROOF_PINS.vectors.lines)) expect(kinds.filter((k) => k === kind).length, kind).toBe(n);
  });

  it("gives every guarantee all seven parts and one of five labels", () => {
    const labels = PERC_PROOF_LABELS.map((l) => l.id);
    expect(labels).toEqual(["theorem", "model", "tested", "binary", "assumption"]);
    expect(new Set(PERC_GUARANTEES.map((g) => g.id)).size).toBe(PERC_GUARANTEES.length);
    for (const g of PERC_GUARANTEES) {
      expect(labels).toContain(g.label);
      for (const part of [g.statement, g.source, g.assumes, g.command, g.program, g.unproven]) expect(part.length, g.id).toBeGreaterThan(0);
      if (g.label === "theorem" || g.label === "model") expect(g.theorem, g.id).not.toBeNull(); else expect(g.theorem, g.id).toBeNull();
    }
    for (const l of labels) expect(percGuaranteesBy(l).length, l).toBeGreaterThan(0);
    expect(existsSync(PERC_VERIFY_ALL.replace("sh ", ""))).toBe(true);
  });

  it("never calls a model theorem a proof about the deployed program, and gives no score", () => {
    const raw = JSON.stringify([PERC_GUARANTEES, PERC_PROOF_LABELS, PERC_PROOF_FINDINGS, PERC_NEEDS_AUDIT]).toLowerCase();
    expect(raw).toContain("not decentralised and not trustless");
    // The one denial is allowed; the word may not appear as a claim.
    const all = raw.replaceAll("not decentralised and not trustless", "");
    for (const banned of ["formally verified program", "the deployed program is verified", "security score", "trustless", "% verified", "fully verified", "audited"]) expect(all).not.toContain(banned);
    for (const g of percGuaranteesBy("theorem")) expect(g.unproven.length).toBeGreaterThan(20);
    // The single publisher is stated wherever the number feeds are.
    expect(percGuaranteesBy("assumption").some((g) => /one key/i.test(g.statement))).toBe(true);
  });

  it("finds a guarantee by its words, its theorem or its function", () => {
    expect(percGuaranteeSearch(PERC_GUARANTEES, "refresh_keeps_move_slot", "all")).toHaveLength(1);
    expect(percGuaranteeSearch(PERC_GUARANTEES, "percVolumeValue", "theorem").length).toBeGreaterThan(3);
    expect(percGuaranteeSearch(PERC_GUARANTEES, "", "assumption").every((g) => g.label === "assumption")).toBe(true);
  });
});

describe("the recomputation tool", () => {
  const examples = ["holders", "volume", "profit", "holders-on-solana", "volume-on-solana", "profit-on-solana"].map((n) => `docs/perc-metric-examples/${n}.json`);

  it("holds the same three feeds as the site", () => {
    for (const m of PERC_METRICS) {
      const t = tool.FEEDS[m.key];
      expect([t.definition, t.unit, t.maxMoveBps, t.minSlots, t.spec, t.feed]).toEqual([m.definition, m.unit, m.maxMoveBps, m.minSlots, m.spec, m.feed]);
      expect(tool.feedId(t)).toBe(percMetricHex(percMetricId(m)));
    }
  });

  it("recomputes every published example to its stated value and to the site's hash", () => {
    for (const path of examples) {
      const text = readFileSync(path, "utf8"), s = JSON.parse(text) as PercMetricSnapshot;
      expect(tool.canonical(s), path).toBe(text);
      expect(tool.evidence(s), path).toBe(percMetricHex(percMetricEvidence(s)));
      expect(tool.recompute(s).value.toString(), path).toBe(s.value);
      expect(s.id).toBe(percMetricHex(percMetricId(PERC_METRICS.find((m) => m.key === s.metric)!)));
    }
  });

  it("exits 0 on an example and 1 when one input or the value is changed", () => {
    const run = (text: string) => { try { execFileSync("node", ["scripts/perc-metric/recompute.mjs", "-"], { input: text, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }); return 0; } catch (e) { return (e as { status: number }).status; } };
    const text = readFileSync("docs/perc-metric-examples/volume-on-solana.json", "utf8");
    expect(run(text)).toBe(0);
    const s = JSON.parse(text) as PercMetricSnapshot;
    expect(run(JSON.stringify({ ...s, value: String(BigInt(s.value) + 1n) }))).toBe(1);
    const fills = s.inputs["fills"] as string[];
    expect(fills.length).toBeGreaterThan(0);
    expect(run(JSON.stringify({ ...s, inputs: { ...s.inputs, fills: [...fills, "extra:0:buy:5000000000:1000000"] } }))).toBe(1);
    expect(run("not json")).toBe(1);
  }, 30_000);

  it("says a holders reading is not recomputed from itself", () => {
    const s = JSON.parse(readFileSync("docs/perc-metric-examples/holders.json", "utf8")) as PercMetricSnapshot;
    expect(tool.recompute(s).partial).toMatch(/not recomputed/);
    expect(percHoldersValue([1n, 0n, 5n])).toBe(2n);
  });
});

describe("the coverage document", () => {
  it("is what the list writes, and counts the earlier theorems as the files do", async () => {
    const { percProofMatrix, PERC_EARLIER_PROOFS } = await import("@/lib/perc-proof-matrix");
    expect(readFileSync("docs/perc-proof-coverage.md", "utf8")).toBe(percProofMatrix());
    const count = (dir: string) => Number(execFileSync("sh", ["-c", `cat ${dir}/*.lean | grep -c '^theorem'`], { encoding: "utf8" }).trim());
    for (const [dir, area] of [["programs/perc-governance/PercGov", "Governance rules"], ["programs/perc-farm/PercFarm", "Farms accounting"], ["programs/perc-vault/PercVault", "Shared vault and Fair Launch"]] as const)
      expect(PERC_EARLIER_PROOFS.find((e) => e.area === area)!.where).toContain(`(${count(dir)} theorems`);
    expect(percProofMatrix()).toContain("not formally verified");
  });
});
