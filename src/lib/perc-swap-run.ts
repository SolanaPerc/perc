/**
 * One swap from the press of the button to Solana's answer. The order on the page is checked with both proofs of
 * `perc-swap-check.ts`, then the visitor's wallet signs it, then it is sent once. After that only Solana says what became of it:
 * nothing here calls a sent swap failed while it can still arrive. Loaded only when somebody swaps.
 */
import { AddressLookupTableAccount, Connection, PublicKey, VersionedTransaction } from "@solana/web3.js";
import { PercUnsettledError, percConfirm } from "./perp-confirm";
import { swapBase58, swapCalls, swapMovesRead, swapPlaces, swapSameAsk, swapWordsProblem, type SwapAccount, type SwapAsk, type SwapMoves, type SwapRead } from "./perc-swap-check";
import { SWAP_CLOCK, swapClockRead, swapMintRead, swapSentRead, type SwapOrder } from "./perc-swap";
import type { SwapApi } from "./perc-swap-api";
import { PERC_SOL_MINT } from "./perp-network";

/** Nothing was swapped, and the words say so. `price` means that a new price helps. `tone`: Solana refused it before it was sent ("failed"), or nobody can tell what became of it ("unsure"). */
export class SwapStop extends Error { override name = "SwapStop"; constructor(message: string, readonly price = false, readonly tone: "failed" | "unsure" | null = null) { super(message); } }
/** A swap that was sent, kept until Solana has answered, so that a reload does not lose it. */
export type SwapSent = { wallet: string; from: string; to: string; amount: string; out: string; /** Null when only the other side knows it. */ signature: string | null; /** The visitor's own signature. It stands in the swap's transaction and in no other. Missing in one kept by an older page. */ mine?: string | null; lastValid: number; /** The least that had to arrive. */ least: string; /** What the wallet held before, of the paid coin and of the bought one. */ held: string; had: string; at: number };
/** `signature` names a transaction that Solana confirmed and that carries the visitor's own signature. Null: only the wallet's balances speak for the swap, which another trade can do as well, so nobody is told that they received it. */
export type SwapDone = { signature: string | null; /** What arrived, by Solana's own record. Null when it did not say. */ got: bigint | null; /** What the service says arrived, where Solana did not. Never shown as exact. */ told?: bigint };
/** What Solana says about one transaction: how much it brought, "failed", "other" when it is not the one this visitor signed, or null when it does not say. */
export type SwapCame = bigint | "failed" | "other" | null;
export type SwapStage = "check" | "wallet" | "wait";
type Signer = { signTransaction: <T>(tx: T) => Promise<T> };
type Tools = { conn: Connection; /** The decimals with which the page counted both coins. */ places: { from: number; to: number }; send: SwapApi["send"]; came: (signature: string, wallet: string, mint: string, mine: string) => Promise<SwapCame>; signer: Signer; /** The wallet connected right now. */ wallet: () => string | null; stage: (s: SwapStage) => void; keep: (s: SwapSent | null) => void; wait?: (ms: number) => Promise<void> };

const un64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const to64 = (b: Uint8Array) => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Solana through the site's relay. A question without an answer ends after a while, so nothing on the page waits for ever. */
export const swapSolana = (url: string): Connection => new Connection(url, { commitment: "confirmed", disableRetryOnRateLimit: true, fetch: ((to: string, how?: RequestInit) => { const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15_000); return fetch(to, { ...how, signal: stop.signal }).then(async (r) => new Response(await r.text(), { status: r.status, headers: r.headers })).finally(() => clearTimeout(timer)); }) as typeof fetch });
/** How long a wallet may take. After that a signature is worth nothing: Solana would not take it any more. */
const WALLET_MS = 90_000;
/** Blocks for which Solana can still take a transaction, with a few to spare. Counted here: a number from outside could end the wait too early. */
const WINDOW = 155;
const LATE = "It did not reach Solana in time, so nothing was swapped. Your coins are still in your wallet.";

