import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Keypair, PublicKey, type Connection, type VersionedTransaction } from "@solana/web3.js";
import { PERC_BETA_USDC, percBetaPlace, type PercBetaTerms } from "@/lib/perc-beta";
import { PERC_BETA_FIRST, percBetaApart, percBetaFacts, percBetaPlaceRead, percBetaSpec, type PercBetaPlace } from "@/lib/perc-beta-markets";
import { percBetaDecode, percBetaMessage, type PercBetaAction } from "@/lib/perc-beta-plan";
import { percBetaDepositProblem, percBetaKeys, percBetaOrderProblem, percBetaRead, percBetaRiskProblem, type PercBetaRaw, type PercBetaReading } from "@/lib/perc-beta-read";
import { percBetaPrepare, type PercBetaDeps } from "@/lib/perc-beta-run";
import { NOBODY, STATUS, TOKEN_PROGRAM, priceAuthorityOf, vaultOf } from "@/lib/perc-engine-next";
import { ENGINES } from "@/lib/perc-engine-table";
import { percPracticeAsks } from "./perc-practice-asks";

// Every address here is made up for the test. The accounts have the bytes that SOL's terms ask for and nothing else.
const M = 1_000_000n, SLOT = 1_000_000n, E = ENGINES["180dce3e"], key = () => Keypair.generate().publicKey.toBase58();
const place: PercBetaPlace = { coin: "SOL", engine: "180dce3e", core: key(), adapterProgram: key(), propAmm: key(), poolOracle: key(), dex: key(), market: key(), adapter: key(), feed: key(), poolAccount: key(), poolRules: key(), rewardRecipient: key(), rentTo: key(), guard: key() };
const spec = percBetaSpec(place), terms: PercBetaTerms = spec.terms, me = key(), account = key(), hash = key();

type Field = readonly [number, string];
function bytes(size: number, marker: string, fields: object, values: Record<string, unknown>): Uint8Array {
  const d = new Uint8Array(size), v = new DataView(d.buffer);
  d.set(new TextEncoder().encode(marker));
  for (const [name, value] of Object.entries(values)) {
    const f = (fields as Record<string, Field>)[name];
    if (!f) throw new Error(`no such field: ${name}`);
    const [at, kind] = f;
    if (kind === "key") d.set(new PublicKey(value as string).toBytes(), at);
    else if (kind === "u64") v.setBigUint64(at, BigInt(value as bigint), true);
    else if (kind === "u32") v.setUint32(at, Number(value), true);
    else if (kind === "u16") v.setUint16(at, Number(value), true);
    else d[at] = Number(value);
  }
  return d;
}
const nobody = NOBODY.toBase58(), vault = vaultOf(new PublicKey(place.core), new PublicKey(place.dex)).toBase58(), token = TOKEN_PROGRAM.toBase58();
function till(holder: string, units: bigint): PercBetaRaw {
  const d = new Uint8Array(165);
  d.set(new PublicKey(PERC_BETA_USDC).toBytes()); d.set(new PublicKey(holder).toBytes(), 32); d[108] = 1;
  new DataView(d.buffer).setBigUint64(64, units, true);
  return { owner: token, data: d };
}
const folio = (owner: string, capital: bigint, matcherCtx = nobody): PercBetaRaw => ({ owner: place.core, data: bytes(E.size.portfolio, "PFLO", E.portfolio, { dex: place.dex, owner, matcherCtx, capital }) });
function chain(mine: PercBetaRaw, change: { tradeFeeBps?: bigint } = {}): Map<string, PercBetaRaw> {
  const feed = new Uint8Array(112), f = new DataView(feed.buffer);
  [0n, 60n * M, 10_000n, SLOT - 2n, SLOT - 100n, SLOT - 2n, 60n * M, 60n * M].forEach((n, i) => f.setBigUint64(8 * i, n, true));
  feed.set(new PublicKey(spec.orcaPool).toBytes(), 64); f.setBigUint64(104, spec.floor!, true);
  const rules = bytes(E.size.propAmm, "MRET", { ...E.propAmm, adapter0: [E.propAmm.adapterProg[0] + 32, "key"] }, { ...terms.pool, owner: key(), adapterProg: place.adapterProgram, adapter0: place.adapter, allowedCount: 1, market0: PERC_BETA_FIRST });
  const list: PercBetaRaw[] = [
    { owner: place.core, data: bytes(E.size.dex, "PDEX", E.dex, { decimals: 6, allowFreeze: 1, quoteMint: PERC_BETA_USDC, vaultPda: vault }) },
    { owner: place.core, data: bytes(E.size.market, "MKTP", E.market, { ...terms.market, ...change, status: STATUS.active, marketId: PERC_BETA_FIRST, dex: place.dex, oracleAuth: priceAuthorityOf(new PublicKey(place.adapterProgram), new PublicKey(place.adapter)).toBase58(), rewardRecipient: place.rewardRecipient, rentTo: place.rentTo, insuranceAuth: nobody, bufferAuth: nobody, minBufferBps: 10_000n, markPrice: 60n * M, lastOracleSlot: SLOT - 3n }) },
    { owner: place.adapterProgram, data: bytes(E.size.adapter, "OADP", E.adapter, { ...terms.adapter, percProg: place.core, market: place.market, feedAccount: place.feed, feedOwner: place.poolOracle, dex: place.dex, marketId: PERC_BETA_FIRST }) },
    { owner: place.poolOracle, data: feed }, { owner: place.propAmm, data: rules }, folio(key(), 100n * M, place.poolRules), till(vault, 110n * M), till(me, 20n * M), mine,
  ];
  return new Map(percBetaKeys(place, account, me).map((k, i) => [k, list[i]!]));
}
function reading(at: Map<string, PercBetaRaw>): PercBetaReading {
  const got = percBetaRead(place, SLOT, [...at.values()], account, me);
  if (!got.ok) throw new Error(got.why);
  return got.reading;
}

