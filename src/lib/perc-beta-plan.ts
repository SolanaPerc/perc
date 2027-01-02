/**
 * The transactions of the beta market, and what they say. Pure. Loaded only by dynamic import.
 *
 * An action is a plain description. `percBetaBuild` turns it into instructions; `percBetaDecode` reads a finished
 * message back into an action and accepts it only if building that action again gives the same bytes. The page shows
 * what `percBetaDecode` read, never what it meant to build, so a wallet is asked to sign exactly what is on the screen.
 */
import { Buffer } from "buffer";
import { ComputeBudgetProgram, PublicKey, SystemProgram, Transaction, TransactionInstruction, type Message, type VersionedMessage } from "@solana/web3.js";
import { PERC_BETA_USDC, percBetaBtc, percBetaUsd, percBetaUsdUp } from "./perc-beta";
import { percBetaEngine, percBetaSpec, type PercBetaPlace, type PercBetaSpec } from "./perc-beta-markets";
import { ATA_PROGRAM, percBetaTokenAccount } from "./perc-beta-read";
import { NOBODY, TOKEN_PROGRAM, adapter, coinOracle, core, poolOracle, priceAuthorityOf, propAmm, vaultOf } from "./perc-engine-next";

type Common = { wallet: string; account: string; /** Micro-lamports for each compute unit. */ fee: number };
export type PercBetaAction = Common & (
  /** `price`: "new" brings a new price in the same transaction and is the only kind that may open. "read" tells the pool the feed's newest price but leaves the market's as it is; "none" uses what the pool was told last. Those two only reduce. `poolHolds`: whether PERC's pool has a position now; the engine wants exactly its markets named when it is settled. */
  | { do: "order"; poolHolds: boolean; buys: boolean; qty: bigint; limit: bigint; onlyReduces: boolean; price: "new" | "read" | "none"; markets: string[] }
  /** A close while PERC's pool is halted, written and signed by PERC's guard: it opens the pool, closes, and halts it again. `guard` is the key that may do that. It never opens anything. `spread`: the guard writes the pool's half spread for this one close, so that nobody gets a better price than the exchanges'. `tell`: whether the pool is told the feed's newest price; false while the feed cannot be used. `poolHolds`: as in an order. */
  | { do: "door"; guard: string; buys: boolean; qty: bigint; limit: bigint; spread: bigint; tell: boolean; poolHolds: boolean; markets: string[] }
  /** `rent` set: the trading account is made in the same transaction, with this many lamports. Not set: the account is there already, and the engine itself is asked whether it is this wallet's first. */
  | { do: "deposit"; amount: bigint; rent: bigint | null }
  /** `markets`: those of the open positions. With `price` a new price comes first. `close` ends the account; its rent comes back. */
  | { do: "withdraw"; amount: bigint; markets: string[]; price: boolean; close: boolean; /** The wallet has no USDC account: it is opened first, at the wallet's cost. */ purse: boolean }
  /** A market that is ending: settle and close this account's position at the last price. `end` also ends the market when nobody is left in it. */
  | { do: "settle"; markets: string[]; end: boolean }
  /** A market that has ended: pay the waiting gain into the trading account. */
  | { do: "claim"; place: number }
);
/** Compute units asked for. An order used about 17,000 on the compiled programs; the rest is room for more markets in one account. */
export const PERC_BETA_UNITS = 120_000;
/** The guard's own numbers for a close through it: compute units, and the most bytes the transaction may load. */
const DOOR_UNITS = 400_000, DOOR_LOADS = 524_288, DOOR_AGE = 10_000n;
/** The priority fee, and the one used after a transaction ran out of time: 0.000006 and 0.00012 SOL. */
export const PERC_BETA_FEE = 50_000, PERC_BETA_FEE_BUSY = 1_000_000;
/** The same for a close through the guard, which writes that transaction: 0.000008 SOL as the guard is set now, and never more than 0.00004. */
export const PERC_BETA_DOOR_FEE = 20_000, PERC_BETA_DOOR_FEE_MOST = 100_000;

