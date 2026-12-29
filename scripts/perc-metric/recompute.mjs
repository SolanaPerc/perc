#!/usr/bin/env node
// Recomputes one of PERC's three published numbers from the snapshot it was posted with, and compares it with what
// Solana holds. Read-only: no key, no signing, no sending. No dependencies: Node 18 or later.
//
// It shares no code with PERC's site. The formulas, the snapshot wording and the account layout are written out
// again below from their public definitions, so agreement means two implementations agree.
//
//   node scripts/perc-metric/recompute.mjs <snapshot.json | - | https://…>      check a snapshot's own arithmetic
//   node scripts/perc-metric/recompute.mjs <snapshot> --rpc <solana rpc url>     also compare with the feed on Solana
//   node scripts/perc-metric/recompute.mjs --latest volume --site https://solanapercolator.com [--rpc …]
//   node scripts/perc-metric/recompute.mjs <holders snapshot> --rpc <url> --recount   count holders again, now
//
// Exit code: 0 everything checked agrees; 1 something disagrees; 2 something could not be read (not a disagreement).
//
// What agreement does NOT show: that the snapshot's inputs are complete or true. The fills and cash movements are
// PERC's own saved records of Solana transactions (each carries its signature, so each can be looked up); the holder
// list is one RPC provider's answer. One key PERC holds writes every number.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const PROGRAM = "2eeNrUqBaZGMcLQDLDsW9iiNChxEB729XTV9nswtuj7z";
const DOLLAR = 1_000_000n;
/** The three feeds' fixed terms. `definition` is the public text whose SHA-256 is part of the feed's name. */
export const FEEDS = {
  holders: { unit: 10_000n, maxMoveBps: 200n, minSlots: 150n, spec: "2GZczqy2AKo49F11e3qDo7KjtYrspsu89VHZ5FTZr4h9", feed: "9xrpyLxvhUgr8yJzj2vagAuDdHZB9MXvET261f1Ht4kV",
    definition: "PERC holders, v1. The number of SPL token accounts of mint 2egvfkeDNvEShcRkRCyWitcm7eR5pRxJaarHyyXRperc on Solana mainnet that hold more than zero, counted from one finalized reading of every account of that mint. One holder is priced at $0.01. Token accounts are counted, not people: one person with two accounts counts twice, and a pool or an exchange counts once." },
  volume: { unit: 10_000n, maxMoveBps: 1_000n, minSlots: 150n, spec: "B3ofkPVahSjAaFPxAaqeck2V8ReUTthgyhk3kRWAQXKw", feed: "BRL6U7jgb7oobxevJXBYDu3njiubkZFJunkw9hhUQGBA",
    definition: "PERC 24-hour volume, v2. One hundred, plus the whole US dollars of confirmed buys and sells in the 24 hours before the reading, over every market listed by PERC on Solana mainnet whose margin coin is USDC: for each fill, quantity (six decimals) times price (six decimals), summed and rounded down to a dollar. Liquidations and markets margined in other coins are not counted. One dollar of volume is priced at $0.01. The added hundred keeps the number above zero on a day without trades and one dollar within one step." },
  profit: { unit: 10_000n, maxMoveBps: 200n, minSlots: 150n, spec: "8GLwFz9XyCCMzh11fak17ZfBFzSFwtEMNkcDL8TbJcSj", feed: "6va84BVSaaFn4CbaTSPCUAMXTC3sPAnTFkivsDgoW443",
    definition: "PERC trader result, v1. 100,000, plus the whole US dollars by which what traders hold and have taken out exceeds what they put in, over every USDC-margined market listed by PERC on Solana mainnet: (free balance of every trader account at the reading, plus all confirmed withdrawals) minus (all confirmed deposits), pool accounts excluded, rounded down to a dollar, and never less than 1. Unrealised gains and losses of open positions are not counted until they are closed. One dollar is priced at $0.01. The added 100,000 keeps the number above zero while traders are down by less than that." },
};

const sha = (bytes) => createHash("sha256").update(bytes).digest();
const le64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(n); return b; };
/** A feed's name: SHA-256("perc-metric-v1" ‖ SHA-256(definition) ‖ unit ‖ max move ‖ wait), words little-endian. */
export const feedId = (t) => sha(Buffer.concat([Buffer.from("perc-metric-v1"), sha(Buffer.from(t.definition, "utf8")), le64(t.unit), le64(t.maxMoveBps), le64(t.minSlots)])).toString("hex");
/** The one wording a snapshot is hashed in: fixed key order, inputs sorted by key, no spaces. */
export function canonical(s) {
  const inputs = Object.fromEntries(Object.keys(s.inputs).sort().map((k) => [k, s.inputs[k]]));
  return JSON.stringify({ metric: s.metric, id: s.id, value: s.value, at: s.at, slot: s.slot, inputs });
}
export const evidence = (s) => sha(Buffer.from(canonical(s), "utf8")).toString("hex");

