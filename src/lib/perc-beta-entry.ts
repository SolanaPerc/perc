/**
 * The price at which an open position of a beta market was entered. Pure: finished transactions in, one price out.
 *
 * The engine keeps no entry price: it settles every gain and loss into the account's money and forgets where it began. So
 * the account's own orders are read back from Solana. An order that opens always brings a new price in the same transaction,
 * and the market's programs write that price into the transaction's log. The pool's fill follows from it by the pool's
 * fixed rules, the same ones that `percBetaQuote` uses. Whatever does not add up gives no price at all, never a guess.
 */
import type { PercBetaPlace, PercBetaSpec } from "./perc-beta-markets";
import { percBetaAsks } from "./perc-beta-plan";

/** A finished transaction as Solana gives it in JSON. */
export type PercBetaTx = {
  meta: { err: unknown; logMessages?: string[] | null; loadedAddresses?: { writable: string[]; readonly: string[] } | null } | null;
  transaction: { message: { accountKeys: string[]; instructions: { programIdIndex: number; accounts: number[]; data: string }[] } };
};
/** One order of this account in our market. `fill` null: it only reduced, or its price could not be read back. */
export type PercBetaFill = { buys: boolean; qty: bigint; onlyReduces: boolean; fill: bigint | null };

/** The numbers that one program wrote into the log by itself, not through another one. */
function numbers(logs: readonly string[], program: string): bigint[][] {
  const inside: string[] = [], out: bigint[][] = [];
  for (const line of logs) {
    const begin = /^Program (\S+) invoke \[\d+\]$/.exec(line);
    if (begin) inside.push(begin[1]!);
    else if (/^Program \S+ (success|failed)/.test(line)) inside.pop();
    else if (inside.at(-1) === program && line.startsWith("Program log: 0x")) { try { out.push(line.slice(13).split(", ").map(BigInt)); } catch { /* another kind of line */ } }
  }
  return out;
}

/** What this account ordered in this transaction. `decode`: base58, which this file does not bring along. */
export function percBetaFills(a: PercBetaPlace, spec: PercBetaSpec, account: string, tx: PercBetaTx, decode: (text: string) => Uint8Array): PercBetaFill[] {
  if (!tx.meta || tx.meta.err) return [];
  const keys = [...tx.transaction.message.accountKeys, ...(tx.meta.loadedAddresses?.writable ?? []), ...(tx.meta.loadedAddresses?.readonly ?? [])], out: PercBetaFill[] = [];
  for (const c of tx.transaction.message.instructions) {
    if (keys[c.programIdIndex] !== a.core) continue;
    const call = { program: a.core, data: decode(c.data), accounts: c.accounts.map((i) => keys[i] ?? null) };
    if (call.data[0] !== 23 || call.accounts[1] !== account) continue;
    for (const x of percBetaAsks(call) ?? []) if (x.market === a.market && x.qty > 0n) out.push({ buys: x.buys, qty: x.qty, onlyReduces: x.onlyReduces, fill: null });
    const one = out.at(-1), limit = percBetaAsks(call)?.find((x) => x.market === a.market && x.qty > 0n)?.limit;
    if (!one || one.onlyReduces || limit === undefined) continue;
    // The price link writes twice: what it took from the feed and when that was looked at, and the market's price after its step.
    const said = numbers(tx.meta.logMessages ?? [], a.adapterProgram), took = said.find((x) => x[0] === 2n && x.length === 5), step = said.find((x) => x[0] === 1n && x.length === 5);
    if (!took || !step || took[2] !== step[2]) continue;
    const feed = took[1]!, mark = step[1]!, age = took[2]! > took[4]! ? took[2]! - took[4]! : 0n, spread = (mark * (100n * BigInt(spec.terms.pool.halfSpreadBps) + BigInt(spec.terms.pool.staleCentiBps) * age)) / 1_000_000n;
    const fill = one.buys ? (mark > feed ? mark : feed) + spread : (mark < feed ? mark : feed) - spread;
    // The program fills nothing past the order's limit. A price past it was worked out wrongly.
    if (mark > 0n && feed > 0n && fill > 0n && (one.buys ? fill <= limit : fill >= limit)) one.fill = fill;
  }
  return out;
}

/** Runs orders forward from no position. Reducing leaves the entry price as it is; turning over starts a new one. */
function run(orders: readonly PercBetaFill[]): { position: bigint; entry: bigint | null; opens: number } {
  let position = 0n, entry: bigint | null = null, opens = 0;
  for (const o of orders) {
    const step = o.buys ? o.qty : -o.qty, size = position < 0n ? -position : position;
    if (o.onlyReduces) { if (position * step < 0n) position = o.qty >= size ? 0n : position + step; }
    else if (position * step >= 0n) { entry = o.fill === null || (position !== 0n && entry === null) ? null : position === 0n ? o.fill : (entry! * size + o.fill * o.qty) / (size + o.qty); opens = position === 0n ? 1 : opens + 1; position += step; }
    else { position += step; if (o.qty > size) { entry = o.fill; opens = 1; } }
    if (position === 0n) { entry = null; opens = 0; }
  }
  return { position, entry, opens };
}

/**
 * The average entry price of the position that is there now, or null when the orders do not explain it. `orders`: oldest first.
 * `all`: these are all orders this account ever had here. The engine can make a position smaller without an order of its owner,
 * which leaves no order behind: then only a position from one single opening order still has a certain entry price.
 */
export function percBetaEntry(orders: readonly PercBetaFill[], now: { long: boolean; size: bigint }, all: boolean): bigint | null {
  if (now.size <= 0n) return null;
  const end = now.long ? now.size : -now.size;
  let left = end;
  for (let i = orders.length - 1, off = 1n; i >= 0; i--, off++) {
    left -= orders[i]!.buys ? orders[i]!.qty : -orders[i]!.qty;
    // The engine may round one order by one contract.
    if (left <= off && left >= -off && !orders[i]!.onlyReduces) { const got = run(orders.slice(i)); return got.position * end > 0n ? got.entry : null; }
  }
  if (!all) return null;
  const got = run(orders), size = got.position < 0n ? -got.position : got.position;
  return got.position * end > 0n && size >= now.size && got.opens === 1 ? got.entry : null;
}
