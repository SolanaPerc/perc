/**
 * From a wish to a signed and settled transaction on the beta market. Loaded only by dynamic import.
 *
 * 1. Read the market and ask the server's gate again. 2. Check every rule. 3. Build. 4. Practice run on Solana, with
 * the accounts as they would be afterwards. 5. Compare those with what was asked. 6. Read the message back into words
 * (`percBetaDecode`); those words are the review screen. Only then can `percBetaSend` ask the wallet, after a second
 * practice run of the very same action, and it sends only what comes back unchanged. A sent transaction whose end is not known is kept and never sent again.
 *
 * Solana is asked at both of our providers, always, and `perc-two.ts` says what their answers allow. So there are two ways through this file: what
 * opens or deposits needs both at every step and the same from both (`wayIn`); a way out is made with one of them, and with the other when that fails.
 */
import { Buffer } from "buffer";
import nacl from "tweetnacl";
import { Keypair, PublicKey, VersionedMessage, VersionedTransaction, type Connection, type Message, type Transaction } from "@solana/web3.js";
import { PERC_BETA_SLIP, PERC_BETA_WORDS, percBetaBtc, percBetaNoSol, percBetaUsd } from "./perc-beta";
import { percBetaEngine, percBetaPaused, type PercBetaDoorAnswer, type PercBetaPlace } from "./perc-beta-markets";
import { PERC_BETA_DOOR_FEE, PERC_BETA_DOOR_FEE_MOST, PERC_BETA_FEE, PERC_BETA_FEE_BUSY, PERC_BETA_RENT_MOST, PERC_BETA_UNITS, percBetaDecode, percBetaLamports, percBetaMessage, percBetaSameAsk, percBetaSay, type PercBetaAction } from "./perc-beta-plan";
import { percBetaFee, percBetaOpened } from "./perc-beta-preview";
import { percBetaDepositProblem, percBetaEquity, percBetaForeign, percBetaKeys, percBetaLeverageProblem, percBetaMarkets, percBetaMostOrder, percBetaNear, percBetaOpenProblem, percBetaPosition, percBetaQuote, percBetaRead, percBetaRiskProblem, percBetaSigned, percBetaRoom, percBetaTakeoverPrice, percBetaUnits, percBetaUnlike, percBetaValue, type PercBetaGate, type PercBetaRaw, type PercBetaReading, type PercBetaUnlike } from "./perc-beta-read";
import { marketsOf, REFUSED, STATUS, moneyOf } from "./perc-engine-next";
import { PercUnsettledError, percConfirm, percSettle, type PercDoubt } from "./perp-confirm";
import { percRefusalCode } from "./perp-trade";
import { percBase58 } from "./perc-farm-chain";
import { PERC_WAYS, percAgreed, percAskBoth, percEither, percUnlike, type PercTwo, type PercWay } from "./perc-two";

export type PercBetaDeps = {
  /** Asks both together: sending, how a transaction ended, and the height. */ both: Connection; /** Each of the two by itself. */ ways: readonly [Connection, Connection]; addresses: PercBetaPlace; wallet: string;
  /** The server's gate, asked fresh each time. A failed question throws. */
  gate: (what: "open" | "deposit") => Promise<PercBetaGate & { /** Money in all of this wallet's trading accounts here; null: could not be counted. */ held: bigint | null; /** What everybody has here together, by the count of the limit; null: could not be counted. */ all: bigint | null; /** Both providers say that this wallet has no trading account here. */ none: boolean }>;
  /** Asks PERC's guard, through the server, to write and sign a close while the pool is halted. Only a market with a guard has it. */
  door?: (ask: { account: string; contracts: bigint; limit: bigint }) => Promise<PercBetaDoorAnswer>;
  /** The slot in which the last transaction of this browser landed here, by both. An older answer is out of date: nothing is opened or told by it. */
  landed?: bigint;
  wait?: (ms: number) => Promise<void>;
  /** The last transaction ran out of time: pay the higher priority fee. */
  busy?: boolean;
  /** A way out is made with this one if it can: it shows the most, or the last way out with the other one came to nothing. */
  first?: PercWay | null;
};
/** One provider by itself. `exit`: for a way out, which an answer from before the last transaction can still serve. */
type One = Omit<PercBetaDeps, "both" | "ways" | "gate"> & { conn: Connection; way: PercWay; exit?: boolean };
type Base = Pick<PercBetaDeps, "ways" | "addresses" | "wallet" | "landed" | "wait">;
const by = <T extends Base>(d: T, way: PercWay, exit = false): T & { conn: Connection; way: PercWay; exit: boolean } => ({ ...d, conn: d.ways[way - 1]!, way, exit });
/** Longer than one question takes: what is made of the answers is a chain of them. */
const CHAIN = { slower: 4_000, most: 25_000 };
export type PercBetaWish =
  | { do: "open"; buys: boolean; slipBps: bigint; /** Contracts. */ qty: bigint }
  /** The same by what it is worth: how many contracts that is, the reading decides that the order is made from. */
  | { do: "open"; buys: boolean; slipBps: bigint; dollars: bigint }
  | { do: "close"; qty: bigint; slipBps: bigint }
  | { do: "deposit"; amount: bigint }
  | { do: "withdraw"; amount: bigint }
  | { do: "leave" }
  | { do: "settle" };
export type PercBetaReady = {
  ok: true; action: PercBetaAction; message: Message; extra: Keypair | null; say: ReturnType<typeof percBetaSay>;
  /** What the practice run left behind: money and position of the trading account. Null: the account is closed. */
  after: { equity: bigint; position: bigint; leverageTenths: number | null; takeover: bigint | null } | null;
  /** What this order costs at once: the trade fee, which only the part that opens pays, and the pool's distance from the market's price. */
  cost: { fee: bigint; total: bigint } | null;
  adds: boolean;
  /** A way out made from an account of before his last transaction, which both saw land: the other one's comes first. */
  late?: true;
  /** A close through the guard that the guard has signed already: this very message goes to the wallet. */
  door?: Door;
  /** A way out was made with this provider. It is checked again with the same one first. */
  way?: PercWay;
  /** Of a way out: the numbers after it are this one provider's, and the other one did not show the same in time. */
  lone?: true;
};
type Door = { message: Message; signature: Uint8Array };
export type PercBetaAnswer = PercBetaReady | { ok: false; text: string };
const no = (text: string): PercBetaAnswer => ({ ok: false, text });
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/**
 * Whether Solana itself turned a transaction away before taking it. web3.js puts "Simulation failed" in front of every
 * failed send, a lost connection too, so only the message inside it counts. Anything unclear is not a refusal: it may have gone out.
 */
export function percBetaTurnedAway(e: unknown): boolean {
  const x = e as { transactionError?: { message?: unknown }; message?: unknown } | null, inner = String(x?.transactionError?.message ?? x?.message ?? "");
  return /transaction simulation failed|custom program error|blockhash not found|signature verification fail|transaction too large/i.test(inner);
}
/** What the server's guard puts in front of its reason. */
export const PERC_BETA_REFUSED = "PERC did not send this:";
/** Our own words out of the error the Solana library wraps them in: it adds its logs and a full stop of its own. */
export const percBetaHeld = (text: string): string => text.replace(/\s*(Logs:|Catch the)[\s\S]*$/, "").replace(/\.[\s.]*$/, ".");

/**
 * So long a sent transaction is waited for here. After that the page goes on asking and lets the visitor close and take money out meanwhile:
 * no provider may hold anybody in the market by what it says or keeps back. `LOOKS` is for a clock that stands still.
 */
