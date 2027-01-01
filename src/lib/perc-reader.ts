/**
 * What stands around the transaction reader on `/reader`. Pure. The reading itself is done by the reader's own Lean code, compiled to
 * WebAssembly (`perc-reader-load.ts`); nothing here reads a transaction, and nothing here may ever stand in for it. This file tells a
 * signature from bytes, picks the first signature out of fetched bytes, and cuts finished lines into words and addresses for the eye.
 */
export type PercReaderResult = { ok: true; title: string; understood: boolean; lines: string[] } | { ok: false; kind: "refused" | "not-text" | "empty"; message: string };
export type PercReader = { read(text: string, opts?: { messageOnly?: boolean }): PercReaderResult };

/** The reader's own first line about the whole transaction, word for word (`TxReader/Text.lean`). */
export const READER_CLEAR = "Every instruction was understood";
export const READER_WARNING = "WARNING: this transaction does something that is NOT UNDERSTOOD here";
/** How its refusal begins when a message was built so that its own bytes are also a harmless transaction. */
export const READER_TWO_WAYS = "these bytes can be read in two ways";

const DIGITS = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** Base 58 as bytes, or null. Only for short texts: a signature has at most 88 digits. */
export function percReaderBase58(text: string): Uint8Array | null {
  if (!text || text.length > 88) return null;
  let n = 0n;
  for (const c of text) { const d = DIGITS.indexOf(c); if (d < 0) return null; n = n * 58n + BigInt(d); }
  const out: number[] = [];
  for (; n > 0n; n >>= 8n) out.unshift(Number(n & 255n));
  for (const c of text) { if (c !== "1") break; out.unshift(0); }
  return Uint8Array.from(out);
}
/** True for the text of 64 bytes in base 58, the form of every transaction signature. The smallest message has 69 bytes, so this is never one. */
export const percIsSignature = (text: string): boolean => text.length >= 64 && percReaderBase58(text)?.length === 64;

export type PercReaderAsk = { kind: "empty" } | { kind: "signature"; signature: string } | { kind: "link" } | { kind: "address" } | { kind: "bytes" };
/** What somebody pasted: a signature, a link with one in it, an address by mistake, or bytes for the reader. */
export function percReaderAsk(text: string): PercReaderAsk {
  const t = text.trim();
  if (!t) return { kind: "empty" };
  if (percIsSignature(t)) return { kind: "signature", signature: t };
  if (/^https?:\/\/\S+$/i.test(t)) {
    let u: URL; try { u = new URL(t); } catch { return { kind: "link" }; }
    const found = new Set([...u.pathname.split("/"), u.searchParams.get("tx") ?? ""].filter(percIsSignature)), one = [...found][0];
    return found.size === 1 && one ? { kind: "signature", signature: one } : { kind: "link" };
  }
  if (t.length >= 32 && t.length <= 44 && percReaderBase58(t)?.length === 32) return { kind: "address" };
  return { kind: "bytes" };
}

/** True for a long text of base 58 digits only, another common form of a transaction. In base64 one of the other digits would be there. */
export const percReaderBase58ish = (text: string): boolean => { const t = text.replace(/\s+/g, ""); return t.length > 88 && /^[1-9A-HJ-NP-Za-km-z]+$/.test(t) && !/^[0-9a-f]+$/i.test(t); };

/**
 * The first signature inside the bytes of a transaction, the bytes it signs and the address it belongs to, only to check fetched bytes
 * against the signature that was asked for. Up to version 0 the signatures stand in front, after their number; in version 1 they stand at
 * the end, and the second byte says how many there are. The first address stands at a fixed place, because more than 127 never fit.
 */
export function percReaderSigned(b: Uint8Array): { signature: Uint8Array; message: Uint8Array; key: Uint8Array } | null {
  const v1 = b[0] === 0x81, count = (v1 ? b[1] : b[0]) ?? 0, at = v1 ? b.length - 64 * count : 1;
  if (count < 1 || count > 127 || at < 1 || at + 64 > b.length) return null;
  const message = v1 ? b.slice(0, at) : b.slice(1 + 64 * count), key = v1 ? 42 : message[0] === 0x80 ? 5 : 4;
  return key + 32 > message.length ? null : { signature: b.slice(at, at + 64), message, key: message.slice(key, key + 32) };
}

