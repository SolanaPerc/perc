import { percReadFeed } from "@/lib/perp-trade";

/**
 * Reading the chain provider's subscription messages for PERC's live stream. Pure: a message becomes either the
 * subscription it confirms, a price account's new reading, a confirmed transaction on a market, or nothing.
 * A price is passed on only when the account's bytes read as a price account; nothing is guessed.
 */
export const PERC_STREAM_MAX = 8;
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** The addresses a visitor may ask the stream for: well-formed, without repeats, at most `PERC_STREAM_MAX`. */
export function percStreamKeys(param: string | null | undefined): string[] {
  return [...new Set((param ?? "").split(",").map((k) => k.trim()).filter((k) => ADDRESS.test(k)))].slice(0, PERC_STREAM_MAX);
}

export type PercStreamEvent =
  | { kind: "subscribed"; request: number; subscription: number }
  | { kind: "price"; subscription: number; price: string; publishedAt: number }
  | { kind: "trade"; subscription: number; signature: string };

export function percStreamRead(text: string, decode: (base64: string) => Uint8Array): PercStreamEvent | null {
  let m: { id?: unknown; result?: unknown; method?: unknown; params?: { subscription?: unknown; result?: { value?: { data?: unknown; signature?: unknown; err?: unknown } } } };
  try { m = JSON.parse(text) as typeof m; } catch { return null; }
  if (typeof m !== "object" || m === null) return null;
  if (typeof m.id === "number" && typeof m.result === "number") return { kind: "subscribed", request: m.id, subscription: m.result };
  const subscription = m.params?.subscription, value = m.params?.result?.value;
  if (typeof subscription !== "number" || !value) return null;
  if (m.method === "accountNotification") {
    const data = value.data;
    if (!Array.isArray(data) || typeof data[0] !== "string" || data[1] !== "base64") return null;
    let bytes: Uint8Array;
    try { bytes = decode(data[0]); } catch { return null; }
    const read = percReadFeed(bytes);
    return read ? { kind: "price", subscription, price: read.price.toString(), publishedAt: read.publishedAt } : null;
  }
  if (m.method === "logsNotification") {
    if (value.err || typeof value.signature !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(value.signature)) return null;
    return { kind: "trade", subscription, signature: value.signature };
  }
  return null;
}