const PATIENCE = 13_000, LOOKS = 240;
/** One reading of the market, the wallet's USDC and one trading account by one provider, all from the same slot. */
export async function percBetaFetch(d: Pick<One, "conn" | "addresses" | "wallet" | "landed" | "wait" | "exit">, account: string | null): Promise<{ ok: true; reading: PercBetaReading } | { ok: false; text: string }> {
  try {
    const keys = percBetaKeys(d.addresses, account, d.wallet).map((x) => new PublicKey(x)), old = () => BigInt(got.context.slot) < (d.landed ?? 0n);
    let got = await d.conn.getMultipleAccountsInfoAndContext(keys, "confirmed");
    // Nodes are not equally far. One that is a step behind is asked again before anybody is told to wait.
    for (let i = 0; i < 2 && old(); i++) { await (d.wait ?? sleep)(500); got = await d.conn.getMultipleAccountsInfoAndContext(keys, "confirmed"); }
    if (old() && !d.exit) return { ok: false, text: PERC_BETA_WORDS.lagging };
    const read = percBetaRead(d.addresses, BigInt(got.context.slot), got.value.map((v): PercBetaRaw => (v ? { owner: v.owner.toBase58(), data: v.data } : null)), account, d.wallet);
    return read.ok ? read : { ok: false, text: `The market could not be read from Solana: ${read.why}. Nothing was signed or sent.` };
  } catch { return { ok: false, text: PERC_BETA_WORDS.unread }; }
}
const apart = (said: { why: "silent" | "apart"; two: PercTwo<unknown> }): string => (said.why === "apart" ? PERC_BETA_WORDS.apart : said.two.some((x) => x !== null) ? PERC_BETA_WORDS.oneWay : PERC_BETA_WORDS.unread);
/** The same reading by both, and the same in both. */
const readBoth = (d: Base, account: string | null) => percAgreed<PercBetaReading, PercBetaUnlike>(() => percAskBoth(async (way) => { const got = await percBetaFetch(by(d, way), account); return got.ok ? got.reading : null; }, CHAIN).both, (x, y) => percBetaUnlike(x, y, d.addresses.market), { wait: d.wait });
/** Whether both providers show the same position and money now. Then what the page shows is true, however a transaction of before ended. */
export const percBetaAgree = async (d: Base, account: string | null): Promise<boolean> => (await readBoth(d, account)).ok;
/** Blocks for which Solana takes a transaction, and as many again: what says "not seen" may be behind what counts the blocks. */
const LIVES = 300, NEAR = 150;
/** Not known, because the two did not agree on the height when it was sent. */
export const PERC_BETA_UNTIL_UNKNOWN = Number.MAX_SAFE_INTEGER;
/** The block after which nothing that is signed now can land any more, by the later of both clocks. `last` null: they do not agree, or one is silent, and `text` says which. */
async function lastBlock(d: Base): Promise<{ last: number | null; text: string }> {
  const said = await percAgreed<number>(() => percAskBoth((way) => d.ways[way - 1]!.getBlockHeight("confirmed")).both, (x, y) => (Math.abs(x - y) <= NEAR ? null : true), { good: (x) => Number.isSafeInteger(x) && x > 0, wait: d.wait });
  return said.ok ? { last: Math.max(...said.two) + LIVES, text: "" } : { last: null, text: apart(said) };
}

const NO_SOL = "Your wallet does not have enough SOL for the network fee.";
/** A refusal of the programs in words a trader can use. */
const UNKNOWN_BLOCK = "Solana did not know the newest block yet. Try again.";
export function percBetaRefusal(error: unknown, logs: readonly string[] = []): string {
  const text = JSON.stringify(error) ?? "", code = percRefusalCode(error) ?? percRefusalCode(logs.join("\n"));
  if (code === 300 || code === 903 || code === 126 || code === 906) return PERC_BETA_WORDS.catchUp;
  if (code === 200) return PERC_BETA_WORDS.paused;
  if (code === 114) return "There is no room left on that side of the market.";
  if (code === 107) return "There is not enough margin for this, in your account or in PERC's pool.";
  if (code === 108) return "There is not that much free money in the trading account. Money that a position needs stays in it.";
  if (code === 106 || code === 122) return "The market has no fresh price, so this has to wait. Try again in a minute.";
  if (code === 119) return "Something arrived in the account in the meantime. Try again.";
  if (code !== null) return `The program refused this: ${REFUSED[code] ?? `code ${code}`}.`;
  // The same refusals have a name in one kind of answer and a sentence in the other.
  if (PAST.test(text)) return "The price moved past your limit, so nothing was filled. Try again.";
  if (/InsufficientFunds|insufficient (lamports|funds for (instruction|fee|rent))|AccountNotFound|no record of a prior credit/i.test(text + logs.join(" "))) return NO_SOL;
  if (/blockhash ?not ?found/i.test(text)) return UNKNOWN_BLOCK;
  return "Solana refused this.";
}

/** How the engine says that an order went past its limit price, or that a closing one is larger than what is left to close. */
const PAST = /InvalidArgument|invalid program argument/i;
/**
 * A closing order was refused in the one way that can mean two things. The takeover robot, or another window, may have made the
 * position smaller a moment earlier, so it is read again before the price is blamed. Null: this order cannot mean that.
 */
async function overtaken(d: One, x: PercBetaAction, error: unknown): Promise<string | null> {
  if (!(x.do === "door" || (x.do === "order" && x.onlyReduces)) || percRefusalCode(error) !== null || !PAST.test(typeof error === "string" ? error : (JSON.stringify(error) ?? ""))) return null;
  const got = await percBetaFetch(d, x.account);
  return !got.ok ? PERC_BETA_WORDS.positionOrPrice : fits(d, got.reading, x) ? null : PERC_BETA_WORDS.overtaken;
}
/** Whether what is left of the position is still what this closing order closes. */
function fits(d: Pick<One, "addresses">, r: PercBetaReading, x: Extract<PercBetaAction, { do: "order" | "door" }>): boolean {
  const left = percBetaPosition(r.account, r.market, d.addresses.market);
  return !!left && left.size >= x.qty && left.long !== x.buys;
}

/** Refusals that mean: no new price can be had in this moment. */
const NO_PRICE = new Set([126, 300, 903, 906]);
type Run = { ok: true; reading: PercBetaReading } | { ok: false; code: number | null; text: string; /** What Solana said, when it was asked. */ err?: unknown };
/**
 * The practice run: nothing is signed or sent. Gives the accounts as they would be afterwards. `was`: what the message was made from, by the same provider.
 *
 * Solana refuses a practice run that is asked for more accounts than the transaction names. A short transaction, like the one that closes an empty
 * account or settles in an ending market, is therefore asked only for those it names. What it does not name it cannot change, so that is taken from
 * `was`: a second question could fail, or be answered from another moment, and a change by somebody else in between would look like one of this transaction.
 */
