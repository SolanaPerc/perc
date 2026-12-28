/**
 * Runs the compiled farm program on a private chain (LiteSVM) with the site's own transaction builders
 * (`src/lib/perc-farm-tx.ts`), reads its accounts with the site's own reader (`perc-farm-chain.ts`) and compares every
 * payout with the tested model (`perc-farm.ts`). Disposable keys, no network, nothing sent anywhere.
 *
 *   bun scripts/perc-farm/rehearse.ts <path to perc_farm_solana.so>
 */
import { Keypair, PublicKey, Transaction, type TransactionInstruction } from "@solana/web3.js";
import { FailedTransactionMetadata, LiteSVM } from "litesvm";
import { percFarmAddress, percFarmEscrow, percFarmExit, percFarmInit, percFarmJoin, percFarmPosition, percFarmReclaim } from "../../src/lib/perc-farm-tx";
import { percFarmPositionRead, percFarmRead } from "../../src/lib/perc-farm-chain";
import { percFarmApply, percFarmOpen, type Farm } from "../../src/lib/perc-farm";
import { PERC_MARGIN_PERC } from "../../src/lib/perp-network";

const binary = process.argv[2];
if (!binary) throw new Error("Give the path of the compiled program.");
const TOKEN = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"), MINT = new PublicKey(PERC_MARGIN_PERC), UNIT = 1_000_000n;
// LiteSVM speaks addresses as text and takes a signed transaction as message bytes plus signatures.
const A = (k: PublicKey) => k.toBase58() as Parameters<LiteSVM["getAccount"]>[0];
const vm = new LiteSVM(), program = Keypair.generate().publicKey;
vm.addProgramFromFile(A(program), binary);
let checks = 0;
const ok = (cond: boolean, what: string) => { if (!cond) throw new Error(`FAILED: ${what}`); checks += 1; console.log(`ok  ${what}`); };

function mintBytes(decimals: number, freeze: boolean) { const b = new Uint8Array(82), v = new DataView(b.buffer); v.setBigUint64(36, 1_000_000n * UNIT, true); b[44] = decimals; b[45] = 1; if (freeze) { v.setUint32(46, 1, true); b.fill(9, 50, 82); } return b; }
function tokenBytes(mint: PublicKey, owner: PublicKey, amount: bigint) { const b = new Uint8Array(165), v = new DataView(b.buffer); b.set(mint.toBytes(), 0); b.set(owner.toBytes(), 32); v.setBigUint64(64, amount, true); b[108] = 1; return b; }
const put = (key: PublicKey, data: Uint8Array) => vm.setAccount({ address: A(key), lamports: vm.minimumBalanceForRentExemption(BigInt(data.length)), data, programAddress: A(TOKEN), executable: false, space: BigInt(data.length) } as Parameters<LiteSVM["setAccount"]>[0]);
const bytesOf = (key: PublicKey) => { const a = vm.getAccount(A(key)); if (!a.exists) throw new Error(`no account ${key.toBase58()}`); return Uint8Array.from(a.data); };
put(MINT, mintBytes(6, false));
const wallet = (perc: bigint) => { const k = Keypair.generate(), t = Keypair.generate().publicKey; vm.airdrop(A(k.publicKey), 1_000_000_000n as Parameters<LiteSVM["airdrop"]>[1]); put(t, tokenBytes(MINT, k.publicKey, perc * UNIT)); return { k, t }; };
const balance = (t: PublicKey) => new DataView(bytesOf(t).buffer).getBigUint64(64, true);
function send(ix: TransactionInstruction, signer: Keypair) {
  vm.expireBlockhash();
  const tx = new Transaction().add(ix); tx.recentBlockhash = vm.latestBlockhash(); tx.feePayer = signer.publicKey; tx.sign(signer);
  const signatures = Object.fromEntries(tx.signatures.map((x) => [x.publicKey.toBase58(), x.signature ? Uint8Array.from(x.signature) : null]));
  return vm.sendTransaction({ messageBytes: Uint8Array.from(tx.serializeMessage()), signatures } as unknown as Parameters<LiteSVM["sendTransaction"]>[0]);
}
const passes = (ix: TransactionInstruction, signer: Keypair, what: string) => { const r = send(ix, signer); ok(!(r instanceof FailedTransactionMetadata), `${what}${r instanceof FailedTransactionMetadata ? `: ${r.toString()}` : ""}`); };
const refused = (ix: TransactionInstruction, signer: Keypair, what: string) => ok(send(ix, signer) instanceof FailedTransactionMetadata, `refused: ${what}`);

const sponsor = wallet(100n), early = wallet(10n), mature = wallet(30n), late = wallet(5n), stranger = wallet(50n);
vm.warpToSlot(1_000n);
const id = 7n, now = vm.getClock().slot, start = now + 100n, end = start + 100n;
const [farm] = percFarmAddress(program, sponsor.k.publicKey, id), [escrow] = percFarmEscrow(program, farm);
const part = (w: typeof early) => ({ farm, owner: w.k.publicKey, ownerToken: w.t });
const record = () => percFarmRead(bytesOf(farm))!;
let model: Farm = percFarmOpen({ sponsor: "sponsor", budget: 100n * UNIT, start, end }, now);
const agree = (what: string) => { const r = record(); ok(r.reserve === model.reserve && r.outstanding === model.principal && r.denominator === model.denominator && r.closed === model.closed && balance(escrow) === model.reserve + model.principal, `chain and model agree after ${what}`); };