/** The most SOL that a new trading account may hold, in lamports. It really needs about 0.0027 SOL; a provider that names more would lock the visitor's SOL in it. */
export const PERC_BETA_RENT_MOST = 10_000_000n;
/** The lamports that this call puts into a new account, and which one that is. Null: it makes none. */
export function percBetaMakes(c: PercBetaCall): { account: string | null; lamports: bigint } | null {
  return c.program === SystemProgram.programId.toBase58() && c.data.length >= 12 && c.data[0] === 0 && c.data[1] === 0 ? { account: c.accounts[1] ?? null, lamports: u64(c.data, 4) } : null;
}

const k = (s: string) => new PublicKey(s);
export function percBetaBuild(a: PercBetaPlace, x: PercBetaAction): TransactionInstruction[] {
  const spec = percBetaSpec(a);
  const program = k(a.core), dex = k(a.dex), market = k(a.market), link = k(a.adapter), feed = k(a.feed), wallet = k(x.wallet), account = k(x.account), rules = k(a.poolRules), pool = k(a.poolAccount);
  const till = { program, dex, mint: k(PERC_BETA_USDC), vault: vaultOf(program, dex), signer: wallet, tokens: percBetaTokenAccount(wallet) };
  const price = [
    spec.mint === null ? poolOracle.look({ program: k(a.poolOracle), feed, pool: k(spec.orcaPool) }) : coinOracle.look({ program: k(a.poolOracle), feed, pool: k(spec.orcaPool), mint: k(spec.mint) }),
    adapter.record({ program: k(a.adapterProgram), adapter: link, feed }),
    adapter.crank({ program: k(a.adapterProgram), adapter: link, market, authority: priceAuthorityOf(k(a.adapterProgram), link), core: program }),
  ];
  const head = [ComputeBudgetProgram.setComputeUnitLimit({ units: x.do === "door" ? DOOR_UNITS : PERC_BETA_UNITS }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: x.fee })];
  const fill = (asks: Parameters<typeof core.tradeWithMatcher>[0]["asks"]) => core.tradeWithMatcher({ program, dex, taker: wallet, takerPortfolio: account, makerPortfolio: pool, matcherProgram: k(a.propAmm), matcherContext: rules, asks });
  const note = propAmm.note({ program: k(a.propAmm), context: rules, adapter: link, place: 0 });
  const body = (): TransactionInstruction[] => {
    switch (x.do) {
      case "order": {
        if (x.price !== "new" && !x.onlyReduces) throw new RangeError("Only a reducing order may go without a new price.");
        const asks = x.markets.map((m) => (m === a.market ? { market, buys: x.buys, qty: x.qty, limit: x.limit, onlyReduces: x.onlyReduces } : { market: k(m), buys: false, qty: 0n, limit: 0n, onlyReduces: false }));
        if (asks.filter((o) => o.qty > 0n).length !== 1) throw new RangeError("An order names our market once.");
        return [...(x.price === "new" ? [...price, note] : x.price === "read" ? [price[1]!, note] : []),
          core.refresh({ program, dex, portfolio: pool, markets: x.poolHolds ? [market] : [] }),
          fill(asks)];
      }
      case "door": {
        const t = spec.terms.pool, halt = (paused: boolean) => propAmm.update({ program: k(a.propAmm), context: rules, owner: k(x.guard), quoting: { paused, halfSpreadBps: paused ? t.halfSpreadBps : x.spread, impactBps: t.impactBps, maxFill: t.maxFillQty, maxAge: paused ? t.maxAge : DOOR_AGE, maxConfBps: t.maxConfBps, staleCentiBps: paused ? t.staleCentiBps : 0n } });
        if (!spec.guarded || x.qty <= 0n || x.spread < 0n || x.spread > spec.terms.market.imBps - spec.terms.market.mmBps || x.markets.filter((m) => m === a.market).length !== 1) throw new RangeError("There is nothing to close through a guard.");
        const loads = Buffer.alloc(5); loads[0] = 4; loads.writeUInt32LE(DOOR_LOADS, 1);
        return [new TransactionInstruction({ programId: ComputeBudgetProgram.programId, keys: [], data: loads }), halt(false), ...(x.tell ? [note] : []), core.refresh({ program, dex, portfolio: pool, markets: x.poolHolds ? [market] : [] }), core.refresh({ program, dex, portfolio: account, markets: x.markets.map(k) }),
          fill(x.markets.map((m) => (m === a.market ? { market, buys: x.buys, qty: x.qty, limit: x.limit, onlyReduces: true } : { market: k(m), buys: false, qty: 0n, limit: 0n, onlyReduces: false }))), halt(true)];
      }
      case "deposit":
        // The engine takes a deposit into anybody's account. What it does only for the owner is to change who may trade for an account: here "nobody",
        // which it is already. In a stranger's account that is refused, and the deposit with it, whatever this page was told about the account.
        return [...(x.rent === null ? [] : [SystemProgram.createAccount({ fromPubkey: wallet, newAccountPubkey: account, lamports: Number(x.rent), space: percBetaEngine(a).size.portfolio, programId: program }), core.initPortfolio({ program, dex, portfolio: account, owner: wallet })]), ...(x.rent === null ? [core.setMatcher({ program, portfolio: account, owner: wallet, context: NOBODY })] : []),
          core.deposit({ ...till, portfolio: account, amount: x.amount })];
      case "withdraw": {
        const markets = x.markets.map(k);
        return [...(x.price ? price : []), ...(markets.length ? [core.refresh({ program, dex, portfolio: account, markets })] : []),
          ...(x.purse ? [new TransactionInstruction({ programId: ATA_PROGRAM, data: Buffer.from([1]), keys: [[wallet, true, true], [till.tokens, false, true], [wallet, false, false], [till.mint, false, false], [SystemProgram.programId, false, false], [TOKEN_PROGRAM, false, false]].map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable }) as { pubkey: PublicKey; isSigner: boolean; isWritable: boolean }) })] : []),
          ...(x.amount > 0n ? [core.withdraw({ ...till, portfolio: account, amount: x.amount, openMarkets: markets })] : []),
          ...(x.close ? [core.closePortfolio({ program, portfolio: account, owner: wallet })] : [])];
      }
      case "settle":
        return [core.refresh({ program, dex, portfolio: account, markets: x.markets.map(k) }), core.clearPosition({ program, market, portfolio: account }), ...(x.end ? [core.resolve({ program, market })] : [])];
      case "claim": return [core.claimResolved({ program, market, portfolio: account, place: x.place })];
    }
  };
  return [...head, ...body()];
}
export const percBetaMessage = (a: PercBetaPlace, x: PercBetaAction, recentBlockhash: string): Message =>
  new Transaction({ feePayer: k(x.wallet), recentBlockhash }).add(...percBetaBuild(a, x)).compileMessage();