/** The number a snapshot's inputs give, or why they cannot give one. */
export function recompute(s) {
  const i = s.inputs ?? {};
  if (s.metric === "holders") {
    // The snapshot lists counts, not the accounts: it can only be checked against itself here. `--recount` counts again.
    if (typeof i.aboveZero !== "string" || typeof i.tokenAccounts !== "string") return { problem: "The holders snapshot does not list its counts." };
    if (BigInt(i.aboveZero) > BigInt(i.tokenAccounts)) return { problem: "More holders than accounts." };
    return { value: BigInt(i.aboveZero), partial: "A holders snapshot lists two counts, not the accounts, so the count itself is not recomputed from it." };
  }
  if (s.metric === "volume") {
    if (!Array.isArray(i.fills)) return { problem: "The volume snapshot does not list its fills." };
    let micro = 0n;
    for (const line of i.fills) {
      const [, , kind, qty, price] = line.split(":");
      if ((kind !== "buy" && kind !== "sell") || qty === "null" || price === "null" || qty === undefined || price === undefined) continue;
      const q = BigInt(qty), p = BigInt(price);
      if (q > 0n && p > 0n) micro += (q * p) / DOLLAR;
    }
    return { value: 100n + micro / DOLLAR };
  }
  if (s.metric === "profit") {
    if (!Array.isArray(i.accounts) || !Array.isArray(i.flows)) return { problem: "The trader-result snapshot does not list its accounts and movements." };
    const pos = (x) => (x > 0n ? x : 0n);
    let net = 0n;
    for (const line of i.accounts) net += pos(BigInt(line.split(":")[1]));
    const pools = new Set(Array.isArray(i.poolsExcluded) ? i.poolsExcluded : []);
    for (const line of i.flows) {
      const [, , kind, account, units] = line.split(":");
      if (pools.has(account)) return { problem: `A pool account (${account}) is among the listed movements.` };
      if (kind === "withdraw") net += pos(BigInt(units)); else if (kind === "deposit") net -= pos(BigInt(units)); else return { problem: `An unknown movement kind: ${kind}.` };
    }
    const dollars = net >= 0n ? net / DOLLAR : -((-net + DOLLAR - 1n) / DOLLAR), value = 100_000n + dollars;
    return { value: value > 1n ? value : 1n };
  }
  return { problem: `Unknown metric: ${s.metric}.` };
}

/** How far one post may move a price: at most max(floor(last × bps / 10000), 1), as the program computes it. */
export const room = (lastPrice, bps) => { const share = (lastPrice * bps) / 10_000n; return share > 1n ? share : 1n; };

/** Bytes of the 160-byte terms account: terms and the last post. */
export function readSpec(data) {
  if (data.length !== 160 || data.readUInt32LE(0) !== 0x50534d50) return null;
  const n = (at) => data.readBigUInt64LE(at), hex = (at) => data.subarray(at, at + 32).toString("hex");
  return { id: hex(8), definitionHash: hex(40), unit: n(72), maxMoveBps: n(80), minSlots: n(88), price: n(96), movedSlot: n(104), posts: n(112), value: n(120), evidence: hex(128) };
}

async function rpc(url, method, params) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json();
  if (j.result === undefined) throw new Error(`${method}: ${j.error?.message ?? r.status}`);
  return j.result;
}