async function tablesOf(conn: Connection, tx: VersionedTransaction): Promise<AddressLookupTableAccount[]> {
  const keys = tx.message.addressTableLookups.map((l) => l.accountKey);
  if (!keys.length) return [];
  return (await conn.getMultipleAccountsInfo(keys, "confirmed")).map((a, i) => { if (!a) throw new SwapStop("Solana could not read the whole swap, so nothing was signed. Try again.", true); return new AddressLookupTableAccount({ key: keys[i]!, state: AddressLookupTableAccount.deserialize(new Uint8Array(a.data)) }); });
}
/** Both coins as Solana knows them now. The amounts were typed and shown with the coin list's decimals, one coin for one coin, and a wrong figure would make one coin a thousand. */
async function coinsHold(conn: Connection, o: SwapOrder, places: Tools["places"]): Promise<void> {
  const rows = await conn.getMultipleAccountsInfo([o.wish.from, o.wish.to, SWAP_CLOCK].map((k) => new PublicKey(k)), "confirmed"), clock = swapClockRead(rows[2] && new Uint8Array(rows[2].data)), [from, to] = rows.slice(0, 2).map((a) => a && swapMintRead(new Uint8Array(a.data), a.owner.toBase58(), clock));
  if (!from || !to) throw new SwapStop("One of the coins could not be read on Solana, so nothing was signed.");
  if (from.decimals !== places.from || to.decimals !== places.to) throw new SwapStop("This page counted a coin with the wrong decimals, so nothing was signed. Reload the page.");
  if (!from.even || !to.even) throw new SwapStop("Wallets show a different amount of one of these coins than Solana counts, so it cannot be swapped here. Nothing was signed.");
}
const askOf = (o: SwapOrder): SwapAsk => ({ wallet: o.wish.taker!, from: o.wish.from, to: o.wish.to, amount: o.wish.amount, least: o.least, network: o.network });
/** Both proofs on one transaction. Throws the reason it may not be signed. */
async function prove(conn: Connection, tx: VersionedTransaction, order: SwapOrder, extras: boolean, wait: (ms: number) => Promise<void>): Promise<{ read: SwapRead; moves: SwapMoves; held: bigint; had: bigint }> {
  if (tx.version !== 0) throw new SwapStop("The swap came in a form this page does not read, so nothing was signed.");
  const ask = askOf(order), places = swapPlaces(PublicKey, ask.wallet), read = swapCalls(tx.message, await tablesOf(conn, tx)), words = swapWordsProblem(read, ask, places, extras);
  if (words) throw new SwapStop(words);
  const accounts = [...new Set([...read.writable, ask.wallet])], keys = accounts.map((a) => new PublicKey(a));
  for (let turn = 0; ; turn++) {
    const [was, run] = await Promise.all([conn.getMultipleAccountsInfo(keys, "confirmed"), conn.simulateTransaction(tx, { sigVerify: false, commitment: "confirmed", accounts: { encoding: "base64", addresses: accounts } })]);
    const err = run.value.err;
    // A server that is a moment behind does not know the newest block yet.
    if (err === "BlockhashNotFound" && turn < 2) { await wait(700); continue; }
    if (err) { const why = stopWords(err, run.value.logs); throw new SwapStop(why, true, why.startsWith("The price") ? null : "failed"); }
    const before = was.map((a): SwapAccount => a && { lamports: BigInt(a.lamports), owner: a.owner.toBase58(), data: new Uint8Array(a.data) });
    const after = (run.value.accounts ?? []).map((a): SwapAccount => a && { lamports: BigInt(a.lamports), owner: String(a.owner), data: un64(a.data[0] ?? "") });
    const charged = (run.value as { fee?: unknown }).fee, moves = swapMovesRead(accounts, before, after, ask, { payer: read.payer, fee: typeof charged === "number" ? BigInt(charged) : order.network - order.rent });
    if (moves.problem) throw new SwapStop(moves.problem, true);
    const holds = (mint: string) => { const sol = mint === PERC_SOL_MINT, mine = sol ? [ask.wallet] : places(mint); return accounts.reduce((sum, a, i) => sum + (mine.includes(a) ? units(before[i] ?? null, sol) : 0n), 0n); };
    return { read, moves, held: holds(ask.from), had: holds(ask.to) };
  }
}
const units = (a: SwapAccount, sol: boolean): bigint => (!a ? 0n : sol ? a.lamports : a.data.length >= 72 ? new DataView(a.data.buffer, a.data.byteOffset).getBigUint64(64, true) : 0n);
/** Why the practice run refused, in words that help. */
export function stopWords(err: unknown, logs: string[] | null | undefined): string {
  const text = `${JSON.stringify(err)} ${(logs ?? []).join(" ")}`;
  if (/insufficient lamports|InsufficientFundsFor|"Custom":1[^\d]/i.test(text)) return "Your wallet does not hold enough for this swap and its network fee. Nothing was sent.";
  if (/slippage|"Custom":6001|0x1771/i.test(text)) return "The price moved just now, so nothing was sent. Try again with the new price.";
  if (/BlockhashNotFound|BlockheightExceeded/i.test(text)) return "The price is too old. Nothing was sent. Try again with the new one.";
  return "The swap did not pass its practice run on Solana, so nothing was sent. Try again with a new price.";
}