describe("SOL's market: the numbers", () => {
  it("has the limits and costs that docs/sol-market.md names", () => {
    expect(spec.limits).toMatchObject({ leverageTenths: 30n, orderLeastUsdc: 5n * M, orderUsdc: 20n * M, walletUsdc: 10n * M, totalUsdc: 60n * M, newUsdc: 5n * M, newTotalUsdc: 120n * M });
    expect(terms.market.tradeFeeBps).toBe(5n); expect(terms.pool.halfSpreadBps).toBe(100n); expect(terms.market.liqFeeBps).toBe(50n);
    const facts = percBetaFacts(spec).join(" ");
    expect(facts).toContain("costs a fee of 0.05%; closing costs no fee"); expect(facts).toContain("PERC's spread of 1% or a little more"); expect(facts).toContain("has no outside audit");
  });
  it("keeps a place for newcomers when the total is reached", () => {
    expect(percBetaPlace(spec.limits, 0n, 0n)).toEqual({ most: 10n * M, by: "own" });
    expect(percBetaPlace(spec.limits, 0n, 60n * M)).toEqual({ most: 5n * M, by: "new" });
    expect(percBetaPlace(spec.limits, 5n * M, 60n * M)).toMatchObject({ most: 0n });
    expect(percBetaPlace(spec.limits, 0n, 120n * M)).toEqual({ most: 0n, by: "all" });
    expect(percBetaPlace(spec.limits, null, 0n)).toBeNull();
  });
});

describe("SOL's market: the programs", () => {
  it("names the same four files in docs/sol-market.json, in the build's SHA256SUMS and in the engine table", () => {
    const { programs } = JSON.parse(readFileSync("docs/sol-market.json", "utf8")) as { programs: { key: string; file: string; sha256: string; bytes: number; address: string; upgradeAuthority: null; source: { commit: string } }[] };
    const sums = readFileSync("programs/sol-market/SHA256SUMS", "utf8").trim().split("\n").map((l) => l.split(/\s+/)), build = readFileSync("programs/sol-market/build.sh", "utf8"), doc = readFileSync("docs/sol-market.md", "utf8");
    expect(programs.map((p) => [p.sha256, p.file]).sort()).toEqual(sums.sort());
    for (const [name, code] of [["engine", E.code.core], ["price-link", E.code.adapterProgram], ["pool", E.code.matcherProgram]] as const) { const p = programs.find((x) => x.key === name)!; expect({ bytes: p.bytes, sha256: p.sha256 }).toEqual(code); expect(p.source.commit).toBe(E.revision); }
    for (const p of programs) { expect(p.upgradeAuthority).toBeNull(); expect(build).toContain(p.source.commit); expect(doc).toContain(p.address); expect(doc).toContain(p.sha256); }
  });
});

describe("SOL's market: the setting", () => {
  it("takes a complete setting and nothing else", () => {
    expect(percBetaPlaceRead("SOL", JSON.stringify(place))).toEqual(place);
    const { guard: _, ...without } = place;
    for (const bad of [without, { ...place, coin: "XYZ" }, { ...place, engine: "unknown" }, { ...place, feed: place.market }, { ...place, market: "x" }, { ...place, more: 1 }]) expect(percBetaPlaceRead("SOL", JSON.stringify(bad))).toBeNull();
    expect(percBetaPlaceRead("SOL", undefined)).toBeNull();
    expect(percBetaApart([place, { ...place, market: key() }, null])).toEqual([place]);
  });
});

