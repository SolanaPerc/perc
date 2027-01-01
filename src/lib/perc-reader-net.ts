import { percReaderBase58, percReaderFound, percReaderSigned, type PercReaderFound } from "./perc-reader";

/**
 * The secret key of a wallet, as wallets export it, has the same length and the same letters as a signature. It ends with the address
 * that belongs to it, and a signature does not, so it can be told apart here, in the browser, before anything is sent.
 */
export async function percIsSecretKey(text: string): Promise<boolean> {
  const b = percReaderBase58(text);
  if (b?.length !== 64) return false;
  const { ed25519 } = await import("@noble/curves/ed25519.js"), address = ed25519.getPublicKey(b.slice(0, 32));
  return address.every((x, i) => x === b[32 + i]);
}

export type PercReaderFetched = ({ ok: true } & PercReaderFound) | { ok: false; why: "missing" | "network" | "other" | "busy" };
/** The bytes of a transaction on Solana, through the site's own relay. "other": bytes came, but the signature that was asked for is not theirs, or not valid for them: neither the relay nor the chain service can show another transaction under it. */
export async function percReaderFetch(signature: string): Promise<PercReaderFetched> {
  let found: PercReaderFound | null, bytes: Uint8Array;
  try {
    const answer = await fetch("/api/perc-rpc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: [signature] }), signal: AbortSignal.timeout(20_000) });
    if (answer.status === 429) return { ok: false, why: "busy" };
    const body = (await answer.json()) as { result?: unknown; error?: unknown };
    if (!answer.ok || body.error || body.result === undefined) return { ok: false, why: "network" };
    found = percReaderFound(body.result);
    if (!found) return { ok: false, why: "missing" };
    bytes = Uint8Array.from(atob(found.base64), (c) => c.charCodeAt(0));
  } catch { return { ok: false, why: "network" }; }
  const signed = percReaderSigned(bytes), asked = percReaderBase58(signature);
  if (!signed || asked?.length !== 64 || !signed.signature.every((x, i) => x === asked[i])) return { ok: false, why: "other" };
  const { ed25519 } = await import("@noble/curves/ed25519.js");
  let valid = false;
  try { valid = ed25519.verify(signed.signature, signed.message, signed.key, { zip215: false }); } catch { /* not a point: not valid */ }
  return valid ? { ok: true, ...found } : { ok: false, why: "other" };
}
