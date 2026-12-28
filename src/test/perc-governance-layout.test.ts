// @vitest-environment node
// Binds the Lean governance program's view of a Percolator market to the layout the engine actually writes.
// The vendored client is the ground truth: it is copied unchanged from the revision PERC deployed, and
// `scripts/perc-stale-price/monitor.ts` decodes real mainnet market accounts with it. If the Lean struct and this
// client ever disagree, the governance program would be reading the wrong bytes, so this test fails.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { MARKET_SIZE, MktOff, MAGIC } from "../../programs/pumpfolio-perps/client/lean/constants";
import { PERC_ENGINE_SOURCE } from "@/lib/perc-deployment";
import { PERC_MAINNET_PROGRAMS } from "@/lib/perc-mainnet";
import { createHash } from "node:crypto";

const lean = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8");
const reader = lean("../../programs/perc-governance/onchain/PercChain/PercolatorReader.lean");
const price = lean("../../programs/perc-governance/PercGov/PercolatorPrice.lean");

const body = /svm_struct PercolatorMarket where\n([\s\S]*?)\n\n/.exec(reader)?.[1] ?? "";
const fields = [...body.matchAll(/^\s+(\w+)\s*:\s*(\w+)\s+@\s+(\d+)\s*$/gm)].map((m) => ({ name: m[1]!, type: m[2]!, off: Number(m[3]!) }));
const width = (type: string) => type === "u32" ? 4 : type === "u64" ? 8 : type === "u8" ? 1 : type === "pubkey" ? 32 : 0;
const offsetOf = (name: string) => fields.find((f) => f.name === name)?.off;

describe("the Lean governance program reads the market layout the engine writes", () => {
  it("finds the fields of the market struct in the Lean source", () => {
    expect(fields.length).toBeGreaterThan(8);
  });

  it("gives the struct the size the engine's client uses", () => {
    expect(Math.max(...fields.map((f) => f.off + width(f.type)))).toBe(MARKET_SIZE);
  });

  it("puts every field it reads at the offset the engine's client reads", () => {
    for (const [name, off] of [
      ["magic", MktOff.magic], ["status", MktOff.status], ["marketId", MktOff.marketId],
      ["dex", MktOff.dex], ["oracleAuth", MktOff.oracleAuth], ["markPrice", MktOff.markPrice],
      ["lastOracleSlot", MktOff.lastOracleSlot], ["maxStaleness", MktOff.maxStaleness],
      ["imBps", MktOff.imBps], ["mmBps", MktOff.mmBps], ["liqFeeBps", MktOff.liqFeeBps],
      ["tradeFeeBps", MktOff.tradeFeeBps], ["maxMoveBps", MktOff.maxMoveBps],
      ["oiLong", MktOff.oiLong], ["oiShort", MktOff.oiShort],
      ["buffer", MktOff.buffer], ["bufferAuth", MktOff.bufferAuth],
      ["cumFronted", MktOff.cumFronted], ["cumRepaid", MktOff.cumRepaid],
      ["cumBadDebtPaid", MktOff.cumBadDebtPaid],
    ] as const) expect(offsetOf(name), name).toBe(off);
  });

  it("checks the same market magic the engine's client checks", () => {
    expect(reader).toContain(`CORE_MARKET_MAGIC : UInt32 := 0x${MAGIC.MARKET.toString(16).toUpperCase().padStart(8, "0")}`);
  });

  it("admits a market of the size the engine's client uses", () => {
    expect(price).toContain(`h.size = ${MARKET_SIZE}`);
  });

  it("pins the view to the revision PERC actually deployed", () => {
    expect(reader).toContain(PERC_ENGINE_SOURCE.revision);
  });
});