refused(percFarmInit(program, { sponsor: sponsor.k.publicKey, sponsorToken: sponsor.t, id, budget: 100n * UNIT, start: now, end }), sponsor.k, "a round that starts now or earlier");
refused(percFarmInit(program, { sponsor: sponsor.k.publicKey, sponsorToken: sponsor.t, id, budget: 101n * UNIT, start, end }), sponsor.k, "a budget the sponsor does not hold");
passes(percFarmInit(program, { sponsor: sponsor.k.publicKey, sponsorToken: sponsor.t, id, budget: 100n * UNIT, start, end }), sponsor.k, "sponsor opens a round and pays its whole budget in");
ok(balance(sponsor.t) === 0n && balance(escrow) === 100n * UNIT, "the whole budget sits in the round's own account");
agree("opening");
refused(percFarmInit(program, { sponsor: sponsor.k.publicKey, sponsorToken: sponsor.t, id, budget: 1n, start, end }), sponsor.k, "opening the same round twice");

for (const [w, name, amount] of [[early, "early", 10n], [mature, "mature", 30n], [late, "late", 5n]] as const) {
  passes(percFarmJoin(program, { ...part(w), stake: amount * UNIT }), w.k, `${name} stakes ${amount} PERC`);
  model = percFarmApply(model, { kind: "join", owner: name, amount: amount * UNIT }, vm.getClock().slot).farm; agree(`${name} joining`);
}
refused(percFarmJoin(program, { ...part(early), stake: 1n }), early.k, "a second stake on one position");
ok(percFarmPositionRead(bytesOf(percFarmPosition(program, farm, mature.k.publicKey)[0]))?.stake === 30n * UNIT, "the position record holds the stake");
refused(percFarmExit(program, { farm, owner: stranger.k.publicKey, ownerToken: stranger.t }), stranger.k, "leaving without a position");
refused(percFarmExit(program, { farm, owner: stranger.k.publicKey, ownerToken: early.t }), stranger.k, "taking a payout into somebody else's token account");
passes(percFarmExit(program, part(late)), late.k, "late leaves before the start");
model = percFarmApply(model, { kind: "exit", owner: "late" }, vm.getClock().slot).farm; agree("leaving before the start");
ok(balance(late.t) === 5n * UNIT, "leaving before the start returns the stake exactly, no reward");
refused(percFarmReclaim(program, { sponsor: sponsor.k.publicKey, sponsorToken: sponsor.t, id }), sponsor.k, "sponsor taking the budget back before the end");

vm.warpToSlot(start);
refused(percFarmJoin(program, { ...part(stranger), stake: 1n * UNIT }), stranger.k, "joining once the round has started");
vm.warpToSlot(start + 50n);
passes(percFarmExit(program, part(early)), early.k, "early leaves halfway");
model = percFarmApply(model, { kind: "exit", owner: "early" }, start + 50n).farm; agree("leaving halfway");
ok(balance(early.t) === 22_500_000n, "early is paid 22.5 PERC: stake 10 plus half of its 25 share");
refused(percFarmExit(program, part(early)), early.k, "leaving twice");

vm.warpToSlot(end + 10n);
refused(percFarmReclaim(program, { sponsor: sponsor.k.publicKey, sponsorToken: sponsor.t, id }), sponsor.k, "sponsor taking the rest while a staker is still in");
passes(percFarmExit(program, part(mature)), mature.k, "mature leaves after the end");
model = percFarmApply(model, { kind: "exit", owner: "mature" }, end + 10n).farm; agree("leaving after the end");
ok(balance(mature.t) === 105n * UNIT, "mature is paid 105 PERC: stake 30 plus its whole 75 share");
refused(percFarmReclaim(program, { sponsor: stranger.k.publicKey, sponsorToken: stranger.t, id }), stranger.k, "somebody else taking the sponsor's leftover");
passes(percFarmReclaim(program, { sponsor: sponsor.k.publicKey, sponsorToken: sponsor.t, id }), sponsor.k, "sponsor takes back what nobody earned");
model = percFarmApply(model, { kind: "reclaim", owner: "sponsor" }, end + 10n).farm; agree("the sponsor's refund");
ok(balance(sponsor.t) === 12_500_000n && balance(escrow) === 0n && record().closed, "sponsor gets 12.5 PERC back, the round's account is empty and closed");
refused(percFarmReclaim(program, { sponsor: sponsor.k.publicKey, sponsorToken: sponsor.t, id }), sponsor.k, "a second refund");

// A token that is not PERC is refused even when it looks the same.
const fake = Keypair.generate().publicKey; put(fake, mintBytes(6, false));
const ix = percFarmInit(program, { sponsor: stranger.k.publicKey, sponsorToken: stranger.t, id: 8n, budget: 1n * UNIT, start: vm.getClock().slot + 50n, end: vm.getClock().slot + 60n });
ix.keys[4] = { pubkey: fake, isSigner: false, isWritable: false };
refused(ix, stranger.k, "a round in another token");
console.log(`\n${checks} of ${checks} checks passed.`);