/** Runs the order shown on the page. Resolves when Solana has confirmed it; throws `SwapStop` when nothing was swapped, and `PercUnsettledError` when Solana could not be asked. */
export async function swapGo(t: Tools, order: SwapOrder): Promise<SwapDone> {
  const wait = t.wait ?? pause, me = order.wish.taker;
  if (!order.transaction || !me || t.wallet() !== me) throw new SwapStop("The wallet changed. Nothing was sent.", true);
  t.stage("check");
  let tx: VersionedTransaction; try { tx = VersionedTransaction.deserialize(un64(order.transaction)); } catch { throw new SwapStop("The swap could not be read, so nothing was signed. Try again.", true); }
  // The block height is read before the wallet is asked: the transaction was made before that, so its time is over at the latest a window later.
  const asked = tx.message.serialize(), [first, height] = await Promise.all([prove(t.conn, tx, order, false, wait), t.conn.getBlockHeight("confirmed"), coinsHold(t.conn, order, t.places)]);
  if (t.wallet() !== me) throw new SwapStop("The wallet changed. Nothing was sent.", true);
  t.stage("wallet");
  let signed: VersionedTransaction;
  const slow = Symbol("slow");
  try { const got = await Promise.race([t.signer.signTransaction(tx), wait(WALLET_MS).then(() => slow)]); if (got === slow) throw new SwapStop("Your wallet did not answer in time. Nothing was sent. Close its window, then try again.", true); signed = got as VersionedTransaction; } catch (e) { if (e instanceof SwapStop) throw e; throw new SwapStop(/practice run|PERC did not sign|nothing was signed/i.test(e instanceof Error ? e.message : "") ? (e as Error).message : "Not approved in your wallet. Nothing was sent."); }
  if (t.wallet() !== me) throw new SwapStop("The wallet changed. Nothing was sent.", true);
  const untouched = same(signed.message.serialize(), asked), alone = first.read.signers.length === 1;
  if (!untouched) {
    // Some wallets add checks of their own. The service would refuse that, so such a swap is proved again and goes to Solana directly.
    const changed = "Your wallet changed the swap, so it was not sent.";
    let back: SwapRead; try { back = swapCalls(signed.message, await tablesOf(t.conn, signed)); } catch { throw new SwapStop(changed, true); }
    if (!alone || !swapSameAsk(first.read, back)) throw new SwapStop(changed, true);
    await prove(t.conn, signed, order, true, wait);
  }
  const at = signed.message.staticAccountKeys.findIndex((k) => k.toBase58() === me), mine = signed.signatures[at];
  if (at < 0 || !mine || mine.every((b) => b === 0)) throw new SwapStop("Your wallet did not sign. Nothing was sent.");
  const wire = signed.serialize(), sent: SwapSent = { wallet: me, from: order.wish.from, to: order.wish.to, amount: order.wish.amount.toString(), out: order.out.toString(), signature: first.read.payer === me ? swapBase58(signed.signatures[0]!) : null, mine: swapBase58(mine), lastValid: height + WINDOW, least: order.least.toString(), held: first.held.toString(), had: first.had.toString(), at: Date.now() };
  // From here on it counts as sent: written down first, sent once, and never signed again.
  t.keep(sent); t.stage("wait");
  if (untouched) {
    const answer = await Promise.race([t.send(to64(wire), order.requestId), wait(45_000).then(() => null)]).then((raw) => (raw === null ? null : swapSentRead(raw)), () => null);
    if (answer?.ok) {
      // Only Solana calls it done, asked about the visitor's own signature where that names the transaction. A swap that Solana never saw,
      // or about which it could not be asked, is not done, whatever the service says, and stays kept.
      const signature = sent.signature ?? answer.signature; let done: SwapDone;
      try { done = await swapSettle({ ...t, keep: () => undefined }, { ...sent, signature }, 6); } catch (e) { if (e instanceof SwapStop) { if (e.message === LATE) throw new PercUnsettledError(signature ?? "", sent.lastValid); t.keep(null); } throw e; }
      // How much came is Solana's word too. The service's is handed on only where Solana did not say it, only within what was promised, and never as exact.
      t.keep(null); return { ...done, ...(done.signature && done.got === null && answer.got !== null && answer.got >= order.least && answer.got <= order.out * 2n ? { told: answer.got } : {}) };
    }
    // Only a swap that still lacks the other side's signature can be called off by the service. A fully signed one is out of the hands: it is followed.
    if (answer?.known && !alone) { t.keep(null); throw new SwapStop(answer.code === -2003 || answer.code === -2004 || answer.code === -1004 ? "The price ran out before the swap was taken. Nothing was swapped. Try again with the new one." : "The swap was not taken. Nothing was swapped. Try again with a new price.", true); }
    if (answer?.signature && !sent.signature) { sent.signature = answer.signature; t.keep(sent); }
    // Not done by the service, whatever it says, and everything needed is signed: the same transaction goes to Solana directly. The same one can only count once.
    if (alone) await t.conn.sendRawTransaction(wire, { skipPreflight: true }).catch(() => undefined);
  } else await t.conn.sendRawTransaction(wire, { skipPreflight: true }).catch(() => undefined);
  return swapSettle(t, sent);
}

