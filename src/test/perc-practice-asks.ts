/**
 * What real Solana does with the accounts that a practice run (`simulateTransaction`) is asked for, for every pretended chain of the tests. It refuses
 * the whole question when it names more accounts than the transaction does, its lookup tables counted in, and says how many it would take. Looked up on
 * the main network on 2 January 2027: closing an empty trading account names 4, and the page had asked for 9. A pretended chain that answers anyway hides that.
 */
import type { Transaction, VersionedTransaction } from "@solana/web3.js";

type Asked = VersionedTransaction | Transaction;
/** How many accounts this transaction names. */
export function percNamed(tx: Asked): number {
  const m = "message" in tx ? tx.message : tx.compileMessage();
  return m.staticAccountKeys.length + m.addressTableLookups.reduce((n, l) => n + l.writableIndexes.length + l.readonlyIndexes.length, 0);
}
/** Throws as the Solana library does; else gives the addresses back. */
export function percPracticeAsks(tx: Asked, addresses: readonly string[] | undefined): readonly string[] {
  const most = percNamed(tx);
  if ((addresses?.length ?? 0) > most) throw new Error(`failed to simulate transaction: Too many accounts provided; max ${most}`);
  return addresses ?? [];
}
