// Computes PERC's three metric values now, from the data their definitions name, and prints each with the snapshot
// it was computed from and that snapshot's SHA-256. Read-only: it holds no key, signs nothing and sends nothing.
// This script posts nothing. The metric-feed program is on mainnet; posting is done by the hosted poster, not here.
//
//   bun scripts/perc-metric/collect.ts [out.json]
//
// Needs HELIUS_API_KEY (holder count, trader balances) and the project's database connection (PG* variables) for
// the recorded fills and cash movements.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { PublicKey } from "@solana/web3.js";
import * as X from "../../src/lib/perc-metric";
import { percReadPortfolio } from "../../src/lib/perp-trade";

const PERC_MINT = "2egvfkeDNvEShcRkRCyWitcm7eR5pRxJaarHyyXRperc", USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const raw = (process.env["HELIUS_API_KEY"] ?? "").trim(), key = /api-key=([^&\s]+)/.exec(raw)?.[1] ?? raw;
if (!key) throw new Error("HELIUS_API_KEY is not set.");
const RPC = `https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(key)}`;
async function rpc<T>(method: string, params: unknown): Promise<T> {
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = (await r.json()) as { result?: T; error?: { message: string } };
  if (j.result === undefined) throw new Error(`${method}: ${j.error?.message ?? r.status}`);
  return j.result;
}
const sql = (q: string): string[][] => execFileSync("psql", ["-At", "-F", "\t", "-c", q], { encoding: "utf8" }).split("\n").filter(Boolean).map((l) => l.split("\t"));
const at = new Date().toISOString(), slot = String(await rpc<number>("getSlot", [{ commitment: "finalized" }]));
const out: { metric: string; name: string; value: string; priceUsd: string; evidence: string; snapshot: X.PercMetricSnapshot }[] = [];
function add(key: X.PercMetricKey, value: bigint, inputs: Record<string, string | string[]>) {
  const t = X.percMetric(key)!, snapshot: X.PercMetricSnapshot = { metric: key, id: X.percMetricHex(X.percMetricId(t)), value: value.toString(), at, slot, inputs };
  out.push({ metric: key, name: t.name, value: value.toString(), priceUsd: (Number(value * t.unit) / 1e6).toFixed(2), evidence: X.percMetricHex(X.percMetricEvidence(snapshot)), snapshot });
}

// Holders: every token account of the mint, from one paged reading.
{
  const balances: bigint[] = []; let cursor: string | undefined, pages = 0;
  for (;;) {
    const page = await rpc<{ token_accounts: { amount: number | string }[]; cursor?: string }>("getTokenAccounts", { mint: PERC_MINT, limit: 1000, ...(cursor ? { cursor } : {}) });
    for (const a of page.token_accounts) balances.push(BigInt(a.amount)); pages++;
    if (!page.cursor || page.token_accounts.length === 0) break; cursor = page.cursor;
    if (pages > 500) throw new Error("More token accounts than this reading is built for.");
  }
  add("holders", X.percHoldersValue(balances), { mint: PERC_MINT, tokenAccounts: String(balances.length), aboveZero: String(balances.filter((b) => b > 0n).length), source: "Helius getTokenAccounts, every page" });
}
// The USDC-margined markets PERC lists on mainnet.
const markets = sql(`select market, dex, lp_portfolio from perp_markets where network = 'mainnet' and coin = '${USDC}' order by market`);
const list = (xs: string[]) => xs.map((x) => `'${x.replace(/[^1-9A-HJ-NP-Za-km-z]/g, "")}'`).join(",") || "''";
// Volume: confirmed buys and sells of the last 24 hours.
{
  const fills = sql(`select signature, idx, kind, qty, price from perc_activity where network = 'mainnet' and market in (${list(markets.map((m) => m[0]!))}) and kind in ('buy','sell') and at > now() - interval '24 hours' order by signature, idx`);
  add("volume", X.percVolumeValue(fills.map((f) => ({ kind: f[2]!, qty: f[3] ? BigInt(f[3]) : null, price: f[4] ? BigInt(f[4]) : null }))), { markets: markets.map((m) => m[0]!), fills: fills.map((f) => `${f[0]}:${f[1]}:${f[2]}:${f[3]}:${f[4]}`), window: "24 hours before the reading" });
}
// Trader result: free balances now, plus withdrawals, minus deposits; pool accounts excluded.
{
  const pools = new Set(markets.map((m) => m[2]!));
  const flows = sql(`select signature, idx, kind, account, units from perc_cash_flows where network = 'mainnet' and dex in (${list(markets.map((m) => m[1]!))}) and coin = '${USDC}' and kind in ('deposit','withdraw') and units is not null order by signature, idx`).filter((f) => !pools.has(f[3]!));
  const accounts = [...new Set(flows.map((f) => f[3]!))].sort(), balances: bigint[] = [];
  for (let i = 0; i < accounts.length; i += 100) {
    const got = await rpc<{ value: ({ data: [string, string] } | null)[] }>("getMultipleAccounts", [accounts.slice(i, i + 100).map((a) => new PublicKey(a).toBase58()), { encoding: "base64", commitment: "finalized" }]);
    for (const a of got.value) balances.push(a ? percReadPortfolio(new Uint8Array(Buffer.from(a.data[0], "base64")))?.capital ?? 0n : 0n);
  }
  const of = (kind: string) => flows.filter((f) => f[2] === kind).map((f) => BigInt(f[4]!));
  add("profit", X.percProfitValue({ balances, deposits: of("deposit"), withdrawals: of("withdraw") }), { accounts: accounts.map((a, i) => `${a}:${balances[i]}`), flows: flows.map((f) => `${f[0]}:${f[1]}:${f[2]}:${f[3]}:${f[4]}`), poolsExcluded: [...pools].sort() });
}
for (const o of out) console.log(`${o.name}: ${o.value}  (feed price $${o.priceUsd})  snapshot sha256 ${o.evidence}`);
const file = process.argv[2]; if (file) writeFileSync(file, JSON.stringify({ at, slot, posted: false, note: "Computed only. This script posts nothing.", metrics: out }, null, 1) + "\n");
