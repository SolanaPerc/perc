/** Recorded swaps for tests: a pretend Solana that answers exactly what the real one answered, and nothing else. */
import { readFileSync } from "node:fs";
import { swapPlaces } from "@/lib/perc-swap-check";
import { MessageV0, PublicKey, VersionedTransaction, type Connection } from "@solana/web3.js";
import { SWAP_SEEDS, swapOrderRead, type SwapOrder } from "@/lib/perc-swap";

type Row = [number, string, string, number] | null;
export type SwapCase = { name: string; wallet: string; order: Record<string, unknown> & { transaction: string; inputMint: string; outputMint: string; inAmount: string }; look: { writable: string[]; readonly: string[] }; fee: number; accounts: string[]; before: Row[]; after: Row[] };
export const SWAP_CASES = JSON.parse(readFileSync("src/test/fixtures/perc-swap-orders.json", "utf8")) as SwapCase[];
export const swapCase = (name: string) => SWAP_CASES.find((c) => c.name === name)!;
export const orderOf = (c: SwapCase, at = Date.now()): SwapOrder => swapOrderRead(c.order, { from: c.order.inputMint, to: c.order.outputMint, amount: BigInt(c.order.inAmount), slip: "auto", taker: c.wallet }, at)!;
type Told = { mint: string; owner: string; data: string };
/** Coins' own accounts and Solana's clock, as Solana gave them on 31 Dec 2026. ANTHROPIC's multiplier is 10 since November, NVDA's a little above 1. */
export const SWAP_MINTS = JSON.parse(readFileSync("src/test/fixtures/perc-swap-mints.json", "utf8")) as Record<"ANTHROPIC" | "NVDA" | "clock", Told>;
export const mintBytes = (name: keyof typeof SWAP_MINTS): Uint8Array => Uint8Array.from(Buffer.from(SWAP_MINTS[name].data, "base64"));
export const T22 = SWAP_MINTS.NVDA.owner;
/** A coin of the second token program with only this one extension. */
export function mintWith(kind: number, body: Uint8Array, decimals = 6): Uint8Array { const d = new Uint8Array(166 + 4 + body.length), v = new DataView(d.buffer); d[44] = decimals; d[45] = 1; d[165] = 1; v.setUint16(166, kind, true); v.setUint16(168, body.length, true); d.set(body, 170); return d; }
/** What a coin's maker may still pause, and whether it is paused: the authority's 32 bytes, then one for the state. */
export const pausable = (authority: boolean, paused: boolean): Uint8Array => mintWith(26, Uint8Array.from([...new Uint8Array(32).fill(authority ? 7 : 0), paused ? 1 : 0]));
export function scaled(old: number, from: number, next: number): Uint8Array { const b = new Uint8Array(56), v = new DataView(b.buffer); v.setFloat64(32, old, true); v.setBigInt64(40, BigInt(from), true); v.setFloat64(48, next, true); return mintWith(25, b); }
/** Solana's answer to a question for several accounts, for a pretend `fetch`. */
export const mintsAnswer = (keys: string[], say: (mint: string) => { data: Uint8Array; owner: string } | null): Response => new Response(JSON.stringify({ result: { value: keys.map((k) => { const a = k === SWAP_MINTS.clock.mint ? { data: mintBytes("clock"), owner: SWAP_MINTS.clock.owner } : say(k); return a && { data: [Buffer.from(a.data).toString("base64"), "base64"], owner: a.owner }; }) } }));
/** The lookup tables of a recorded swap, written the way Solana keeps them. */
export function tablesFor(c: SwapCase): Map<string, Uint8Array> {
  const m = VersionedTransaction.deserialize(new Uint8Array(Buffer.from(c.order.transaction, "base64"))).message as MessageV0, out = new Map<string, Uint8Array>(); let w = 0, r = 0;
  for (const l of m.addressTableLookups) {
    const all = [...l.writableIndexes, ...l.readonlyIndexes], data = new Uint8Array(56 + 32 * (Math.max(...all) + 1)), v = new DataView(data.buffer); v.setUint32(0, 1, true); v.setBigUint64(4, 2n ** 64n - 1n, true);
    for (const i of l.writableIndexes) data.set(new PublicKey(c.look.writable[w++]!).toBytes(), 56 + 32 * i); for (const i of l.readonlyIndexes) data.set(new PublicKey(c.look.readonly[r++]!).toBytes(), 56 + 32 * i);
    out.set(l.accountKey.toBase58(), data);
  }
  return out;
}
export type Pretend = { conn: Connection; asked: string[]; sent: Uint8Array[]; /** Changes what comes back. */ set: { err?: unknown; logs?: string[]; after?: (rows: Row[]) => Row[]; status?: ({ err: unknown } | null)[]; height?: number[]; balances?: "gone" | "there"; /** Lamports that came or went besides. */ extra?: number; /** Another account for a coin than a plain one. */ mint?: Record<string, { data: Uint8Array; owner: string }>; down?: boolean }; decimals: (mint: string) => number; /** What the wallet holds of a coin. */ units: (mint: string, when: "before" | "after") => bigint };
export function pretendSolana(c: SwapCase): Pretend {
  const tables = tablesFor(c), asked: string[] = [], sent: Uint8Array[] = [], set: Pretend["set"] = {};
  const at = <T,>(list: T[] | undefined, other: T): T => (list?.length ? (list.length > 1 ? list.shift()! : list[0]!) : other), hear = (what: string) => { asked.push(what); if (set.down) throw new Error("fetch failed"); };
  const decimals = (mint: string) => SWAP_SEEDS.find((x) => x.mint === mint)?.decimals ?? 6;
  /** A coin's own account, as short as Solana allows. */
  const coin = (mint: string) => { const other = set.mint?.[mint]; if (other) return { data: Buffer.from(other.data), lamports: 1, owner: new PublicKey(other.owner), executable: false }; const d = Buffer.alloc(82); d[44] = decimals(mint); d[45] = 1; return { data: d, lamports: 1, owner: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"), executable: false }; };
  const units = (mint: string, when: "before" | "after"): bigint => { if (mint === "So11111111111111111111111111111111111111112") return BigInt(c[when][c.accounts.indexOf(c.wallet)]![0]); const own = swapPlaces(PublicKey, c.wallet)(mint); return c.accounts.reduce((n, k, i) => { const r = c[when][i]; return n + (own.includes(k) && r?.[2] ? Buffer.from(r[2], "base64").readBigUInt64LE(64) : 0n); }, 0n); };
  const conn = {
    getMultipleAccountsInfo: async (keys: PublicKey[]) => { hear("accounts"); return keys.map((k) => { const key = k.toBase58(), t = tables.get(key); if (t) return { data: Buffer.from(t), lamports: 1, owner: new PublicKey("AddressLookupTab1e1111111111111111111111111"), executable: false }; if (key === c.order.inputMint || key === c.order.outputMint) return coin(key); const i = c.accounts.indexOf(key), row = i < 0 ? null : (set.balances === "gone" ? c.after : c.before)[i]!; return row && { lamports: row[0] + (key === c.wallet ? set.extra ?? 0 : 0), owner: new PublicKey(row[1]), data: Buffer.from(row[2] || Buffer.alloc(row[3]).toString("base64"), "base64"), executable: false }; }); },
    simulateTransaction: async (_: unknown, o: { accounts: { addresses: string[] } }) => { hear("simulate"); const rows = set.after ? set.after(c.after) : c.after; return { value: { err: set.err ?? null, logs: set.logs ?? [], fee: c.fee, accounts: o.accounts.addresses.map((a) => { const r = rows[c.accounts.indexOf(a)] ?? null; return r && { lamports: r[0], owner: r[1], data: [r[2] || Buffer.alloc(r[3]).toString("base64"), "base64"], executable: false }; }) } }; },
    getBlockHeight: async () => { hear("height"); return at(set.height, 1); },
    getSignatureStatuses: async () => { hear("status"); const s = at(set.status, { err: null }); return { value: [s && { slot: 5, confirmations: null, confirmationStatus: "confirmed", ...s }] }; },
    sendRawTransaction: async (wire: Uint8Array) => { hear("send"); sent.push(wire); return "x"; },
  };
  return { conn: conn as unknown as Connection, asked, sent, set, decimals, units };
}