async function practice(d: One, message: Message, account: string, was: PercBetaReading): Promise<Run> {
  try {
    const all = percBetaKeys(d.addresses, account, d.wallet), named = new Set(message.accountKeys.map((k) => k.toBase58())), short = all.length > named.size, keys = short ? all.filter((k) => named.has(k)) : all;
    const run = await d.conn.simulateTransaction(new VersionedTransaction(message), { sigVerify: false, replaceRecentBlockhash: false, commitment: "confirmed", accounts: { encoding: "base64", addresses: keys } });
    let slot = BigInt(run.context.slot);
    if (run.value.err) return { ok: false, code: percRefusalCode(run.value.err), err: run.value.err, text: `${percBetaRefusal(run.value.err, run.value.logs ?? [])} Nothing was signed or sent.` };
    if (slot < (d.landed ?? 0n) && !d.exit) return { ok: false, code: null, text: PERC_BETA_WORDS.lagging };
    let raw = (run.value.accounts ?? []).map((v): PercBetaRaw => (v && v.lamports > 0 ? { owner: v.owner, data: Uint8Array.from(Buffer.from(v.data[0]!, "base64")) } : null));
    if (short) {
      // An answer with a part missing stays one: nothing is filled in for an account that was asked for.
      const after = new Map(raw.length === keys.length ? keys.map((k, i) => [k, raw[i]!] as const) : []);
      raw = all.flatMap((k, i) => { const v = named.has(k) ? after.get(k) : was.raw[i]; return v === undefined ? [] : [v]; });
      // Of two moments the older one counts.
      if (was.slot < slot) slot = was.slot;
    }
    const read = percBetaRead(d.addresses, slot, raw, account, d.wallet);
    return read.ok ? read : { ok: false, code: null, text: `The practice run gave an answer this page cannot read: ${read.why}. Nothing was signed or sent.` };
  } catch (e) { console.error("perc beta practice run", e); return { ok: false, code: null, text: PERC_BETA_WORDS.unread }; }
}

/** Whether the practice run did what the action says, no more and no less. Null when it did. */
function differs(x: PercBetaAction, was: PercBetaReading, now: PercBetaReading, market: string): string | null {
  const wrong = "The practice run did something else than what you asked for, so nothing was signed or sent.";
  const pos = (r: PercBetaReading) => percBetaSigned(percBetaPosition(r.account, r.market, market)), purse = (now.wallet ?? 0n) - (was.wallet ?? 0n), near = (a: bigint, b: bigint) => a - b <= 1n && b - a <= 1n;
  if (percBetaForeign(now.account, market).length > percBetaForeign(was.account, market).length) return wrong;
  // The market, its price and the pool are still there for what adds.
  if ((x.do === "deposit" || (x.do === "order" && !x.onlyReduces)) && now.differs.length > was.differs.length) return wrong;
  if (x.do === "order" || x.do === "door") return now.rules.paused === was.rules.paused && purse === 0n && near(pos(now), pos(was) + (x.buys ? x.qty : -x.qty)) && (x.do === "door" || x.price !== "new" || now.market.lastOracleSlot >= was.slot) ? null : wrong;
  if (x.do === "deposit") return purse === -x.amount && now.account && moneyOf(now.account) >= x.amount && near(pos(now), pos(was)) ? null : wrong;
  if (x.do === "withdraw") return purse === x.amount && (x.close ? now.account === null : near(pos(now), pos(was))) ? null : wrong;
  return purse === 0n ? null : wrong;
}

/** Whether the wallet's USDC, the account's free money and its position are what they were. A gain or loss of an open position alone changes none of them. */
function same(was: PercBetaReading, now: PercBetaReading, market: string): boolean {
  const pos = (r: PercBetaReading) => percBetaSigned(percBetaPosition(r.account, r.market, market));
  return was.wallet === now.wallet && !was.account === !now.account && was.account?.legs.length === now.account?.legs.length && pos(was) === pos(now) && (!was.account || !now.account || was.account.legs.length > 0 || moneyOf(was.account) === moneyOf(now.account));
}

/** What an account of this many bytes holds in SOL, by this provider. It does not change from one look to the next, so it is asked once a minute. Null: not read. */
const rents = new Map<string, { at: number; n: bigint }>();
async function rentOf({ conn, way }: Pick<One, "conn" | "way">, size: number): Promise<bigint | null> {
  try { const key = `${way}:${size}`, was = rents.get(key); if (was && Date.now() - was.at < 60_000) return was.n; const n = await conn.getMinimumBalanceForRentExemption(size); if (!n) return null; rents.set(key, { at: Date.now(), n: BigInt(n) }); return BigInt(n); } catch { return null; }
}
/** A wallet cannot spend its last bit of SOL: this much has to stay in it. */
const keepOf = async (d: Pick<One, "conn" | "way">): Promise<bigint> => (await rentOf(d, 0)) ?? 890_880n;
/** The wallet's SOL in lamports. Null: not read, which is never told as "none". */
async function lamportsOf(d: Pick<One, "conn" | "wallet">): Promise<bigint | null> {
  try { const n = await d.conn.getBalance(new PublicKey(d.wallet), "confirmed"); return Number.isSafeInteger(n) ? BigInt(n) : null; } catch { return null; }
}

