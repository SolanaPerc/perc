/**
 * Server only. The runner of PERC's pump fee wallet, the creator pump.fun pays the fees of coins launched from PERC
 * to. Its key signs three things and nothing else: a collection of those fees into the wallet itself, a swap of the
 * SOL above its reserve into PERC in its own wallet, and a burn of the PERC it holds. One step per pass, chosen from
 * what the chain holds (`percPumpNext`); each transaction is rehearsed without sending and accepted only when the
 * wallet's balances would move exactly as that step allows (`percPumpMoveProblem`), saved before it is sent, and
 * nothing new is sent while an earlier one is unsettled. Never export or log the seed or the secret bytes.
 */
import { ComputeBudgetProgram, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, VersionedTransaction } from "@solana/web3.js";
import { percHolder } from "./perp-launch-tx";
import { percBurnCoins, percOpenOwnHolder } from "./perp-burn-tx";
import { percSignatureText } from "./perp-keeper";
import { PERC_BURN_COIN } from "./perp-fees";
import { PERC_SWAP_API } from "./perp-network";
import { PERC_PUMP_PROGRAM, PERC_PUMP_TAG } from "./perc-pump";
import { PERC_PUMP_MAX_FEE, PERC_PUMP_SLIPPAGE_BPS, PERC_PUMP_SOL, percPumpMoveProblem, percPumpNext, percPumpProblem, percPumpQuoteRead, type PercPumpHoldings, type PercPumpQuote, type PercPumpStep } from "./perc-pump-burn";

export type PumpRpc = <T>(method: string, params: unknown[]) => Promise<T>;
export type PumpMove = { kind: PercPumpStep["kind"]; signature: string; unitsIn: bigint; unitsOut: bigint | null; lastValidBlockHeight: number };
export type PumpDeps = {
  rpc: PumpRpc; signer: Keypair; real: boolean; enabled: () => Promise<boolean>;
  /** Saves a signed transaction before it is sent; false when it could not be saved, and then nothing is sent. */
  save: (move: PumpMove) => Promise<boolean>;
  settle: (signature: string, status: "confirmed" | "failed" | "expired", unitsOut: bigint | null) => Promise<void>;
  /** A web request to the swap service; null when it did not answer. */
  ask: (url: string, init?: RequestInit) => Promise<unknown>;
  /** Extra words for the price request. Only the rehearsal sets it, so its copy of the chain can hold every account of the route. */
  route?: string;
};
export type PumpPass = { done: PumpMove | null; idle: boolean; stopped: string | null };

type Acct = { data: [string, string]; lamports: number; owner: string } | null;
type Sim = { value: { err: unknown; accounts?: Acct[] | null } };
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", SYSTEM = "11111111111111111111111111111111", RWA_PUMP = PERC_PUMP_PROGRAM, RWA_AMM = "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";
const key = (pubkey: PublicKey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner });
const bytes = (a: Acct | undefined) => (a ? Buffer.from(a.data[0], "base64") : null);
const tokens = (a: Acct | undefined) => { const b = bytes(a); return b && b.length >= 72 ? b.readBigUInt64LE(64) : 0n; };
/** True when a token account still belongs to `owner` alone: no delegate and no other key that may close it. */
function ownHolder(a: Acct | undefined, owner: PublicKey): boolean {
  const b = bytes(a);
  // An account that was closed again inside the transaction holds nothing and belongs to nobody.
  if (!b || (a!.lamports === 0 && b.length === 0)) return true;
  return (b.length >= 165 && new PublicKey(b.subarray(32, 64)).equals(owner) && b.readUInt32LE(72) === 0 && b.readUInt32LE(129) === 0);
}
const derived = (program: string, ...seeds: (string | PublicKey)[]) => PublicKey.findProgramAddressSync(seeds.map((s) => (typeof s === "string" ? Buffer.from(s) : s.toBuffer())), new PublicKey(program))[0];