/** The one question the relay passes on for this page: a signature and nothing else from the visitor. Null for anything else. */
export function percReaderCall(params: unknown): [string, { encoding: "base64"; commitment: "confirmed"; maxSupportedTransactionVersion: 1 }] | null {
  if (!Array.isArray(params) || params.length !== 1 || typeof params[0] !== "string" || !percIsSignature(params[0])) return null;
  return [params[0], { encoding: "base64", commitment: "confirmed", maxSupportedTransactionVersion: 1 }];
}
/** What the relay keeps of the answer: the bytes and whether it failed. Balances, logs and the rest are not needed here. */
export function percReaderKept(result: unknown): { transaction: unknown; meta: { err: unknown } | null } | null {
  if (result === null || result === undefined) return null;
  const r = result as { transaction?: unknown; meta?: { err?: unknown } | null };
  return { transaction: r.transaction, meta: r.meta ? { err: r.meta.err ?? null } : null };
}
export type PercReaderFound = { base64: string; failed: boolean | null };
/** The relay's answer in the browser: the bytes, and whether the network says that the transaction failed (null when it does not say). Null: not known. */
export function percReaderFound(result: unknown): PercReaderFound | null {
  if (result === null || result === undefined) return null;
  const r = result as { transaction?: unknown; meta?: { err?: unknown } | null }, bytes = Array.isArray(r.transaction) ? r.transaction[0] : null;
  if (typeof bytes !== "string" || !bytes || bytes.length > 8_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(bytes)) throw new Error("no transaction in the answer");
  return { base64: bytes, failed: r.meta && "err" in r.meta ? r.meta.err !== null : null };
}

/** The reader's answer, only in the exact form that was agreed. Anything else is no answer. */
export function percReaderChecked(x: unknown): PercReaderResult {
  const r = x as Record<string, unknown> | null;
  if (r && r["ok"] === true && typeof r["title"] === "string" && typeof r["understood"] === "boolean" && Array.isArray(r["lines"]) && r["lines"].length > 0 && r["lines"].every((l) => typeof l === "string"))
    return { ok: true, title: r["title"], understood: r["understood"], lines: r["lines"] as string[] };
  if (r && r["ok"] === false && (r["kind"] === "refused" || r["kind"] === "not-text" || r["kind"] === "empty") && typeof r["message"] === "string") return { ok: false, kind: r["kind"], message: r["message"] };
  throw new Error("not an answer of the reader");
}

export type PercReaderRow = { text: string; kind: "head" | "step" | "detail"; unknown: boolean };
/**
 * The answer as the page draws it. It counts as clear only when the reader says so twice, in its flag and in its first line, and no
 * line says otherwise. The first line stands in the verdict when it is one of the two sentences above, else with the other lines.
 */
export function percReaderRows(r: { understood: boolean; lines: readonly string[] }): { clear: boolean; verdict: string | null; rows: PercReaderRow[] } {
  const first = r.lines[0], verdict = first === READER_CLEAR || first === READER_WARNING ? first : null;
  const rows = r.lines.slice(verdict === null ? 0 : 1).map((text): PercReaderRow => ({ text, kind: /^\d+\. /.test(text) ? "step" : /^ {5}/.test(text) ? "detail" : "head", unknown: /^\d+\. NOT UNDERSTOOD/.test(text) }));
  return { clear: r.understood && verdict === READER_CLEAR && !rows.some((x) => x.unknown), verdict, rows };
}
/** One line in pieces, addresses and raw data marked as quiet. The pieces put together are always the line itself. */
export function percReaderParts(line: string): { text: string; quiet: boolean }[] {
  const data = /^( {5}data )([0-9a-f]+)$/.exec(line);
  if (data) return [{ text: data[1]!, quiet: false }, { text: data[2]!, quiet: true }];
  return line.split(/(?<![A-Za-z0-9])([1-9A-HJ-NP-Za-km-z]{32,44})(?![A-Za-z0-9])/).map((text, i) => ({ text, quiet: i % 2 === 1 })).filter((p) => p.text !== "");
}
/** The start of a line that should catch the eye: what is sent and how much, a right that is given away, the fee. Empty for the others. */
export const percReaderLead = (line: string): string => /^(?:Send [0-9][0-9.]*(?: SOL| of token| units)|Allow(?= )|Give up [a-z ]+ of|Give [a-z ]+ of|Close [a-z ]+(?= )|Priority fee: (?:NOT KNOWN|(?:at most )?[0-9][0-9.]* SOL))/.exec(line)?.[0] ?? "";
/** The whole answer as the reader's command line tool prints it. */
export const percReaderText = (r: { title: string; lines: readonly string[] }): string => [r.title, ...r.lines].join("\n");