describe("SOL's market: reading it", () => {
  it("accepts the market it was built for and allows an order inside the limits", () => {
    const r = reading(chain(folio(me, 10n * M)));
    expect(r.differs).toEqual([]);
    const open = { view: "full", closeOnly: false, health: { state: "protected", at: 1, why: "" }, depth: { mode: "open", text: "" } } as const;
    expect(percBetaRiskProblem(open, r, place.market)).toBeNull();
    expect(percBetaRiskProblem({ ...open, depth: null }, r, place.market)).toContain("halted");
    expect(percBetaOrderProblem(r, place.market, { buys: true, qty: 200_000n })).toBeNull();
    expect(percBetaOrderProblem(r, place.market, { buys: true, qty: 400_000n })).toBe("One order can be at most 20 dollars.");
    expect(percBetaOrderProblem(r, place.market, { buys: true, qty: 50_000n })).toBe("The smallest order here is 5 dollars.");
    expect(percBetaDepositProblem(r, 1n * M, 10n * M, 10n * M)).toContain("At most 10 USDC for each wallet");
  });
  it("refuses more than 3 times the money", () => {
    const r = reading(chain(folio(me, 5n * M)));
    expect(percBetaOrderProblem(r, place.market, { buys: false, qty: 300_000n })).toBe("That is more than 3 times the money in your trading account.");
  });
  it("names a term that is another one, and opens nothing with it", () => {
    const r = reading(chain(folio(me, 10n * M), { tradeFeeBps: 6n }));
    expect(r.other).toEqual(["market tradeFeeBps"]);
    expect(percBetaRiskProblem({ view: "full", closeOnly: false, health: { state: "protected", at: 1, why: "" }, depth: { mode: "open", text: "" } }, r, place.market)).toContain("does not match");
  });
});

describe("SOL's market: what a wallet signs", () => {
  const common = { wallet: me, account, fee: 50_000 };
  const actions: PercBetaAction[] = [
    { ...common, do: "order", poolHolds: true, buys: true, qty: 200_000n, limit: 61n * M, onlyReduces: false, price: "new", markets: [place.market] },
    { ...common, do: "order", poolHolds: false, buys: false, qty: 200_000n, limit: 59n * M, onlyReduces: true, price: "none", markets: [place.market] },
    { ...common, do: "deposit", amount: 5n * M, rent: 7_000_000n },
    { ...common, do: "withdraw", amount: 0n, markets: [], price: false, close: true, purse: false },
  ];
  it("reads each of its own transactions back as what was asked", () => { for (const x of actions) expect(percBetaDecode(place, percBetaMessage(place, x, hash))).toEqual(x); });
  it("reads nothing out of a transaction with one more byte or another program", () => {
    const m = percBetaMessage(place, actions[0]!, hash);
    expect(percBetaDecode({ ...place, core: key() }, m)).toBeNull();
    m.instructions[0]!.data = `${m.instructions[0]!.data}1`;
    expect(percBetaDecode(place, m)).toBeNull();
  });
});

describe("closing a trading account", () => {
  /** A provider that answers a practice run as Solana does: never for more accounts than the transaction names. */
  function provider(at: Map<string, PercBetaRaw>, asked: number[]): Connection {
    const value = (r: PercBetaRaw) => (r ? { owner: new PublicKey(r.owner), data: Buffer.from(r.data), lamports: 1, executable: false } : null), context = { slot: Number(SLOT) };
    return {
      getMultipleAccountsInfoAndContext: async (keys: PublicKey[]) => ({ context, value: keys.map((k) => value(at.get(k.toBase58()) ?? null)) }),
      getLatestBlockhash: async () => ({ blockhash: hash, lastValidBlockHeight: 1 }), getBalance: async () => 1_000_000_000, getMinimumBalanceForRentExemption: async () => 890_880,
      simulateTransaction: async (tx: VersionedTransaction, o: { accounts: { addresses: string[] } }) => {
        const keys = percPracticeAsks(tx, o.accounts.addresses), did = percBetaDecode(place, tx.message as never), after = new Map(at);
        asked.push(keys.length);
        if (did?.do !== "withdraw" || !did.close) throw new Error("another transaction than the one asked for");
        after.set(account, null);
        const purse = percBetaKeys(place, account, me)[7]!;
        after.set(purse, till(me, 20n * M + did.amount));
        return { context, value: { err: null, logs: [], accounts: keys.map((k) => { const r = after.get(k); return r ? { owner: r.owner, lamports: 1, executable: false, data: [Buffer.from(r.data).toString("base64"), "base64"] } : null; }) } };
      },
    } as unknown as Connection;
  }
  const leave = (at: Map<string, PercBetaRaw>, asked: number[]) => {
    const c = provider(at, asked), deps: PercBetaDeps = { both: c, ways: [c, c], addresses: place, wallet: me, gate: async () => { throw new Error("a way out asks nobody"); }, wait: async () => {} };
    return percBetaPrepare(deps, account, { do: "leave" });
  };
  it("works for an empty account, whose transaction names fewer accounts than the page reads", async () => {
    const asked: number[] = [], got = await leave(chain(folio(me, 0n)), asked);
    expect(got).toMatchObject({ ok: true, after: null, action: { do: "withdraw", amount: 0n, close: true } });
    expect(asked.length).toBeGreaterThan(0);
    for (const n of asked) expect(n).toBeLessThan(percBetaKeys(place, account, me).length);
  });
  it("pays out what is in it first", async () => {
    expect(await leave(chain(folio(me, 3n * M)), [])).toMatchObject({ ok: true, after: null, action: { do: "withdraw", amount: 3n * M, close: true } });
  });
  it("is refused while a wallet has no account here", async () => {
    expect(await leave(chain(null), [])).toEqual({ ok: false, text: "This wallet has no trading account here." });
  });
});