/** A way out, made and practised with one provider. Only what is really spent counts against the wallet's SOL here; the practice run says the rest. */
async function ready(d: One, was: PercBetaReading, x: PercBetaAction): Promise<PercBetaAnswer & { code?: number | null }> {
  let block: { blockhash: string }, sol: bigint | null, keep: bigint;
  try { [block, sol, keep] = await Promise.all([d.conn.getLatestBlockhash("confirmed"), lamportsOf(d), keepOf(d)]); } catch { return no(PERC_BETA_WORDS.unread); }
  const spends = percBetaLamports(x), short = () => no(`${percBetaNoSol(spends + keep, sol)} Nothing was signed or sent.`);
  const got = await judge(d, was, x, percBetaMessage(d.addresses, x, block.blockhash), null);
  if (got.ok) return was.slot < (d.landed ?? 0n) ? { ...got, late: true } : got;
  return !got.text.startsWith(NO_SOL) ? got : { ...short(), code: null };
}
/** What opens or deposits, made once and practised with both: the same clock, the same SOL, and the same account afterwards. */
async function readyBoth(d: PercBetaDeps, two: readonly [PercBetaReading, PercBetaReading], x: PercBetaAction, extra: Keypair | null): Promise<PercBetaAnswer> {
  type Purse = { hash: string; sol: bigint; keep: bigint; rent: bigint | null };
  const size = percBetaEngine(d.addresses).size.portfolio, makes = x.do === "deposit" && x.rent !== null;
  const [said, last] = await Promise.all([percAgreed<Purse>(() => percAskBoth(async (way): Promise<Purse | null> => {
    const conn = d.ways[way - 1]!, [block, sol, keep, rent] = await Promise.all([conn.getLatestBlockhash("confirmed"), lamportsOf({ conn, wallet: d.wallet }), rentOf({ conn, way }, 0), makes ? rentOf({ conn, way }, size) : null]);
    return sol === null || keep === null || (makes && rent === null) ? null : { hash: block.blockhash, sol, keep, rent };
  }, CHAIN).both, (p, q) => percUnlike([p.sol, p.keep, p.rent], [q.sol, q.keep, q.rent]), { wait: d.wait }), lastBlock(d)]);
  if (!said.ok) return no(apart(said));
  if (last.last === null) return no(last.text);
  const { hash, sol, keep, rent } = said.two[0];
  if (x.do === "deposit" && makes) { if (rent! > PERC_BETA_RENT_MOST) return no(PERC_BETA_WORDS.oddRent); x = { ...x, rent }; }
  // Said before anything is tried, with the amount: Solana's own words for it name neither SOL nor how much.
  const need = percBetaLamports(x) + keep;
  if (sol < need) return no(`${percBetaNoSol(need, sol)} Nothing was signed or sent.`);
  const message = percBetaMessage(d.addresses, x, hash), [p, q] = (await Promise.all(PERC_WAYS.map((way, i) => judge(by(d, way), two[i]!, x, message, extra)))) as [PercBetaAnswer, PercBetaAnswer];
  if (!p.ok && !q.ok) return p.text.startsWith(NO_SOL) ? no(`${percBetaNoSol(need, sol)} Nothing was signed or sent.`) : p.text === PERC_BETA_WORDS.unread ? q : p;
  // One of them only does not know the block yet, or has lost the line: that is no other word about the order.
  if (!p.ok || !q.ok) { const bad = (p.ok ? q : p) as { text: string }; return no(bad.text.startsWith(UNKNOWN_BLOCK) ? `${UNKNOWN_BLOCK} Nothing was signed or sent.` : bad.text === PERC_BETA_WORDS.unread ? PERC_BETA_WORDS.oneWay : PERC_BETA_WORDS.apart); }
  // The two are some slots apart, so the price, and with it the money beside a position, may have moved a little. Nothing else may differ. The lower end is shown.
  if (!p.after || !q.after || p.after.position !== q.after.position || !percBetaNear(p.after.equity, q.after.equity, p.after.position, two)) return no(PERC_BETA_WORDS.apart);
  return p.after.equity <= q.after.equity ? p : q;
}
/** The practice run of a finished message, and what it says. */
async function judge(d: One, was: PercBetaReading, x: PercBetaAction, message: Message, extra: Keypair | null): Promise<PercBetaAnswer & { code?: number | null }> {
  const market = d.addresses.market, spec = was.spec;
  let run = await practice(d, message, x.account, was);
  // Somebody else brought this slot's price a moment ago, or a node is a step behind: one more look, then it stands.
  for (let i = 0; !run.ok && i < 2 && (run.code === 126 || run.code === 906 || run.text === PERC_BETA_WORDS.lagging || (!d.exit && run.text.startsWith(UNKNOWN_BLOCK))); i++) { await (d.wait ?? sleep)(700); run = await practice(d, message, x.account, was); }
  const late = run.ok ? null : await overtaken(d, x, run.err);
  if (late) return no(`${late} Nothing was signed or sent.`);
  if (!run.ok) return { ...no(run.code === 200 && spec.guarded && x.do === "order" ? `${percBetaPaused(spec)} Nothing was signed or sent.` : run.text), code: run.code };
  const now = run.reading, wrong = differs(x, was, now, market), action = percBetaDecode(d.addresses, message);
  if (wrong || !action) return no(wrong ?? "This page could not read its own transaction back, so nothing was signed or sent.");
  const position = percBetaSigned(percBetaPosition(now.account, now.market, market)), equity = percBetaEquity(now.account), mark = now.market.markPrice, size = position < 0n ? -position : position;
  const adds = (x.do === "order" && !x.onlyReduces) || x.do === "deposit";
  let cost: PercBetaReady["cost"] = null;
  if (x.do === "order" || x.do === "door") {
    if (adds) { const over = percBetaLeverageProblem(spec, size, mark, equity); if (over) return no(over); }
    // The same price, and the account settled at it, without the order: the difference is what the order costs.
    const fresh = x.do === "order" && x.price === "new", plain = (fresh || x.do === "door") && was.account?.legs.length ? await practice(d, percBetaMessage(d.addresses, { do: "withdraw", wallet: x.wallet, account: x.account, fee: x.fee, amount: 0n, markets: x.markets, price: fresh, close: false, purse: false }, message.recentBlockhash), x.account, was) : null;
    const before = plain?.ok ? percBetaEquity(plain.reading.account) : was.account?.legs.length ? null : percBetaEquity(was.account);
    if (before !== null) cost = { fee: percBetaFee(percBetaOpened(percBetaSigned(percBetaPosition(was.account, was.market, market)), x.buys, x.qty), mark, now.market.tradeFeeBps), total: before - equity };
  }
  const tenths = size > 0n && equity > 0n ? Math.ceil(Number((percBetaValue(size, mark) * 1000n) / equity) / 100) : null;
  return { ok: true, action, message, extra, say: percBetaSay(action, spec), adds, cost,
    after: now.account ? { equity, position, leverageTenths: tenths, takeover: percBetaTakeoverPrice(position, equity, mark, now.market.mmBps) } : null };
}

