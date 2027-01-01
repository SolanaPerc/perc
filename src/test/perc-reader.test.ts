import { readFileSync } from "node:fs";
import { ed25519 } from "@noble/curves/ed25519.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import kept from "./fixtures/perc-reader.json";
import { percIsSignature, percReaderAsk, percReaderBase58, percReaderCall, percReaderChecked, percReaderBase58ish, percReaderFound, percReaderKept, percReaderLead, percReaderParts, percReaderRows, percReaderSigned, percReaderText, READER_CLEAR, READER_WARNING } from "@/lib/perc-reader";
import { percIsSecretKey, percReaderFetch } from "@/lib/perc-reader-net";
import { PERC_READER_EXAMPLES } from "@/lib/perc-reader-examples";
import { swapBase58 as base58Encode } from "@/lib/perc-swap-check";

const all = kept.transactions, one = all[0]!, bytes = (t: string) => Uint8Array.from(Buffer.from(t, "base64")), read = (f: string) => readFileSync(f, "utf8");
afterEach(() => vi.unstubAllGlobals());

describe("what somebody pasted", () => {
  it("tells a signature, alone or in a link, from bytes", () => {
    const signature = one.signature, found = { kind: "signature", signature };
    for (const t of [signature, ` ${signature}\n`, `https://explorer.example/tx/${signature}`, `https://explorer.example/tx/${signature}?cluster=mainnet#top`, `https://solanapercolator.com/reader?tx=${signature}`]) expect(percReaderAsk(t), t).toEqual(found);
    for (const t of all) { expect(percReaderAsk(t.base64).kind).toBe("bytes"); expect(percReaderAsk(Buffer.from(t.base64, "base64").toString("hex")).kind).toBe("bytes"); }
    expect(percReaderAsk("  \n").kind).toBe("empty"); expect(percReaderAsk("So11111111111111111111111111111111111111112").kind).toBe("address");
    for (const t of ["https://explorer.example/address/So11111111111111111111111111111111111111112", "https://%", `https://explorer.example/tx/${signature.slice(0, -9)}`]) expect(percReaderAsk(t).kind, t).toBe("link");
    // One letter wrong, too short, too long: not a signature, so nothing is asked for it.
    for (const t of [signature.replace(/^./, "0"), signature.slice(5), `${signature}1`, `${signature} ${signature}`]) expect(percReaderAsk(t).kind, t).toBe("bytes");
  });
  it("knows the private key of a wallet, which looks like a signature, before anything is sent", async () => {
    const seed = new Uint8Array(32).fill(7), key = base58Encode(Uint8Array.from([...seed, ...ed25519.getPublicKey(seed)]));
    expect(percIsSignature(key)).toBe(true); expect(await percIsSecretKey(key)).toBe(true);
    for (const t of all) expect(await percIsSecretKey(t.signature)).toBe(false);
  });
});

