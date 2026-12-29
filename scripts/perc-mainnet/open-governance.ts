// Opens PERC's first pool-priced governance Realm and Depth record on Solana mainnet
// (`EZdZk9MtAW4PtfYQPoBRZYsgvmBSTN6Bkrs2AhQH5j9n`). Every transaction is simulated before sending,
// recorded steps are never re-sent, and the opened accounts are read back and decoded from chain.
// Usage: bun scripts/perc-mainnet/open-governance.ts [state file]
import { Connection, Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  PERC_GOV_PROGRAM,
  PERC_GOV_SIZES,
  percGovDepthIx,
  percGovDepthProblem,
  percGovRealmIx,
  percGovRealmProblem,
  percReadGovDepth,
  percReadGovRealm,
} from "../../src/lib/perc-governance";
import { PERC_PROGRAM } from "../../src/lib/perp-launch";
import { PERC_FIRST_MARKET } from "../../src/lib/perc-first-market";
import { PERC_MAINNET_USDC } from "../../src/lib/perc-mainnet";

const file = process.argv[2] ?? "/tmp/perc-gov-open/state.json";
const seed = process.env["PERC_MAINNET_SEED"];
const raw = process.env["HELIUS_API_KEY"]?.trim();
if (!seed || !raw) throw new Error("PERC_MAINNET_SEED and HELIUS_API_KEY must be set.");
const derived = async (tag: string) =>
  Keypair.fromSeed(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${tag}:${seed}`))));
const apiKey = raw.match(/api-key=([^&\s]+)/)?.[1] ?? raw;
const conn = new Connection(`https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(apiKey)}`, "confirmed");
if ((await conn.getGenesisHash()) !== "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d") {
  throw new Error("This script is for Solana mainnet only.");
}

const op = await derived("perc-mainnet-deployer-v1");
const GOV = new PublicKey(PERC_GOV_PROGRAM);
const USDC = new PublicKey(PERC_MAINNET_USDC);
const REF_PROG = new PublicKey(PERC_PROGRAM);
const REF_MKT = new PublicKey(PERC_FIRST_MARKET.market);

const DEPTH_TERMS = {
  minMoney: 10_000_000n, // 10 USDC minimum pool depth
  deepMoney: 100_000_000n, // 100 USDC deep pool threshold
  thinBps: 2_000n, // +20% margin when pool is thin
  withReference: true,
  feeBps: 100n, // 1% burned buy fee
  minBurn: 100_000n, // 0.10 USDC min burned fees on pass side
};
const REALM_TERMS = {
  marginBps: 200n, // 2% base pass margin
  minSlots: 100n, // >= 100 slots of readings
  step: 4_000n, // 0.4% max step per observation
  periodSlots: 216_000n, // ~24 hours at 400ms/slot
};

const dp = percGovDepthProblem(DEPTH_TERMS);
if (dp) throw new Error(dp);
const rp = percGovRealmProblem(REALM_TERMS);
if (rp) throw new Error(rp);

mkdirSync(dirname(file), { recursive: true });
type State = { keys: Record<string, number[]>; done: Record<string, string> };
const state: State = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { keys: {}, done: {} };
const save = () => writeFileSync(file, JSON.stringify(state), { mode: 0o600 });
const key = (n: string) => {
  if (!state.keys[n]) {
    state.keys[n] = [...Keypair.generate().secretKey];
    save();
  }
  return Keypair.fromSecretKey(Uint8Array.from(state.keys[n]!));
};

async function settle(sig: string, last: number): Promise<void> {
  for (;;) {
    const s = (await conn.getSignatureStatuses([sig])).value[0];
    if (s?.err) throw new Error(`failed on chain: ${JSON.stringify(s.err)}`);
    if (s && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized")) return;
    if ((await conn.getBlockHeight("confirmed")) > last) throw new Error("expired without landing");
    await new Promise((r) => setTimeout(r, 1200));
  }
}

const solBefore = await conn.getBalance(op.publicKey);
console.log(`deployer ${op.publicKey.toBase58()} ${(solBefore / 1e9).toFixed(6)} SOL`);

const depth = key("depth");
const realm = key("realm");

if (!state.done["open-realm"]) {
  const depthRent = await conn.getMinimumBalanceForRentExemption(PERC_GOV_SIZES.depth);
  const realmRent = await conn.getMinimumBalanceForRentExemption(PERC_GOV_SIZES.realm);
  const tx = new Transaction().add(
    SystemProgram.createAccount({
      fromPubkey: op.publicKey,
      newAccountPubkey: depth.publicKey,
      space: PERC_GOV_SIZES.depth,
      lamports: depthRent,
      programId: GOV,
    }),
    percGovDepthIx({
      program: GOV,
      depth: depth.publicKey,
      moneyMint: USDC,
      refProgram: REF_PROG,
      refMarket: REF_MKT,
      ...DEPTH_TERMS,
    }),
    SystemProgram.createAccount({
      fromPubkey: op.publicKey,
      newAccountPubkey: realm.publicKey,
      space: PERC_GOV_SIZES.realm,
      lamports: realmRent,
      programId: GOV,
    }),
    percGovRealmIx({
      program: GOV,
      realm: realm.publicKey,
      depth: depth.publicKey,
      ...REALM_TERMS,
    }),
  );
  const latest = await conn.getLatestBlockhash("confirmed");
  tx.feePayer = op.publicKey;
  tx.recentBlockhash = latest.blockhash;
  tx.sign(op, depth, realm);

  const sim = await conn.simulateTransaction(tx);
  if (sim.value.err) {
    throw new Error(`simulation refused: ${JSON.stringify(sim.value.err)} ${(sim.value.logs ?? []).join(" | ")}`);
  }
  const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true });
  await settle(sig, latest.lastValidBlockHeight);
  state.done["open-realm"] = sig;
  save();
  console.log(`ok open-realm ${sig}`);
} else {
  console.log(`done open-realm ${state.done["open-realm"]}`);
}

const [dInfo, rInfo] = await Promise.all([conn.getAccountInfo(depth.publicKey), conn.getAccountInfo(realm.publicKey)]);
const dDecoded = dInfo ? percReadGovDepth(depth.publicKey.toBase58(), new Uint8Array(dInfo.data)) : null;
const rDecoded = rInfo ? percReadGovRealm(realm.publicKey.toBase58(), new Uint8Array(rInfo.data)) : null;
if (!dDecoded || !rDecoded) throw new Error("Opened governance accounts failed to decode back from chain.");
if (rDecoded.depthAddress !== depth.publicKey.toBase58()) throw new Error("Realm depth pointer mismatch.");

const solAfter = await conn.getBalance(op.publicKey);
const receipts = {
  openedAt: new Date().toISOString(),
  program: PERC_GOV_PROGRAM,
  realm: realm.publicKey.toBase58(),
  depth: depth.publicKey.toBase58(),
  openTx: state.done["open-realm"],
  moneyMint: PERC_MAINNET_USDC,
  refProgram: PERC_PROGRAM,
  refMarket: PERC_FIRST_MARKET.market,
  terms: {
    marginBps: Number(rDecoded.marginBps),
    minSlots: Number(rDecoded.minSlots),
    step: Number(rDecoded.step),
    periodSlots: Number(rDecoded.periodSlots),
    minMoney: Number(dDecoded.minMoney),
    deepMoney: Number(dDecoded.deepMoney),
    thinBps: Number(dDecoded.thinBps),
    feeBps: Number(dDecoded.feeBps),
    minBurn: Number(dDecoded.minBurn),
  },
  spentSol: Number(((solBefore - solAfter) / 1e9).toFixed(9)),
  deployerSolAfter: Number((solAfter / 1e9).toFixed(9)),
};
writeFileSync("scripts/perc-mainnet/governance-receipts.json", JSON.stringify(receipts, null, 2) + "\n");
console.log(JSON.stringify(receipts, null, 2));