/** What only says that there is nothing here, or that nothing could be read. Of one provider alone that is never told. */
const NOTHING = ["There is no position to close.", "This wallet has no trading account here.", "There is no position left. Take your money out."], rank = (text: string) => (text.startsWith(PERC_BETA_WORDS.overtaken) ? 0 : NOTHING.includes(text) ? 3 : text === PERC_BETA_WORDS.unread ? 2 : 1);
/** Everything up to the review screen. `account` is the wallet's trading account, or null when it has none yet. */
export async function percBetaPrepare(d: PercBetaDeps, account: string | null, wish: PercBetaWish): Promise<PercBetaAnswer> {
  if (wish.do === "open" || wish.do === "deposit") return wayIn(d, account, wish);
  // Both make it at the same moment, and the first that can is taken. What one of them says must not keep anybody in: the engine decides, and a way out only reduces.
  const asked = percAskBoth((way) => prepare(by(d, way, true), account, wish), CHAIN), first = d.first ?? null, got = (await percEither(asked, (x) => x.ok && !x.late, first)) ?? (await percEither(asked, (x) => x.ok, first));
  if (got?.value.ok) {
    // The way out does not wait for the other one. Its word about the numbers is waited for a moment, and without it they are told as the word of one.
    const mine = got.value, other = await Promise.race([asked.each[got.way === 1 ? 1 : 0], (d.wait ?? sleep)(1_500).then(() => null)]), same = other?.ok && alike(mine, other);
    return { ...mine, way: got.way, ...(same ? {} : { lone: true as const }) };
  }
  const texts = (await asked.both).map((x) => (x && !x.ok ? x.text : PERC_BETA_WORDS.unread)).sort((x, y) => rank(x) - rank(y));
  return no(texts[0]!);
}
/** Whether two providers made the same way out. Some slots apart the price, and what hangs on it, may have moved a little; what is done, how much of it, and what is left may not. */
function alike(p: PercBetaReady, q: PercBetaReady): boolean {
  const what = (x: PercBetaReady) => ({ ...x.action, limit: 0, spread: 0, price: 0, tell: 0, poolHolds: 0 }), limit = (x: PercBetaReady) => ("limit" in x.action ? x.action.limit : 0n), x = p.after, y = q.after, gap = (a: bigint, b: bigint) => (a > b ? a - b : b - a), moves = p.action.do !== "withdraw" || x?.position !== 0n;
  return percUnlike(what(p), what(q)) === null && gap(limit(p), limit(q)) * 50n <= limit(p) && (x && y ? x.position === y.position && gap(x.equity, y.equity) <= (moves ? 1n + x.equity / 50n : 0n) : x === y);
}
/** Deposit and open: both are read, and both must say the same and allow it. */
async function wayIn(d: PercBetaDeps, account: string | null, wish: Extract<PercBetaWish, { do: "open" | "deposit" }>): Promise<PercBetaAnswer> {
  const [gate, said] = await Promise.all([d.gate(wish.do).catch(() => null), readBoth(d, account)]), market = d.addresses.market, base = { wallet: d.wallet, fee: d.busy ? PERC_BETA_FEE_BUSY : PERC_BETA_FEE };
  if (!gate) return no("PERC's server could not be asked whether this is allowed now, so nothing was signed or sent.");
  if (!said.ok) return no(apart(said));
  const two = said.two, r = two[0], first = (why: (r: PercBetaReading) => string | null) => two.reduce<string | null>((text, x) => text ?? why(x), null);
  const risk = first((x) => percBetaRiskProblem(gate, x, market));
  if (risk) return no(risk);
  if (wish.do === "deposit") {
    const shut = first((x) => percBetaDepositProblem(x, wish.amount, gate.held, gate.all));
    if (shut) return no(shut);
    if (account && r.account) return readyBoth(d, two, { ...base, do: "deposit", account, amount: wish.amount, rent: null }, null);
    if (!gate.none) return no(PERC_BETA_WORDS.hasOne);
    // A trading account of this engine is a fresh key that signs once, in the transaction that makes it. The wallet owns it; this key can do nothing afterwards and is not kept.
    const key = Keypair.generate();
    return readyBoth(d, two, { ...base, do: "deposit", account: key.publicKey.toBase58(), amount: wish.amount, rent: 0n }, key);
  }
  const quote = percBetaQuote(r, wish.buys), order = { buys: wish.buys, qty: "dollars" in wish ? percBetaUnits(r, wish.dollars) : wish.qty, limit: limitAt(quote, wish.buys, wish.slipBps) }, shut = percBetaOpenProblem(two, market, order);
  if (shut) return no(shut);
  return readyBoth(d, two, { ...base, do: "order", poolHolds: r.pool.legs.length > 0, account: account!, ...order, onlyReduces: false, price: "new", markets: percBetaMarkets(r, d.addresses, r.account).map((m) => m.toBase58()) }, null);
}
const limitAt = (quote: bigint, buys: boolean, slip: bigint) => (buys ? (quote * (10_000n + slip)) / 10_000n : (quote * (10_000n - slip)) / 10_000n);
/** A way out, by one provider. A close and "close at the last price" are one wish, to be out: which of them it is follows from what this one shows of the market, so a false word of the other one about that costs nothing. */
async function prepare(d: One, account: string | null, asked: Exclude<PercBetaWish, { do: "open" | "deposit" }>): Promise<PercBetaAnswer> {
  const got = await percBetaFetch(d, account);
  if (!got.ok) return no(got.text);
  const r = got.reading, a = d.addresses, mine = percBetaPosition(r.account, r.market, a.market), base = { wallet: d.wallet, fee: d.busy ? PERC_BETA_FEE_BUSY : PERC_BETA_FEE }, poolHolds = r.pool.legs.length > 0;
  if (!account || !r.account) return no("This wallet has no trading account here.");
  const live = r.market.status === STATUS.active, wish = asked.do === "settle" && live && mine && mine.size > 0n ? { do: "close" as const, qty: mine.size, slipBps: PERC_BETA_SLIP } : asked.do === "close" && !live && mine ? { do: "settle" as const } : asked;
  const own = percBetaMarkets(r, a, r.account).map((m) => m.toBase58()), limitOf = (buys: boolean, slip: bigint) => limitAt(percBetaQuote(r, buys), buys, slip);
  if (wish.do === "close") {
    if (!mine || mine.size === 0n) return no("There is no position to close.");
    if (r.differs.includes("pool")) return no(PERC_BETA_WORDS.poolGone);
    if (r.feed.price === 0n || percBetaQuote(r, !mine.long) <= 0n) return no("There is no usable price just now, so this has to wait. Try again in a minute.");
    const most = mine.size < r.rules.maxFillQty ? mine.size : r.rules.maxFillQty, qty = wish.qty < most ? wish.qty : most;
    if (r.rules.paused !== 0 && r.spec.guarded) {
      // An estimate of what the guard will take, so that the review is near it. The guard decides.
      const pool = percBetaPosition(r.pool, r.market, a.market), has = pool?.size ?? 0n, carries = (moneyOf(r.pool) * 10_000n * 1_000_000n) / (2n * r.market.mmBps * r.market.markPrice);
      const room = !pool || pool.long === mine.long ? carries - has : has + carries;
      if (room <= 0n) return no("PERC's pool is halted, and its money carries no more of this side now. Try again in some minutes, or close less.");
      const x = { wallet: d.wallet, fee: PERC_BETA_DOOR_FEE, do: "door" as const, account, guard: r.rules.owner.toBase58(), buys: !mine.long, qty: qty < room ? qty : room, limit: limitOf(!mine.long, wish.slipBps), spread: r.spec.terms.pool.halfSpreadBps, poolHolds, markets: own };
      const first = await ready(d, r, { ...x, tell: true }); if (first.ok) return first;
      // The guard can close without the feed's newest price, and so can this look.
      const next = await ready(d, r, { ...x, tell: false }); return next.ok ? next : first;
    }
    const x = { ...base, do: "order" as const, poolHolds, account, buys: !mine.long, qty, limit: limitOf(!mine.long, wish.slipBps), onlyReduces: true, markets: own };
    const first = await ready(d, r, { ...x, price: "new" });
    // The market takes no new price now, most often because somebody brought one in this very slot. A close can do without it.
    if (first.ok || first.code === null || first.code === undefined || !NO_PRICE.has(first.code)) return first;
    for (const price of ["read", "none"] as const) { const next = await ready(d, r, { ...x, price }); if (next.ok) return next; }
    return first;
  }
  if (wish.do === "settle") {
    if (live || !mine) return no("There is no position left. Take your money out.");
    if (r.market.status === STATUS.resolved) return ready(d, r, { ...base, do: "claim", account, place: mine.place });
    if (mine.units === 0n) return no("Your position is closed. A gain is paid once everybody has closed; come back in a few minutes.");
    const x = { ...base, do: "settle" as const, account, markets: own };
    const last = await ready(d, r, { ...x, end: true });
    return last.ok ? last : ready(d, r, { ...x, end: false });
  }
  // Only the markets that it holds: the engine settles an account against exactly those. Our price is brought in only if it counts.
  const held = marketsOf([r.account]).map((m) => m.toBase58()), open = held.length > 0, ours = held.includes(a.market), free = r.account.capital;
  if (wish.do === "leave") {
    if (percBetaForeign(r.account, a.market).length) return no("This account also holds a position in another market. Close that one first.");
    if (mine && mine.size > 0n) return no("Close your position first.");
    // An entry without contracts goes with a refresh; what it frees is part of the money.
    let amount = free;
    if (open) { const s = await practice(d, percBetaMessage(a, { ...base, do: "withdraw", account, amount: 0n, markets: held, price: ours && r.market.status === STATUS.active, close: false, purse: false }, (await d.conn.getLatestBlockhash("confirmed")).blockhash), account, r); if (!s.ok) return no(s.text); amount = s.reading.account?.capital ?? 0n; }
    return ready(d, r, { ...base, do: "withdraw", account, amount, markets: held, price: ours && r.market.status === STATUS.active, close: true, purse: r.noPurse && amount > 0n });
  }
  if (wish.amount <= 0n) return no("Enter an amount above zero.");
  const take = (price: boolean) => ready(d, r, { ...base, do: "withdraw", account, amount: wish.amount, markets: held, price, close: false, purse: r.noPurse });
  const first = await take(ours && r.market.status === STATUS.active);
  return !first.ok && ours && NO_PRICE.has(first.code ?? 0) ? take(false).then((x) => (x.ok ? x : first)) : first;
}