/** Where pump.fun keeps a creator's fees: the curve vault (SOL) before a coin graduates, the pool vault (wrapped SOL) after. */
export function percPumpVaults(creator: PublicKey) {
  const authority = derived(RWA_AMM, "creator_vault", creator), sol = new PublicKey(PERC_PUMP_SOL);
  return { curve: derived(RWA_PUMP, "creator-vault", creator), authority, pool: percHolder(sol, authority), wrapped: percHolder(sol, creator) };
}
/** The collection: pump.fun's own two claims, each only when it has fees; pool fees arrive wrapped and are unwrapped into the wallet in the same transaction. */
export function percPumpClaimInstructions(creator: PublicKey, has: { curve: boolean; pool: boolean }): TransactionInstruction[] {
  const v = percPumpVaults(creator), pump = new PublicKey(RWA_PUMP), amm = new PublicKey(RWA_AMM), sol = new PublicKey(PERC_PUMP_SOL), out = [ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000 })];
  // Account order and instruction tags are those of pump.fun's published program descriptions (pump-sdk 4.1.0).
  if (has.curve) out.push(new TransactionInstruction({ programId: pump, data: Buffer.from([20, 22, 86, 123, 198, 28, 219, 132]), keys: [key(creator, true), key(v.curve, true), key(SystemProgram.programId), key(derived(RWA_PUMP, "__event_authority")), key(pump)] }));
  if (has.pool) out.push(
    percOpenOwnHolder(creator, sol),
    new TransactionInstruction({ programId: amm, data: Buffer.from([160, 57, 89, 42, 181, 139, 43, 66]), keys: [key(sol), key(new PublicKey(TOKEN)), key(creator), key(v.authority), key(v.pool, true), key(v.wrapped, true), key(derived(RWA_AMM, "__event_authority")), key(amm)] }),
    new TransactionInstruction({ programId: new PublicKey(TOKEN), data: Buffer.from([9]), keys: [{ pubkey: v.wrapped, isSigner: false, isWritable: true }, { pubkey: creator, isSigner: false, isWritable: true }, { pubkey: creator, isSigner: true, isWritable: false }] }),
  );
  return out;
}