// The proposal record is the one thing the engine's Incentives module reads from a governance program, so its
// offsets come from the engine's own source at the deployed revision, kept in a fixture rather than fetched.
const gov = JSON.parse(readFileSync(new URL("./fixtures/perc-gov-proposal.json", import.meta.url), "utf8")) as {
  revision: string;
  size: number;
  magic: string;
  fields: Record<string, number>;
  passedVocabulary: Record<string, string>;
};
const layout = lean("../../programs/perc-governance/onchain/PercChain/Layout.lean");
const propBody = /svm_struct Proposal where\n([\s\S]*?)\n\n/.exec(layout)?.[1] ?? "";
const propFields = [...propBody.matchAll(/^\s+(\w+)\s*:\s*(\w+)\s+@\s+(\d+)\s*$/gm)]
  .map((m) => ({ name: m[1]!, type: m[2]!, off: Number(m[3]!) }));
const propOffsetOf = (name: string) => propFields.find((f) => f.name === name)?.off;

describe("the Lean governance program's proposal record matches the engine's", () => {
  it("carries every field the engine's Incentives module reads, at the engine's offset", () => {
    for (const [name, off] of Object.entries(gov.fields)) expect(propOffsetOf(name), name).toBe(off);
  });

  it("is the size the engine's Incentives module requires", () => {
    expect(Math.max(...propFields.map((f) => f.off + width(f.type)))).toBe(gov.size);
  });

  it("opens with the engine's own magic", () => {
    expect(layout).toContain(`PROP_MAGIC     : UInt32 := ${gov.magic}`);
  });

  it("pins the record to the revision whose bytes are deployed", () => {
    expect(gov.revision).toBe(PERC_ENGINE_SOURCE.revision);
  });

  it("writes a passed value the engine's own vocabulary does not contain", () => {
    const machine = lean("../../programs/perc-governance/PercGov/Machine.lean");
    expect(machine).toContain("then 1 else 3");
    expect(Object.keys(gov.passedVocabulary)).not.toContain("3");
  });
});

describe("the governance program's compiled files and the engine programs its tests load", () => {
  const programs = JSON.parse(lean("../../programs/perc-governance/onchain/programs.json")) as { entry: string; file: string; size: number; sha256: string }[];
  const sums = lean("../../programs/perc-governance/runner/fixtures/engine/SHA256SUMS");
  const sha256 = (relative: string) => createHash("sha256").update(readFileSync(new URL(relative, import.meta.url))).digest("hex");

  it("keeps the older program's fingerprint tied to the older entry point", () => {
    const old = programs.find((p) => p.entry === "PercChain.dispatch");
    expect(old?.sha256).toBe("3ca15c2a2155d8e30ce5e699079460bdc5edb376e9006f0afc22228110ab57d3");
    expect(old?.size).toBe(13312);
  });

  it("records the program that reads engine markets under its own fingerprint", () => {
    const core = programs.find((p) => p.entry === "PercChain.Core.dispatch");
    expect(core?.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(core?.sha256).not.toBe(programs[0]?.sha256);
    expect(core?.size).toBeGreaterThan(13312);
  });

  it("tests against the engine's Core that PERC runs on mainnet, byte for byte", () => {
    expect(sha256("../../programs/perc-governance/runner/fixtures/engine/percolator.so")).toBe(PERC_MAINNET_PROGRAMS.core.elf);
    expect(sums).toContain(`${PERC_MAINNET_PROGRAMS.core.elf}  percolator.so`);
  });

  it("keeps the engine's Incentives fixture at its recorded fingerprint", () => {
    expect(sums).toContain(`${sha256("../../programs/perc-governance/runner/fixtures/engine/incentives_module.so")}  incentives_module.so`);
  });

  it("gives the pair record the size the tests allocate", () => {
    const pair = /svm_struct Pair where\n([\s\S]*?)\n\n/.exec(reader)?.[1] ?? "";
    const last = [...pair.matchAll(/^\s+(\w+)\s*:\s*(\w+)\s+@\s+(\d+)\s*$/gm)].map((m) => Number(m[3]!) + width(m[2]!));
    expect(Math.max(...last)).toBe(256);
  });
});