describe("a transaction fetched by its signature", () => {
  it("has the asked signature first, valid for its bytes, in all three versions", () => {
    for (const t of all) { const s = percReaderSigned(bytes(t.base64))!; expect(base58Encode(s.signature), t.title).toBe(t.signature); expect(ed25519.verify(s.signature, s.message, s.key), t.title).toBe(true); expect(t.lines.find((l) => l.startsWith("Fee paid by"))).toContain(base58Encode(s.key)); }
    expect(new Set(all.map((t) => t.title.split(", ")[1]))).toEqual(new Set(["legacy", "version 0", "version 1"]));
    for (const b of [[], [0], [1, 2, 3], [0x81], [0x81, 1, 0], [0x81, 0, ...Array(80).fill(1)], [200, ...Array(200).fill(1)]]) expect(percReaderSigned(Uint8Array.from(b))).toBeNull();
  });
  it("is asked with one signature and nothing else, always in the same way", () => {
    expect(percReaderCall([one.signature])).toEqual([one.signature, { encoding: "base64", commitment: "confirmed", maxSupportedTransactionVersion: 1 }]);
    for (const p of [undefined, {}, [], [1], [""], [one.signature, { encoding: "jsonParsed" }], [one.signature.slice(2)], [`${one.signature} `], [[one.signature]], ["1".repeat(5000)]]) expect(percReaderCall(p), JSON.stringify(p)?.slice(0, 60)).toBeNull();
  });
  it("comes back as its bytes and whether it failed, without the rest", () => {
    const whole = { slot: 5, blockTime: 1, transaction: [one.base64, "base64"], meta: { err: { InstructionError: [0, "Custom"] }, logMessages: ["x"], preBalances: [1] } };
    expect(percReaderKept(whole)).toEqual({ transaction: [one.base64, "base64"], meta: { err: { InstructionError: [0, "Custom"] } } }); expect(percReaderKept(null)).toBeNull();
    expect(percReaderFound(percReaderKept(whole))).toEqual({ base64: one.base64, failed: true }); expect(percReaderFound(percReaderKept({ ...whole, meta: { err: null } }))!.failed).toBe(false); expect(percReaderFound(percReaderKept({ ...whole, meta: null }))!.failed).toBeNull();
    for (const t of [["<b>", "base64"], [], "AQ==", ["A".repeat(9000), "base64"]]) expect(() => percReaderFound({ transaction: t })).toThrow();
  });
  it("is refused when it carries another signature, and a silent or broken relay is no answer", async () => {
    const answer = (body: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
    answer({ result: { transaction: [one.base64, "base64"], meta: { err: null } } }); expect(await percReaderFetch(one.signature)).toEqual({ ok: true, base64: one.base64, failed: false });
    expect(await percReaderFetch(all[1]!.signature)).toEqual({ ok: false, why: "other" });
    // The right signature in front of other bytes: every version, one bit of the message changed.
    for (const t of all) { const b = bytes(t.base64), v1 = b[0] === 0x81; b[v1 ? 60 : b.length - 1]! ^= 1; answer({ result: { transaction: [Buffer.from(b).toString("base64"), "base64"], meta: { err: null } } }); expect(await percReaderFetch(t.signature), t.title).toEqual({ ok: false, why: "other" }); }
    answer({ error: { code: -32005 } }, 429); expect(await percReaderFetch(one.signature)).toEqual({ ok: false, why: "busy" });
    answer({ result: null }); expect(await percReaderFetch(one.signature)).toEqual({ ok: false, why: "missing" });
    for (const [body, status] of [[{ error: { code: -32000 } }, 200], [{}, 200], [{ result: null }, 500], ["x", 200], [{ result: { transaction: ["%", "base64"] } }, 200]] as const) { answer(body, status); expect(await percReaderFetch(one.signature)).toEqual({ ok: false, why: "network" }); }
    vi.stubGlobal("fetch", async () => { throw new Error("down"); }); expect(await percReaderFetch(one.signature)).toEqual({ ok: false, why: "network" });
  });
});

describe("the answer on the page", () => {
  it("keeps every line whole and in order, however it is cut for the eye", () => {
    for (const t of all) {
      const { verdict, rows } = percReaderRows({ understood: t.lines[0] === READER_CLEAR, lines: t.lines });
      expect([verdict, ...rows.map((r) => r.text)]).toEqual(t.lines);
      for (const line of t.lines) expect(percReaderParts(line).map((p) => p.text).join("")).toBe(line);
      expect(percReaderText(t)).toBe([t.title, ...t.lines].join("\n"));
    }
    for (const line of ["", "<img src=x onerror=1>", "     data ", "     data zz", `${"a".repeat(70)} ${one.signature}`]) expect(percReaderParts(line).map((p) => p.text).join("")).toBe(line);
    expect(percReaderParts("Fee paid by: G5GFpTfMFPU31nmXzu5C7198RqXiVC49ToUA1h5pGyph")).toEqual([{ text: "Fee paid by: ", quiet: false }, { text: "G5GFpTfMFPU31nmXzu5C7198RqXiVC49ToUA1h5pGyph", quiet: true }]);
  });
  it("lets what is sent, given away and paid stand out, and nothing else", () => {
    for (const [line, lead] of [["Send 0.05 SOL (50000000 lamports) from a", "Send 0.05 SOL"], ["Send 1.5 of token A (1500000 units", "Send 1.5 of token"], ["Send 7 units of a token that", "Send 7 units"], ["Allow G5GF to take up to 5 units", "Allow"], ["Give the right to mint of A to B", "Give the right to mint of"], ["Give up the right to freeze of A for ever", "Give up the right to freeze of"], ["Close token account or mint A and send", "Close token account or mint"],
      ["Priority fee: at most 1400 SOL (1400000000000 lamports), the", "Priority fee: at most 1400 SOL"], ["Priority fee: 0.000002 SOL (2000 lamports)", "Priority fee: 0.000002 SOL"], ["Priority fee: NOT KNOWN, because", "Priority fee: NOT KNOWN"], ["Priority fee: not set, so 0", ""], ["Set the limit of compute units to 5", ""], ["NOT UNDERSTOOD (x): Send 5 SOL", ""]] as const) expect(percReaderLead(line), line).toBe(lead);
    for (const t of all) for (const l of t.lines) expect(l.startsWith(percReaderLead(l))).toBe(true);
  });
  it("knows base58 from the forms that are read", () => {
    expect(percReaderBase58ish("3Bxs".repeat(100))).toBe(true); expect(percReaderBase58ish("ab12".repeat(100))).toBe(false); expect(percReaderBase58ish("3Bxs")).toBe(false);
    for (const t of all) for (const f of ["base64", "hex"] as const) expect(percReaderBase58ish(Buffer.from(t.base64, "base64").toString(f))).toBe(false);
  });
  it("is clear only when the flag, the first line and every other line agree", () => {
    const rows = (understood: boolean, ...lines: string[]) => percReaderRows({ understood, lines });
    expect(rows(true, READER_CLEAR, "1. Send 1 SOL").clear).toBe(true);
    for (const r of [rows(false, READER_CLEAR), rows(true, READER_WARNING), rows(true, READER_CLEAR, "1. NOT UNDERSTOOD (unknown program): x"), rows(true, "Something new")]) expect(r.clear).toBe(false);
    expect(rows(true, "Something new", "b")).toMatchObject({ verdict: null, rows: [{ text: "Something new" }, { text: "b" }] });
  });
  it("takes only an answer in the agreed form", () => {
    const good = { ok: true, title: "t", understood: true, lines: ["a"] }; expect(percReaderChecked(good)).toEqual(good); expect(percReaderChecked({ ok: false, kind: "not-text", message: "m" })).toEqual({ ok: false, kind: "not-text", message: "m" });
    for (const x of [null, undefined, "x", {}, { ...good, lines: [] }, { ...good, lines: [1] }, { ...good, understood: "yes" }, { ...good, title: 1 }, { ok: false, kind: "other", message: "m" }, { ok: false, kind: "refused" }]) expect(() => percReaderChecked(x)).toThrow();
  });
});

it("the examples are one transaction of each version, as the reader's own tests have them", () => {
  expect(PERC_READER_EXAMPLES.map((e) => e.version).sort()).toEqual(["legacy", "version 0", "version 1"]);
  for (const e of PERC_READER_EXAMPLES) { const t = all.find((x) => x.signature === e.signature)!; expect(t.base64).toBe(e.base64); expect(t.title).toContain(`, ${e.version}, `); expect(percReaderBase58(e.signature)).toEqual(percReaderSigned(bytes(e.base64))!.signature); }
});

it("the page loads the build that docs/perc-reader.md names, and no other code reads a transaction in its place", () => {
  const doc = read("docs/perc-reader.md"), sum = /^([0-9a-f]{64}) {2}reader\.mjs$/m.exec(doc)?.[1], commit = /tx-reader-lean\/tree\/([0-9a-f]{40})/.exec(doc)?.[1];
  expect(sum).toBeDefined(); expect(read("src/lib/perc-reader-load.ts")).toContain(`/reader/reader.mjs?v=${sum!.slice(0, 12)}"`);
  expect(commit).toBeDefined(); expect(kept.source).toContain(commit!.slice(0, 7));
  for (const f of ["perc-reader.ts", "perc-reader-load.ts", "perc-reader-net.ts"]) expect(read(`src/lib/${f}`), f).not.toMatch(/web3\.js|VersionedTransaction|@solana\/|console\.|dangerouslySetInnerHTML|localStorage|sessionStorage|sendBeacon/);
});