async function main() {
  const args = process.argv.slice(2), flag = (name) => { const at = args.indexOf(name); return at < 0 ? null : args[at + 1] ?? ""; };
  const rpcUrl = flag("--rpc"), site = flag("--site"), latest = flag("--latest"), recount = args.includes("--recount");
  const source = args.find((a, n) => !a.startsWith("--") && !["--rpc", "--site", "--latest"].includes(args[n - 1] ?? ""));
  const out = [], say = (mark, text) => out.push(`${mark.padEnd(9)} ${text}`);
  let bad = false, unread = false, text;
  try {
    if (latest) {
      if (!site) throw new Error("--latest needs --site <address of PERC's site>.");
      const j = await (await fetch(`${site.replace(/\/$/, "")}/api/public/v1/metric-readings?metric=${encodeURIComponent(latest)}&limit=1`)).json();
      text = j?.data?.[0]?.snapshot;
      if (typeof text !== "string") throw new Error("The site returned no reading.");
    } else if (!source) {
      console.error("Usage: recompute.mjs <snapshot.json | - | https://…> [--rpc <url>] [--recount]\n       recompute.mjs --latest <holders|volume|profit> --site <url> [--rpc <url>]");
      process.exit(2);
    } else if (/^https?:\/\//.test(source)) text = await (await fetch(source)).text();
    else text = readFileSync(source === "-" ? 0 : source, "utf8");
  } catch (e) { console.error(`COULD NOT READ the snapshot: ${e.message}`); process.exit(2); }

  let s;
  try { s = JSON.parse(text); } catch { console.error("MISMATCH  The snapshot is not JSON."); process.exit(1); }
  const terms = FEEDS[s.metric];
  if (!terms) { console.error(`MISMATCH  Unknown metric: ${s.metric}`); process.exit(1); }
  const hash = evidence(s);
  say("", `${s.metric}, read ${s.at} at slot ${s.slot}`);
  say("", `snapshot SHA-256  ${hash}`);
  if (text.replace(/\n$/, "") !== canonical(s)) say("NOTE", "The file is not in the fixed wording; the hash above is of the fixed wording of the same content.");

  if (feedId(terms) === s.id) say("AGREES", "The snapshot names the feed whose public definition and terms this tool holds.");
  else { bad = true; say("MISMATCH", `The snapshot names feed ${s.id}; the published terms give ${feedId(terms)}.`); }

  const got = recompute(s);
  if (got.problem) { bad = true; say("MISMATCH", got.problem); }
  else if (got.value.toString() === s.value) say("AGREES", `Recomputed from the listed inputs: ${got.value}. The snapshot states ${s.value}.`);
  else { bad = true; say("MISMATCH", `Recomputed from the listed inputs: ${got.value}. The snapshot states ${s.value}.`); }
  if (got.partial) say("NOTE", got.partial);
  if (got.value !== undefined) say("", `as a price: $${(Number(got.value * terms.unit) / 1e6).toFixed(2)} (one unit is $${(Number(terms.unit) / 1e6).toFixed(2)})`);

  if (rpcUrl) {
    try {
      const acc = (await rpc(rpcUrl, "getAccountInfo", [terms.spec, { encoding: "base64", commitment: "finalized" }])).value;
      const spec = acc && acc.owner === PROGRAM ? readSpec(Buffer.from(acc.data[0], "base64")) : null;
      if (!spec) { bad = true; say("MISMATCH", "The feed's terms account is not this program's, or is not a terms account."); }
      else {
        if (spec.id === s.id && spec.unit === terms.unit && spec.maxMoveBps === terms.maxMoveBps && spec.minSlots === terms.minSlots) say("AGREES", "Solana holds the same feed name and terms.");
        else { bad = true; say("MISMATCH", "Solana holds different terms for this feed."); }
        if (spec.posts === 0n) say("NOTE", "Nothing has been posted to this feed yet.");
        else {
          say("", `Solana: value ${spec.value}, price ${spec.price}, ${spec.posts} posts, last moved at slot ${spec.movedSlot}, stored hash ${spec.evidence}`);
          if (spec.price !== spec.value * spec.unit) { bad = true; say("MISMATCH", "The stored price is not value × unit."); }
          if (spec.evidence === hash) say("AGREES", "The hash stored on Solana is this snapshot's.");
          else say("NOTE", "The hash stored on Solana is another snapshot's. The feed stores only the latest post's hash, so an older or newer reading than this one was posted last. Ask the site for it: /api/public/v1/metric-readings?evidence=<hash>.");
          if (got.value !== undefined) {
            if (spec.value === got.value) say("AGREES", "The value on Solana equals the recomputed value.");
            else {
              const steps = room(spec.price, spec.maxMoveBps);
              say("NOTE", `The value on Solana (${spec.value}) is not the recomputed value (${got.value}). A feed moves at most ${steps} millionths of a dollar per post (${Number(spec.maxMoveBps) / 100}% of its price, at least one), no sooner than ${spec.minSlots} slots after its last move, and only when someone posts: it can lag. This is expected and is not a mismatch.`);
            }
          }
        }
      }
      if (recount && s.metric === "holders") {
        const mint = s.inputs.mint; let count = 0, any = false;
        for (const [owner, size] of [["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", [{ dataSize: 165 }]], ["TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", []]]) {
          try {
            const rows = await rpc(rpcUrl, "getProgramAccounts", [owner, { encoding: "base64", commitment: "finalized", dataSlice: { offset: 64, length: 8 }, filters: [...size, { memcmp: { offset: 0, bytes: mint } }] }]);
            any = true;
            for (const r of rows) if (Buffer.from(r.account.data[0], "base64").readBigUInt64LE(0) > 0n) count++;
          } catch (e) { say("UNREAD", `Token accounts under ${owner.slice(0, 6)}… could not be listed: ${e.message}`); unread = true; }
        }
        if (any) say("NOTE", `Counted now from this RPC: ${count} token accounts above zero. The snapshot counted ${s.value} at slot ${s.slot}. The two are different moments, so a small difference is expected; a large one is worth asking about.`);
      }
    } catch (e) { unread = true; say("UNREAD", `Solana could not be read: ${e.message}`); }
  }
  console.log(out.join("\n"));
  console.log(bad ? "\nRESULT: something disagrees." : unread ? "\nRESULT: nothing disagrees, but not everything could be read." : "\nRESULT: everything checked agrees. That the inputs are complete and true is not checked: one key PERC holds writes these numbers.");
  process.exit(bad ? 1 : unread ? 2 : 0);
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) await main();
