/**
 * Reads every market account of PERC's core program on Solana mainnet and says where each one's price sits against
 * the engine's stale-price band (upstream issue #405, fixed upstream by `ce7c2e34` after the revision PERC deployed).
 *
 * Read-only: no keys, no wallet, nothing sent. It exits non-zero when any market is inside a band, so it can be run
 * on a schedule and a non-zero exit is the alarm.
 *
 *   bun scripts/perc-stale-price/monitor.ts [rpc-url]
 *
 * The result is written to `docs/perc-stale-price-monitor.json`.
 */
import { Connection, PublicKey } from "@solana/web3.js";
import { writeFileSync } from "node:fs";
import { parseMarket } from "../../programs/pumpfolio-perps/client/lean/parsers";
import { MARKET_SIZE } from "../../programs/pumpfolio-perps/client/lean/constants";
import { PERC_MAINNET_GENESIS, PERC_MAINNET_PROGRAMS, PERC_MAINNET_READ_RPC } from "../../src/lib/perc-mainnet";
import { percDollar, percMarketStalePriceRisk, percStalePriceBand } from "../../src/lib/perp-launch";

const rpc = process.argv[2] ?? PERC_MAINNET_READ_RPC;
const conn = new Connection(rpc, "confirmed");
if ((await conn.getGenesisHash()) !== PERC_MAINNET_GENESIS) throw new Error(`REFUSED: ${rpc} is not Solana mainnet.`);

const core = new PublicKey(PERC_MAINNET_PROGRAMS.core.address);
const slot = await conn.getSlot("confirmed");
const accounts = await conn.getProgramAccounts(core, { commitment: "confirmed", filters: [{ dataSize: MARKET_SIZE }] });

type Row = {
  market: string; status: string; markPrice: string; stepBps: string;
  frozenLimit: string; heldLimit: string; risk: "frozen" | "held" | null;
  openInterestLong: string; openInterestShort: string;
};
const rows: Row[] = [];
for (const { pubkey, account } of accounts) {
  let m;
  try { m = parseMarket(account.data as Buffer); } catch { continue; } // not a market account of this program
  const band = percStalePriceBand(m.maxMoveBps);
  rows.push({
    market: pubkey.toBase58(),
    status: m.statusName,
    markPrice: m.markPrice.toString(),
    stepBps: m.maxMoveBps.toString(),
    frozenLimit: band.frozen.toString(),
    heldLimit: band.held.toString(),
    risk: percMarketStalePriceRisk({ price: m.markPrice.toString(), stepBps: Number(m.maxMoveBps) }),
    openInterestLong: m.oiLong.toString(),
    openInterestShort: m.oiShort.toString(),
  });
}
rows.sort((a, b) => (a.risk ? -1 : 1) - (b.risk ? -1 : 1) || a.market.localeCompare(b.market));

const affected = rows.filter((r) => r.risk !== null);
console.log(`slot ${slot} · ${rows.length} market account(s) of ${core.toBase58()}`);
for (const r of rows) {
  const where = r.risk === "frozen" ? "INSIDE THE FROZEN BAND" : r.risk === "held" ? "INSIDE THE HELD BAND" : "above the band";
  console.log(`  ${r.market}  ${r.status}  price ${r.markPrice}  step ${r.stepBps}  frozen below ${percDollar(BigInt(r.frozenLimit))}  held below ${percDollar(BigInt(r.heldLimit))}  -> ${where}`);
}
writeFileSync(new URL("../../docs/perc-stale-price-monitor.json", import.meta.url), `${JSON.stringify({
  checkedAt: new Date().toISOString(), slot, rpc, coreProgram: core.toBase58(),
  defect: "upstream aeyakovenko/percolator-lean#405, fixed upstream by ce7c2e34 after the revision PERC deployed",
  markets: rows, affected: affected.map((r) => r.market),
}, null, 2)}\n`);

if (affected.length > 0) {
  console.log(`\nALARM: ${affected.length} market(s) inside the stale-price band: ${affected.map((r) => r.market).join(", ")}`);
  process.exit(1);
}
console.log(`\nNo market is inside the stale-price band. Result written to docs/perc-stale-price-monitor.json.`);