/** The guard signs with a block that is some seconds old already, and one close at a time for an account. */
const DOOR_LATE = "The guard's signature ran out before this landed, so nothing changed. PERC's guard signs the next close for this account after some seconds, and after ten minutes at the latest if that happens again and again. Taking free money out works meanwhile.";
/** Gets the guard's transaction for a close that was shown, and reads it back. Anything else than that close is not shown to the wallet. */
async function throughDoor(d: One, now: PercBetaReading, shown: PercBetaReady, x: Extract<PercBetaAction, { do: "door" }>): Promise<PercBetaAnswer> {
  if (now.rules.paused === 0) return no("PERC's pool is open again. Press close once more: it then works the normal way. Nothing was sent.");
  let door = shown.door;
  if (!door) {
    const got = d.door ? await d.door({ account: x.account, contracts: x.qty, limit: x.limit }) : { ok: false as const, text: "PERC's guard is not set up here." };
    if (!got.ok) {
      // Only the price was in the way: the market's own may be false, and the guard then closes at the exchanges'. That is shown as a new review, with a new worst price.
      const at = got.price && /^[1-9]\d{0,14}$/.test(got.price) ? BigInt(got.price) : null, mark = now.market.markPrice, most = now.spec.terms.market.imBps - now.spec.terms.market.mmBps;
      if (at !== null && mark > 0n) {
        const away = ((x.buys ? at - mark : mark - at) * 10_000n) / mark, y = { ...x, limit: x.buys ? (at * 10_100n) / 10_000n : (at * 9_900n) / 10_000n, spread: away < 0n ? 0n : away > most ? most : away, poolHolds: now.pool.legs.length > 0 };
        if (y.limit !== x.limit) for (const tell of [true, false]) { const next = await ready(d, now, { ...y, tell }); if (next.ok) return next; }
      }
      return no(`${got.text} Nothing was sent.`);
    }
    const odd = no("PERC's guard answered with something else than the close you asked for, so nothing was signed or sent.");
    try {
      const tx = VersionedTransaction.deserialize(Uint8Array.from(Buffer.from(got.transaction, "base64")));
      if (tx.version !== "legacy" || tx.signatures.length !== 2 || tx.signatures[1]!.every((b) => b === 0)) return odd;
      door = { message: tx.message as unknown as Message, signature: tx.signatures[1]! };
    } catch { return odd; }
    const read = percBetaDecode(d.addresses, door.message), text = (y: object) => JSON.stringify(y, (_, v) => (typeof v === "bigint" ? `${v}n` : v));
    // Only the size may differ, and only downward: another close may have used up part of what the pool can take back.
    if (read?.do !== "door" || read.qty > x.qty || read.fee > PERC_BETA_DOOR_FEE_MOST || (["wallet", "account", "guard", "buys", "limit", "markets"] as const).some((f) => text([read[f]]) !== text([x[f]]))) return odd;
    x = read;
  }
  const got = await judge(d, now, x, door.message, null);
  // The guard's block was known when it signed: if it no longer is, the visitor took too long over the review.
  return got.ok ? { ...got, door } : shown.door && got.text.startsWith(UNKNOWN_BLOCK) ? no(DOOR_LATE) : got;
}

export type PercBetaSent = { outcome: "confirmed"; signature: string; /** The slot it landed in, by both: an answer from before it is out of date. */ slot?: number } | { outcome: "refused"; text: string; /** It ran out of time: the next try pays more. */ expired?: boolean } | { outcome: "changed"; ready: PercBetaReady } | { outcome: "unsettled"; signature: string; lastValidBlockHeight: number; text: string; /** What the two said that did not agree. */ doubt?: PercDoubt };
type Afresh = { ok: true; was: PercBetaReading; again: PercBetaReady; d: One } | { ok: false; text: string; gone?: true };
/** What is asked just before the wallet is: the same action again, on a reading of now. `gone`: the position is not what it was. */
async function afresh(d: One, shown: PercBetaReady): Promise<Afresh> {
  const got = await percBetaFetch(d, shown.action.account);
  if (!got.ok) return got;
  // The position got smaller, or is gone, since the review: this close is not what it was, and the engine would refuse it.
  if ((shown.action.do === "door" || shown.action.do === "order") && !fits(d, got.reading, shown.action)) return { ok: false, gone: true, text: `${PERC_BETA_WORDS.overtaken} Nothing was signed or sent.` };
  const again = shown.action.do === "door" ? await throughDoor(d, got.reading, shown, shown.action) : await ready(d, got.reading, held(shown.action, got.reading));
  return again.ok ? { ok: true, was: got.reading, again: { ...again, lone: true, ...(shown.way ? { way: shown.way } : {}) }, d } : again;
}
/** Somebody else's order may have given the pool its first position, or taken its last, since the review. That changes nothing of this action but which accounts are named. */
const held = (x: PercBetaAction, r: PercBetaReading): PercBetaAction => (x.do === "order" ? { ...x, poolHolds: r.pool.legs.length > 0 } : x);
async function afreshBoth(d: PercBetaDeps, shown: PercBetaReady): Promise<Afresh> {
  const said = await readBoth(d, shown.action.account);
  if (!said.ok) return { ok: false, text: apart(said) };
  const again = await readyBoth(d, said.two, held(shown.action, said.two[0]), shown.extra);
  return again.ok ? { ok: true, was: said.two[0], again, d: by(d, 1) } : again;
}
/** One look at a transaction that was sent. "over": the two never agreed how it ended, but it can land no more, and both show the same account now. `until`: its last block, where that was not known when it was sent. */
export async function percBetaSettle(d: Base & Pick<PercBetaDeps, "both">, u: { signature: string; lastValidBlockHeight: number }, account: string | null): Promise<{ end: "confirmed"; slot?: number } | { end: "failed" | "expired" } | { end: "over"; doubt: PercDoubt } | { end: "pending"; doubt?: PercDoubt; until?: number }> {
  const got = await percSettle(d.both, u.signature, u.lastValidBlockHeight).catch(() => null);
  if (!got) return { end: "pending" };
  if (got.outcome === "confirmed") return { end: "confirmed", ...(got.slot === undefined ? {} : { slot: got.slot }) };
  if (got.outcome !== "pending") return { end: got.outcome };
  const doubt = got.doubt ? { doubt: got.doubt } : {};
  if (u.lastValidBlockHeight === PERC_BETA_UNTIL_UNKNOWN) { const until = (await lastBlock(d)).last; return { end: "pending", ...doubt, ...(until === null ? {} : { until }) }; }
  if (!got.doubt || (await d.both.getBlockHeight("confirmed").catch(() => 0)) <= u.lastValidBlockHeight || !(await percBetaAgree(d, account))) return { end: "pending", ...doubt };
  return { end: "over", doubt: got.doubt };
}
/**
 * Asks the wallet and sends. The same action is practised again first with a new blockhash; if it no longer passes, nothing is
 * asked. `keep` is called with the signature BEFORE anything leaves this page, so a reload in the middle cannot lose it.
 */