// ---- reading a message back ----

/** One program call of a message. An account named only through a lookup table is null. */
export type PercBetaCall = { program: string; data: Uint8Array; accounts: (string | null)[] };
export function percBetaCalls(m: VersionedMessage): PercBetaCall[] {
  const at = (i: number) => m.staticAccountKeys[i]?.toBase58() ?? null;
  return m.compiledInstructions.map((c) => ({ program: at(c.programIdIndex) ?? "", data: c.data, accounts: c.accountKeyIndexes.map(at) }));
}
const u64 = (d: Uint8Array, at: number) => new DataView(d.buffer, d.byteOffset, d.byteLength).getBigUint64(at, true);
export type PercBetaAsk = { market: string | null; onlyReduces: boolean; buys: boolean; qty: bigint; limit: bigint };
/** The asks of an engine order (op 23), or null when its bytes do not add up. */
export function percBetaAsks(c: PercBetaCall): PercBetaAsk[] | null {
  const n = c.accounts.length - 7;
  if (c.data[0] !== 23 || n < 1 || c.data.length !== 1 + 18 * n) return null;
  return [...Array(n).keys()].map((i) => ({ market: c.accounts[7 + i] ?? null, onlyReduces: c.data[1 + 18 * i] !== 0, buys: c.data[2 + 18 * i] !== 0, qty: u64(c.data, 3 + 18 * i), limit: u64(c.data, 11 + 18 * i) }));
}
/** Everything a message means: who pays and signs, what may be written, each call with its accounts and data. Two messages with the same meaning may list their accounts in another order. */
const meaning = (m: Message): string => JSON.stringify([m.recentBlockhash, m.accountKeys[0]!.toBase58(), m.accountKeys.map((key, i) => [key.toBase58(), m.isAccountSigner(i), m.isAccountWritable(i)].join(" ")).sort(), percBetaCalls(m).map((c) => [c.program, [...c.data], c.accounts])]);
/** What this message does in this one market, or null when it is not exactly one of this page's own transactions there. */
export function percBetaDecode(a: PercBetaPlace, m: Message): PercBetaAction | null {
  try {
    const calls = percBetaCalls(m), wallet = m.accountKeys[0]!.toBase58(), system = SystemProgram.programId.toBase58();
    const op = (n: number) => calls.find((c) => c.program === a.core && c.data[0] === n), key = (c: PercBetaCall | undefined, i: number) => c!.accounts[i]!;
    const priced = calls.some((c) => c.program === a.poolOracle), fee = Number(u64(calls[1]!.data, 1)), common = { wallet, fee };
    const order = op(23), put = op(6), take = op(7), end = op(19), clear = op(13), claim = op(17), settle = calls.find((c) => c.program === a.core && c.data[0] === 10 && c.accounts[1] !== a.poolAccount);
    const markets = (settle?.accounts.slice(2) ?? []) as string[];
    const halts = calls.filter((c) => c.program === a.propAmm && c.data[0] === 1);
    let x: PercBetaAction;
    if (halts.length) {
      const asks = percBetaAsks(order!)!, one = asks.find((o) => o.qty > 0n)!, pool = calls.find((c) => c.program === a.core && c.data[0] === 10)!;
      x = { ...common, do: "door", spread: u64(halts[0]!.data, 4), tell: calls.some((c) => c.program === a.propAmm && c.data[0] === 3), poolHolds: pool.accounts.length > 2, account: key(order, 1), guard: key(halts[0], 1), buys: one.buys, qty: one.qty, limit: one.limit, markets: asks.map((o) => o.market!) };
      // The guard writes this one, and lists its accounts in an order of its own.
      return meaning(percBetaMessage(a, x, m.recentBlockhash)) === meaning(m) ? x : null;
    }
    if (order) {
      const asks = percBetaAsks(order)!, one = asks.find((o) => o.qty > 0n)!, pool = calls.find((c) => c.program === a.core && c.data[0] === 10)!;
      x = { ...common, do: "order", poolHolds: pool.accounts.length > 2, account: key(order, 1), buys: one.buys, qty: one.qty, limit: one.limit, onlyReduces: one.onlyReduces, price: priced ? "new" : calls.some((c) => c.program === a.adapterProgram) ? "read" : "none", markets: asks.map((o) => o.market!) };
    } else if (put) {
      const make = calls.find((c) => c.program === system);
      x = { ...common, do: "deposit", account: key(put, 1), amount: u64(put.data, 1), rent: make ? u64(make.data, 4) : null };
    } else if (take || end) x = { ...common, do: "withdraw", account: take ? key(take, 1) : key(end, 0), amount: take ? u64(take.data, 1) : 0n, markets, price: priced, close: !!end, purse: calls.some((c) => c.program === ATA_PROGRAM.toBase58()) };
    else if (clear) x = { ...common, do: "settle", account: key(clear, 1), markets, end: !!op(16) };
    else if (claim) x = { ...common, do: "claim", account: key(claim, 1), place: claim.data[1]! };
    else return null;
    return Buffer.from(percBetaMessage(a, x, m.recentBlockhash).serialize()).equals(Buffer.from(m.serialize())) ? x : null;
  } catch { return null; }
}