/** How long the page waits for the amount after Solana has confirmed a swap. */
const CAME_MS = 12_000;
/** The amount as Solana wrote it down. Its servers can show a transaction a moment after they confirm it, so they are asked a few times. */
async function cameOf(t: Pick<Tools, "came" | "wait">, signature: string, sent: SwapSent): Promise<SwapCame> {
  const mine = sent.mine; if (!mine) return null;
  const wait = t.wait ?? pause, look = async () => { for (let turn = 0; turn < 6; turn++) { if (turn) await wait(1_000); const came = await t.came(signature, sent.wallet, sent.to, mine).catch(() => null); if (came !== null) return came; } return null; };
  return Promise.race([look(), wait(CAME_MS).then(() => null)]);
}
/** Asks Solana what became of a sent swap, for as long as it can still arrive, and how much it brought. */
export async function swapSettle(t: Pick<Tools, "conn" | "keep" | "wait" | "came">, sent: SwapSent, patience?: number): Promise<SwapDone> {
  if (sent.signature) {
    // A signature that is not the visitor's own was named by the service. It counts only once Solana shows the visitor's among those of that transaction; until then nothing is believed about it, neither that it went through nor that it failed.
    const own = sent.signature === sent.mine; let err: unknown, seen = true;
    try { ({ err } = await percConfirm(t.conn, sent.signature, sent.lastValid, { ...(t.wait ? { wait: t.wait } : {}), ...(patience ? { patience } : {}) })); }
    catch (e) { if (e instanceof PercUnsettledError) throw e; if (own) { t.keep(null); throw new SwapStop(LATE, true); } seen = false; }
    const came = seen && !(own && err) ? await cameOf(t, sent.signature, sent) : null;
    if (err && (own || came === "failed")) t.keep(null);
    if (err && (own || came === "failed")) throw new SwapStop(/6001|0x1771/.test(JSON.stringify(err)) ? "The price moved too far, so Solana stopped the swap. Your coins are still in your wallet; only the network fee is gone." : "Solana stopped the swap. Your coins are still in your wallet; only the network fee is gone.", true);
    // A transaction that brought nothing is not the swap, whoever named it: then the wallet itself tells, below.
    if (!err && (typeof came === "bigint" ? came > 0n : own && came === null)) { t.keep(null); return { signature: sent.signature, got: typeof came === "bigint" ? came : null }; }
  }
  // A market maker sends it, and its signature is not known here or not proven. The wallet tells: the paid coin is gone and the bought one came. One
  // without the other can be something else the visitor did meanwhile, so that is never called done or not done.
  const wait = t.wait ?? pause, places = swapPlaces(PublicKey, sent.wallet), of = (mint: string) => (mint === PERC_SOL_MINT ? [sent.wallet] : places(mint)), pays = of(sent.from), gets = of(sent.to), keys = [...pays, ...gets].map((k) => new PublicKey(k));
  // SOL that arrives can be less by what the network took.
  const least = BigInt(sent.least) - (sent.to === PERC_SOL_MINT ? 5_000_000n : 0n);
  for (let unread = 0, over = 0; ;) {
    try {
      const height = await t.conn.getBlockHeight("confirmed"), rows = await t.conn.getMultipleAccountsInfo(keys, "confirmed"), sum = (from: number, to: number, mint: string) => rows.slice(from, to).reduce((s, a) => s + units(a && { lamports: BigInt(a.lamports), owner: "", data: new Uint8Array(a.data) }, mint === PERC_SOL_MINT), 0n);
      const gone = BigInt(sent.held) - sum(0, pays.length, sent.from) >= BigInt(sent.amount), came = sum(pays.length, rows.length, sent.to) - BigInt(sent.had) >= (least > 0n ? least : 1n);
      unread = 0;
      if (gone && came) { t.keep(null); return { signature: null, got: null }; }
      if (height > sent.lastValid && ++over > 1) { t.keep(null); throw new SwapStop(gone || came ? "This page cannot tell whether the swap went through. Look at your wallet before you swap again." : LATE, true, gone || came ? "unsure" : null); }
    } catch (e) { if (e instanceof SwapStop) throw e; if (++unread >= 20) throw new PercUnsettledError("", sent.lastValid); }
    await wait(1500);
  }
}

/** Each wallet has its own place: two tabs with two wallets never take each other's swap away. */
export const swapSentKey = (wallet: string) => `perc-swap-sent-v1:${wallet}`;
/** The kept swap of this wallet, or null. Anything damaged or more than a day old reads as nothing. */
export function swapSentKept(text: string | null, wallet: string | null, now: number): SwapSent | null {
  try {
    const s = JSON.parse(text ?? "null") as SwapSent | null, digits = (v: unknown) => typeof v === "string" && /^\d{1,20}$/.test(v);
    return s && wallet && s.wallet === wallet && typeof s.from === "string" && typeof s.to === "string" && digits(s.amount) && digits(s.out) && digits(s.held) && digits(s.had) && digits(s.least) && (s.signature === null || (typeof s.signature === "string" && s.signature.length > 60)) && (s.mine === undefined || s.mine === null || (typeof s.mine === "string" && s.mine.length > 60)) && Number.isSafeInteger(s.lastValid) && typeof s.at === "number" && now - s.at < 86_400_000 ? s : null;
  } catch { return null; }
}