export async function percBetaSend(d: PercBetaDeps, shown: PercBetaReady, sign: (tx: Transaction | VersionedTransaction) => Promise<Transaction | VersionedTransaction>, keep: (u: { signature: string; lastValidBlockHeight: number; what: string }) => void, /** Called once Solana has taken it, or may have. */ sent: (signature: string) => void = () => {}): Promise<PercBetaSent> {
  const refused = (text: string, expired = false): PercBetaSent => ({ outcome: "refused", text, expired });
  // What opens or deposits is asked of both once more. A way out is made again with the one that it was made with, and with the other when that fails; PERC's guard is asked only once.
  const clock = lastBlock(d), make = async (): Promise<Afresh> => {
    if (shown.adds) return afreshBoth(d, shown);
    const way = shown.way ?? 1, one = await afresh(by(d, way, true), shown);
    if (one.ok || shown.action.do === "door") return one;
    const next = await afresh(by(d, way === 1 ? 2 : 1, true), { ...shown, way: way === 1 ? 2 : 1 });
    return next.ok || (next.gone && !one.gone) ? next : one;
  }, got = await make(), { last, text: unsure } = await clock;
  if (!got.ok) return refused(got.text);
  if (shown.adds && last === null) return refused(unsure);
  const again = got.again, was = got.was, from = got.d;
  // The pool can take back less than was shown, or only at another price: that is another transaction, so it is shown first.
  if (shown.action.do === "door" && again.action.do === "door" && (again.action.qty !== shown.action.qty || again.action.limit !== shown.action.limit || again.action.fee !== shown.action.fee)) return { outcome: "changed", ready: again };
  // Another window or the takeover robot may have changed the position since the review. This order would then leave another one behind than was shown.
  if (shown.action.do === "order" && !shown.action.onlyReduces && shown.after?.position !== again.after?.position) return { outcome: "changed", ready: again };
  // The words are the same action's, so they are equal; the numbers after it may have moved with the price. A clearly worse end is shown again first.
  if (shown.after && again.after && shown.after.equity - again.after.equity > shown.after.equity / 100n) return { outcome: "changed", ready: again };
  // The guard's signature goes along. Some wallets add checks of their own to what nobody else has signed, and that would make it worthless.
  // The wallet gets a copy, so that what it changes, in place too, is compared with what was shown and not with itself.
  const ask = new VersionedTransaction(VersionedMessage.deserialize(again.message.serialize()));
  if (again.door) ask.signatures[1] = again.door.signature;
  let back: Transaction | VersionedTransaction;
  try { back = await sign(ask); } catch (e) { return refused(/reject|denied|cancel/i.test(String((e as { message?: unknown })?.message ?? e)) ? "You did not approve it in your wallet. Nothing was sent." : "Your wallet did not sign. Nothing was sent."); }
  let tx: VersionedTransaction;
  try { tx = back instanceof VersionedTransaction ? back : VersionedTransaction.deserialize(back.serialize({ requireAllSignatures: false, verifySignatures: false })); } catch { return refused("Your wallet answered with something this page cannot read. Nothing was sent."); }
  // The guard's signature holds for these very bytes only, so here a wallet may add nothing at all.
  if (again.door ? !Buffer.from(tx.message.serialize()).equals(Buffer.from(again.message.serialize())) : !percBetaSameAsk(again.message, tx.message)) return refused("Your wallet changed the transaction, so it was not sent.");
  if (again.door) tx.signatures[1] = again.door.signature;
  if (shown.extra) tx.sign([shown.extra]);
  const first = tx.signatures[0], signature = first && first.some((b) => b !== 0) ? percBase58(first) : null;
  if (!signature) return refused("Your wallet did not sign. Nothing was sent.");
  // The wallet app may have been switched to another account in the meantime. Solana would drop that, and the page would wait for it in vain.
  if (!nacl.sign.detached.verify(tx.message.serialize(), first!, new PublicKey(d.wallet).toBytes())) return refused(PERC_BETA_WORDS.otherWallet);
  const until = last ?? PERC_BETA_UNTIL_UNKNOWN;
  keep({ signature, lastValidBlockHeight: until, what: again.say.title });
  try { await d.both.sendRawTransaction(tx.serialize(), { preflightCommitment: "confirmed", maxRetries: 5 }); }
  catch (e) {
    const text = String((e as { message?: unknown })?.message ?? ""), at = text.indexOf(PERC_BETA_REFUSED);
    if (at >= 0) return refused(percBetaHeld(text.slice(at)));
    // "Already processed" means that it did arrive: its end is looked up below like any other.
    if (!/already been processed/i.test(text)) {
      if (again.door && /blockhash ?not ?found/i.test(text)) return refused(DOOR_LATE, true);
      if (percBetaTurnedAway(e)) return refused(`${(await overtaken(from, again.action, text)) ?? percBetaRefusal(text, (e as { logs?: string[] }).logs ?? [])} Nothing was sent.`);
      return { outcome: "unsettled", signature, lastValidBlockHeight: until, text: new PercUnsettledError(signature, until, false).message };
    }
  }
  sent(signature);
  try {
    const end = await percConfirm(d.both, signature, until, { looks: LOOKS, ms: PATIENCE, ...(d.wait ? { wait: d.wait } : {}) });
    return end.err ? refused(`${(await overtaken(from, again.action, end.err)) ?? percBetaRefusal(end.err)} It reached Solana and was refused there, so only the network fee was spent.`) : { outcome: "confirmed", signature, ...(end.slot === undefined ? {} : { slot: end.slot }) };
  } catch (e) {
    if (e instanceof PercUnsettledError) return { outcome: "unsettled", signature, lastValidBlockHeight: e.lastValidBlockHeight, text: e.message, ...(e.doubt ? { doubt: e.doubt } : {}) };
    // Its time is over for both, and neither knows it. The account and the wallet say how it ended, by both, or it stays open.
    const now = await readBoth(d, again.action.account), open = (text: string): PercBetaSent => ({ outcome: "unsettled", signature, lastValidBlockHeight: until, text });
    if (!now.ok) return open(PERC_BETA_WORDS.notRead);
    if (same(was, now.two[0], d.addresses.market)) return refused(again.door ? DOOR_LATE : "It ran out of time without landing, so nothing changed. The next try uses a higher network fee.", true);
    return differs(again.action, was, now.two[0], d.addresses.market) === null ? { outcome: "confirmed", signature } : open(PERC_BETA_WORDS.notKnown);
  }
}
/** What the page draws: plain numbers, from one reading. With a position the account is first settled in a practice run, so its gain or loss is the engine's own number. */
export type PercBetaPicture = {
  slot: bigint; mark: bigint; asks: bigint; pays: bigint; priceAge: bigint; lookAge: bigint; status: "open" | "ending" | "ended"; differs: string[]; paused: boolean;
  roomLong: bigint; roomShort: bigint; /** The largest order on each side for this account, in millionths of a dollar. */ mostLong: bigint; mostShort: bigint; wallet: bigint; /** The wallet's SOL and what the next step needs, in lamports. Null: not read. */ sol: bigint | null; needs: bigint | null;
  account: { capital: bigint; equity: bigint; /** False: as of the account's last settlement, because the practice run was refused. */ exact: boolean; position: { long: boolean; size: bigint; units: bigint; waiting: bigint } | null; leverageTenths: number | null; takeover: bigint | null; foreign: string[] } | null;
};
/** A way out while the two do not say the same: made with the one that shows the most to close or take out. `p` is that one's word alone, so none of its numbers is told as what is. */
export type PercBetaOut = { way: PercWay; p: PercBetaPicture };
/** Why there are no numbers: one is silent, or they differ. `said`: what each of them shows. `text`: for everybody. */
export type PercBetaApart = { ok: false; text: string; said: readonly [string, string] | null; out: PercBetaOut | null };
type Drawn = { r: PercBetaReading; p: PercBetaPicture; /** The same without the practice run: as of the account's last settlement. */ plain: PercBetaPicture };
/** The two to compare. What only one of them could not say, the practice run or the SOL, is left out of both. */
function even(x: Drawn, y: Drawn): [PercBetaPicture, PercBetaPicture] {
  const plain = x.p.account?.exact !== y.p.account?.exact, [p, q] = plain ? [x.plain, y.plain] : [x.p, y.p], sol = p.sol !== null && q.sol !== null, needs = p.needs !== null && q.needs !== null;
  return [p, q].map((v) => ({ ...v, sol: sol ? v.sol : null, needs: needs ? v.needs : null })) as [PercBetaPicture, PercBetaPicture];
}
/**
 * What both providers show. `early` is called as soon as one of them shows a way out, so nobody waits for the slower one before he can close: it is
 * told once, and what this resolves to takes its place.
 */