/** Programs a wallet may add to a transaction by itself: a fee setting, and the checks that Phantom puts in (Lighthouse). They move none of our money. */
const WALLET_EXTRAS = new Set([ComputeBudgetProgram.programId.toBase58(), "L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95"]);
/** Whether what came back from the wallet is what it was asked to sign: same payer, same blockhash, every call of ours unchanged and in order, nothing else but the extras above. */
export function percBetaSameAsk(asked: Message, back: VersionedMessage): boolean {
  if (asked.recentBlockhash !== back.recentBlockhash || back.staticAccountKeys[0]?.toBase58() !== asked.accountKeys[0]!.toBase58()) return false;
  const text = (m: VersionedMessage) => JSON.stringify(percBetaCalls(m).filter((c) => !WALLET_EXTRAS.has(c.program)).map((c) => [c.program, [...c.data], c.accounts]));
  return text(asked) === text(back);
}

/** What this action takes in SOL out of the wallet, in lamports: the network's fee, and the SOL that a new account holds. */
export function percBetaLamports(x: PercBetaAction): bigint {
  const signs = x.do === "door" || (x.do === "deposit" && x.rent !== null) ? 2 : 1, units = x.do === "door" ? DOOR_UNITS : PERC_BETA_UNITS;
  return BigInt(5000 * signs + Math.ceil((x.fee * units) / 1e6)) + (x.do === "deposit" && x.rent !== null ? x.rent : 0n) + (x.do === "withdraw" && x.purse ? PURSE_RENT : 0n);
}
/** What a USDC account holds at most while it exists. */
const PURSE_RENT = 2_039_280n;