/** The fee wallet's key, derived from the sealed mainnet seed. */
export async function percPumpSigner(): Promise<Keypair> {
  const raw = process.env["PERC_MAINNET_SEED"];
  if (!raw) throw new Error("The fee wallet's key is not configured.");
  return Keypair.fromSeed(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${PERC_PUMP_TAG}:${raw}`))));
}

/** One step of the runner: at most one transaction, confirmed or given up before it returns. */
export async function percPumpPass(d: PumpDeps): Promise<PumpPass> {
  const me = d.signer.publicKey, perc = new PublicKey(PERC_BURN_COIN), v = percPumpVaults(me), mine = [me, percHolder(perc, me)].map((k) => k.toBase58());
  const stop = (stopped: string): PumpPass => ({ done: null, idle: false, stopped });
  const read = (await d.rpc<{ value: Acct[] }>("getMultipleAccounts", [[...mine, v.curve.toBase58(), v.pool.toBase58()], { encoding: "base64", commitment: "confirmed" }])).value;
  const holdings = (a: readonly (Acct | undefined)[]): PercPumpHoldings => ({ lamports: BigInt(a[0]?.lamports ?? 0), perc: tokens(a[1]) });
  const before = holdings(read);
  const problem = percPumpProblem({ enabled: await d.enabled(), real: d.real, lamports: before.lamports });
  if (problem) return stop(problem);
  // The curve vault keeps Solana's deposit for itself; only what lies above it is fees.
  const keep = read[2] ? BigInt(await d.rpc<number>("getMinimumBalanceForRentExemption", [bytes(read[2])!.length])) : 0n;
  const curve = read[2] && (read[2].owner === SYSTEM || read[2].owner === RWA_PUMP) ? BigInt(read[2].lamports) - keep : 0n, pool = read[3]?.owner === TOKEN ? tokens(read[3]) : 0n;
  const step = percPumpNext({ ...before, curve, pool });
  if (!step) return { done: null, idle: true, stopped: null };

  let tx: Transaction | VersionedTransaction, atLeast: bigint | undefined, newAccounts = 0;
  if (step.kind === "claim") {
    tx = new Transaction().add(...percPumpClaimInstructions(me, { curve: step.curve > 0n, pool: step.pool > 0n }));
    tx.feePayer = me;
  } else if (step.kind === "burn") {
    tx = new Transaction().add(percBurnCoins({ coin: perc, owner: me, units: step.units }));
    tx.feePayer = me;
  } else {
    const quote = await d.ask(`${PERC_SWAP_API}/quote?inputMint=${PERC_PUMP_SOL}&outputMint=${PERC_BURN_COIN}&amount=${step.units}&slippageBps=${PERC_PUMP_SLIPPAGE_BPS}${d.route ?? ""}`);
    const priced = percPumpQuoteRead(quote as PercPumpQuote | null, step.units);
    if (!priced) return stop("The swap service gave no usable price for PERC. Nothing was sent.");
    const built = (await d.ask(`${PERC_SWAP_API}/swap`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ quoteResponse: quote, userPublicKey: mine[0], wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true, prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 20_000, priorityLevel: "medium" } } }) })) as { swapTransaction?: unknown } | null;
    if (!built || typeof built.swapTransaction !== "string") return stop("The swap service did not build the purchase. Nothing was sent.");
    try { tx = VersionedTransaction.deserialize(Buffer.from(built.swapTransaction, "base64")); } catch { return stop("The swap service returned an unreadable purchase. Nothing was sent."); }
    // The fee wallet must be the only signer and the payer; a transaction asking for any other signature is not ours.
    if (tx.message.header.numRequiredSignatures !== 1 || !tx.message.staticAccountKeys[0]?.equals(me)) return stop("The swap service returned a purchase the fee wallet should not sign. Nothing was sent.");
    atLeast = priced.atLeast; newAccounts = read[1] ? 0 : 1;
  }
  const latest = (await d.rpc<{ value: { blockhash: string; lastValidBlockHeight: number } }>("getLatestBlockhash", [{ commitment: "confirmed" }])).value;
  if (tx instanceof VersionedTransaction) tx.message.recentBlockhash = latest.blockhash; else tx.recentBlockhash = latest.blockhash;
  const wire = () => Buffer.from(tx instanceof VersionedTransaction ? tx.serialize() : tx.serialize({ requireAllSignatures: false, verifySignatures: false })).toString("base64");
  const message = Buffer.from(tx instanceof VersionedTransaction ? tx.message.serialize() : tx.compileMessage().serialize()).toString("base64");
  const fee = (await d.rpc<{ value: number | null }>("getFeeForMessage", [message, { commitment: "confirmed" }])).value;
  if (fee === null || BigInt(fee) > PERC_PUMP_MAX_FEE) return stop("The network fee is above the fee wallet's limit. Nothing was sent.");
  const run = (await d.rpc<Sim>("simulateTransaction", [wire(), { encoding: "base64", sigVerify: false, commitment: "confirmed", accounts: { encoding: "base64", addresses: [...mine, v.wrapped.toBase58()] } }])).value;
  if (run.err || !run.accounts) return stop(`The ${step.kind} did not pass its rehearsal, so nothing was sent.`);
  // The wallet must stay a plain wallet, its PERC account its own, and no wrapped SOL may be left behind under another key.
  if (run.accounts[0]?.owner !== SYSTEM || !ownHolder(run.accounts[1], me) || !ownHolder(run.accounts[2], me)) return stop("The transaction would change who controls the fee wallet's accounts. Nothing was sent.");
  const after = holdings(run.accounts), refused = percPumpMoveProblem(step, before, after, { ...(atLeast !== undefined ? { atLeast } : {}), newAccounts });
  if (refused) return stop(`${refused} Nothing was sent.`);
  if (!(await d.enabled())) return stop("The pump.fun fee burn is switched off.");
  let signed: Uint8Array;
  if (tx instanceof VersionedTransaction) { tx.sign([d.signer]); signed = tx.signatures[0]!; } else { tx.sign(d.signer); signed = new Uint8Array(tx.signature!); }
  const signature = percSignatureText(signed);
  const move: PumpMove = { kind: step.kind, signature, unitsIn: step.units, unitsOut: step.kind === "buy" ? after.perc - before.perc : step.kind === "claim" ? after.lamports - before.lamports : null, lastValidBlockHeight: latest.lastValidBlockHeight };
  if (!(await d.save(move))) return stop("The transaction could not be saved, so it was not sent.");
  // Only a known outcome is written down. While it is unknown the row stays "sent" and the next run settles it first.
  const unknown = stop("A fee-wallet transaction was sent and is not confirmed yet.");
  try {
    await d.rpc<string>("sendTransaction", [wire(), { encoding: "base64", skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 3 }]);
  } catch (e) {
    const text = e instanceof Error ? e.message : "";
    console.error("PERC pump burn send", text.slice(0, 200));
    // The node's own refusal never reached the chain. Any other failure may have.
    if (!/Transaction simulation failed|custom program error|Blockhash not found/i.test(text)) return unknown;
    await d.settle(signature, "failed", null);
    return stop("Solana refused the transaction before it was sent on. Nothing moved.");
  }
  let status: "confirmed" | "failed" | "expired" | null = null;
  try {
    for (let i = 0; i < 40 && !status; i++) {
      const seen = (await d.rpc<{ value: ({ err: unknown; confirmationStatus?: string } | null)[] }>("getSignatureStatuses", [[signature], { searchTransactionHistory: true }])).value[0];
      if (seen?.err) status = "failed";
      else if (seen && seen.confirmationStatus !== "processed") status = "confirmed";
      else if (!seen && (await d.rpc<number>("getBlockHeight", [{ commitment: "finalized" }])) > latest.lastValidBlockHeight) status = "expired";
      else await new Promise((r) => setTimeout(r, 1200));
    }
  } catch (e) { console.error("PERC pump burn confirm", e instanceof Error ? e.message.slice(0, 200) : "failed"); return unknown; }
  if (!status) return unknown;
  if (status !== "confirmed") { await d.settle(signature, status, null); return stop(`The ${step.kind} did not land (${status}). Nothing moved.`); }
  // A purchase is recorded with the PERC that really arrived, read back from the chain.
  if (step.kind === "buy") {
    try { move.unitsOut = tokens((await d.rpc<{ value: Acct[] }>("getMultipleAccounts", [mine, { encoding: "base64", commitment: "confirmed" }])).value[1]) - before.perc; } catch { /* the rehearsed amount stays */ }
  }
  await d.settle(signature, "confirmed", move.unitsOut);
  return { done: move, idle: false, stopped: null };
}