export async function percBetaPicture(d: Base, account: string | null, early?: (out: PercBetaOut) => void): Promise<{ ok: true; picture: PercBetaPicture } | PercBetaApart> {
  const texts: string[] = [], market = d.addresses.market, shows = (x: Drawn | null) => !!x?.p.account;
  const said = await percAgreed<Drawn, PercBetaUnlike>(() => {
    const asked = percAskBoth(async (way): Promise<Drawn | null> => { const got = await draw(by(d, way, true), account); if (!("text" in got)) return got; texts[way - 1] = got.text; return null; }, CHAIN);
    if (early) void percEither(asked, shows).then((x) => x && early({ way: x.way, p: x.value.p }));
    return asked.both;
  }, (x, y) => { const [p, q] = even(x, y); return percBetaUnlike(x.r, y.r, market) ?? (p.sol !== q.sol || p.needs !== q.needs ? "wallet" : percBetaNear(p.account?.equity ?? 0n, q.account?.equity ?? 0n, p.account?.position?.size ?? 0n, [x.r, y.r]) ? null : "account"); }, { good: (x) => x.r.slot >= (d.landed ?? 0n), wait: d.wait });
  if (said.ok) {
    // The one whose price was written last, and the older of the two ages.
    const [x, y] = said.two, [p, q] = even(x, y), older = (a: bigint, b: bigint) => (a > b ? a : b);
    return { ok: true, picture: { ...(x.r.feed.last >= y.r.feed.last ? p : q), priceAge: older(p.priceAge, q.priceAge), lookAge: older(p.lookAge, q.lookAge) } };
  }
  // What is from before his last transaction, which both saw land, comes after what is not. Then the one that shows more to close or take out.
  const weight = (x: Drawn) => (x.r.slot >= (d.landed ?? 0n) ? 1n << 200n : 0n) + (x.p.account?.position?.size ?? 0n) * 1_000_000_000n + (x.p.account?.equity ?? 0n), best = PERC_WAYS.filter((way) => shows(said.two[way - 1]!)).sort((a, b) => (weight(said.two[b - 1]!) > weight(said.two[a - 1]!) ? 1 : -1))[0] ?? null;
  const word = (x: Drawn | null): string => {
    if (!x) return "no answer";
    const a = x.p.account, pos = a?.position && a.position.size > 0n ? a.position : null, unit = x.r.spec.unit;
    if (said.by === "wallet") return `${percBetaUsd(x.p.wallet)} USDC${x.p.sol === null ? "" : ` and ${Number(x.p.sol) / 1e9} SOL`} in your wallet`;
    if (said.by === "price") return `a price of ${percBetaUsd(x.p.mark)}, ${percBetaUsd(x.r.feed.price)} at the exchange, seen ${x.p.lookAge} blocks before`;
    if (said.by === "market") return `the market ${x.p.status === "open" ? "open" : x.p.status}${x.p.paused ? ", PERC's pool paused" : ""}, ${percBetaBtc(x.r.market.oiLong)} long and ${percBetaBtc(x.r.market.oiShort)} short ${unit} in it${x.r.differs.length ? ", and a part of it that cannot be read" : ""}`;
    if (said.by === "slot" || !account) return `block ${x.r.slot}`;
    return !a ? "no trading account" : `${pos ? `${pos.long ? "long" : "short"} ${percBetaBtc(pos.size)} ${unit}` : "no position"}, ${percBetaUsd(a.equity)} USDC`;
  };
  const one = word(said.two[0]), two = word(said.two[1]);
  return { ok: false, text: said.two.every((x) => x === null) ? (texts.find(Boolean) ?? PERC_BETA_WORDS.unread) : apart(said), said: said.two.every((x) => x === null) ? null : [one, one === two ? `${two}, and something else beside it` : two], out: best && { way: best, p: said.two[best - 1]!.p } };
}
async function draw(d: One, account: string | null): Promise<Drawn | { text: string }> {
  const [got, sol, rent] = await Promise.all([percBetaFetch(d, account), lamportsOf(d), Promise.all([keepOf(d), account ? 0n : rentOf(d, percBetaEngine(d.addresses).size.portfolio)])]);
  if (!got.ok) return { text: got.text };
  const r = got.reading, market = d.addresses.market, active = r.market.status === STATUS.active;
  let after: PercBetaReading | null = null;
  if (r.account?.legs.length) {
    const x: PercBetaAction = { do: "withdraw", wallet: d.wallet, account: account!, fee: PERC_BETA_FEE, amount: 0n, markets: percBetaMarkets(r, d.addresses, r.account).map((k) => k.toBase58()), price: active, close: false, purse: false };
    const block = await d.conn.getLatestBlockhash("confirmed").catch(() => null), run = block && (await practice(d, percBetaMessage(d.addresses, x, block.blockhash), account!, r));
    if (run && run.ok) after = run.reading;
  }
  const picture = (p: PercBetaReading["account"], m: PercBetaReading["market"], exact: boolean): PercBetaPicture => {
    const pos = percBetaPosition(p, m, market), signed = percBetaSigned(pos), equity = percBetaEquity(p), size = pos?.size ?? 0n;
    return { slot: r.slot, mark: r.market.markPrice, asks: percBetaQuote(r, true), pays: percBetaQuote(r, false), priceAge: r.slot - r.market.lastOracleSlot, lookAge: r.slot - r.feed.last, status: active ? "open" : r.market.status === STATUS.windDown ? "ending" : "ended", differs: r.differs, paused: r.rules.paused !== 0,
      roomLong: percBetaRoom(r, market, true), roomShort: percBetaRoom(r, market, false), mostLong: percBetaMostOrder(r, market, true, p, m), mostShort: percBetaMostOrder(r, market, false, p, m), wallet: r.wallet ?? 0n, sol, needs: rent[1] === null ? null : rent[0] + rent[1] + BigInt((r.account ? 5000 : 10_000) + Math.ceil((PERC_BETA_FEE * PERC_BETA_UNITS) / 1e6)),
      account: p ? { capital: p.capital, equity, exact, position: pos ? { long: pos.long, size, units: pos.units, waiting: pos.waiting } : null, leverageTenths: size > 0n && equity > 0n ? Math.ceil(Number((percBetaValue(size, m.markPrice) * 1000n) / equity) / 100) : null, takeover: percBetaTakeoverPrice(signed, equity, m.markPrice, m.mmBps), foreign: percBetaForeign(p, market) } : null };
  };
  return { r, p: after ? picture(after.account, after.market, true) : picture(r.account, r.market, !r.account?.legs.length), plain: picture(r.account, r.market, !r.account?.legs.length) };
}