/** The action in words, line by line. This is what stands above the button that asks the wallet. */
export function percBetaSay(x: PercBetaAction, spec: Pick<PercBetaSpec, "unit" | "pair">): { title: string; lines: [string, string][] } {
  const unit = spec.unit;
  const fee = `${((5000 * (x.do === "door" || (x.do === "deposit" && x.rent !== null) ? 2 : 1) + (x.fee * (x.do === "door" ? DOOR_UNITS : PERC_BETA_UNITS)) / 1e6) / 1e9).toFixed(6)} SOL`, end: [string, string] = ["Network fee", fee];
  switch (x.do) {
    case "order": return { title: `${x.onlyReduces ? "Close" : "Open"} ${percBetaBtc(x.qty)} ${unit} ${x.onlyReduces === x.buys ? "short" : "long"}`, lines: [
      ["Market", spec.pair], ["You", x.buys ? "buy" : "sell"], ["Size", `${percBetaBtc(x.qty)} ${unit}`], [x.buys ? "Highest price you pay" : "Lowest price you get", `${(x.buys ? percBetaUsdUp : percBetaUsd)(x.limit)} USDC`],
      ["Can it open or enlarge a position?", x.onlyReduces ? "No, it can only reduce" : "Yes"], ["Price", x.price === "new" ? "updated in the same transaction" : "the market's last one"], end] };
    case "door": return { title: `Close ${percBetaBtc(x.qty)} ${unit} ${x.buys ? "short" : "long"} through PERC's guard`, lines: [
      ["Market", spec.pair], ["You", x.buys ? "buy" : "sell"], ["Size", `${percBetaBtc(x.qty)} ${unit}`], [x.buys ? "Highest price you pay" : "Lowest price you get", `${(x.buys ? percBetaUsdUp : percBetaUsd)(x.limit)} USDC`],
      ["Can it open or enlarge a position?", "No, it can only reduce"], ["Also in it", `PERC's pool is opened for this one close and halted again. PERC's guard ${x.guard} signs that part`], end] };
    case "deposit": return { title: `Deposit ${percBetaUsd(x.amount, 6)} USDC`, lines: [["Market", spec.pair], ["From", "your wallet"], ["Into", `trading account ${x.account}`],
      ...(x.rent === null ? [] : [["New trading account", `${Number(x.rent) / 1e9} SOL, which you get back when you close it`] as [string, string]]), end] };
    case "withdraw": return { title: x.close ? (x.amount > 0n ? `Withdraw ${percBetaUsd(x.amount, 6)} USDC and close the account` : "Close the trading account") : `Withdraw ${percBetaUsd(x.amount, 6)} USDC`, lines: [["Market", spec.pair], ["From", `trading account ${x.account}`], ["To", "your wallet's USDC account"], ...(x.purse ? [["Your USDC account", "is not there any more, so it is opened again; that costs about 0.002 SOL"] as [string, string]] : []), ...(x.close ? [["The account's SOL", "comes back to your wallet"] as [string, string]] : []), end] };
    case "settle": return { title: "Close your position at the market's last price", lines: [["Market", spec.pair], ["Why", "this market is ending"], ["Trading account", x.account], ...(x.end ? [["Also", "ends the market, because nobody else is left in it"] as [string, string]] : []), end] };
    case "claim": return { title: "Pay out your waiting gain", lines: [["Market", spec.pair], ["Into", `trading account ${x.account}`], ["Paid", "what the market can pay, which can be less than the full gain"], end] };
  }
}
