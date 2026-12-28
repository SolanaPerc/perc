/**
 * The tools PERC's MCP server offers to AI agents, as plain data. Pure. The server registers exactly this list and the
 * developer page prints it, so the docs cannot name a tool that does not exist. Every tool is read-only: it asks the
 * public API or reads the proof registry. None signs, sends, prepares a transaction or sees a private record.
 */
export const PERC_MCP_PATH = "/mcp";
export const PERC_MCP_VERSION = "0.1.0";
export const PERC_MCP_TOOLS = [
  { name: "list_markets", title: "List markets", about: "PERC perpetual markets confirmed on Solana, with engine settings, price, feed state and 24-hour trading. Filter by text, margin coin (USDC or PERC) or tradable." },
  { name: "get_market", title: "Get one market", about: "A single market by its Solana address." },
  { name: "get_market_trades", title: "Market trades", about: "Confirmed orders and liquidations of one market, newest first. marketPrice is the price the order was sent at, not its exact fill." },
  { name: "get_market_positions", title: "Open positions", about: "The last saved reading of a market's open positions, pool position and open interest, with the time it was read." },
  { name: "get_pool", title: "Get a market's pool", about: "A market's pool: balance, locked margin, owner deposits and result since launch. Pools belong to their launcher; no yield is published." },
  { name: "get_pool_history", title: "Pool history", about: "A pool's balance as read about once an hour. A balance change is not a yield: it includes the owner's deposits and withdrawals." },
  { name: "get_oracle_status", title: "Price feed status", about: "For one market or all of them: the price account, its source, its age and whether it is fresh enough to trade." },
  { name: "get_market_risk", title: "Market risk reading", about: "One market's leverage limit, maintenance margin, price step, insurance, open interest per side, pool position and feed state, as read from Solana." },
  { name: "get_protocol_stats", title: "Protocol totals", about: "Whole-record totals per margin coin, split between the project's own test wallets and all other wallets. USDC and PERC are never added together." },
  { name: "list_coins", title: "List launched coins", about: "Coins launched from PERC and confirmed on Solana, newest first." },
  { name: "get_coin", title: "Get one coin", about: "One launched coin by its mint address." },
  { name: "get_burn_receipts", title: "PERC burns", about: "Confirmed PERC burns by the site's burn runners: the total and the newest receipts with their Solana links." },
  { name: "get_program_verification", title: "Engine program check", about: "Reads the three engine programs from Solana now, hashes their bytes and compares them with the published fingerprints. A match is not a source build." },
  { name: "get_lean_proofs", title: "Proof registry", about: "PERC's claims sorted by kind of evidence (deployed bytes, Lean theorems, tested behaviour, assumptions, in development), with links, assumptions and limits." },
  { name: "list_research_problems", title: "Open research problems", about: "Open questions for researchers and how to report a vulnerability. No funded bounty exists and none is advertised." },
  { name: "get_status", title: "Protocol status", about: "Measurements taken now: Solana and database reachability, liquidation runner checks, feed freshness and recorded failed checks." },
  { name: "check_transaction", title: "Check a transaction", about: "Whether Solana confirmed a transaction signature, whether it failed, and which PERC market events it holds." },
] as const;
export type PercMcpToolName = (typeof PERC_MCP_TOOLS)[number]["name"];
export const percMcpTool = (name: PercMcpToolName) => PERC_MCP_TOOLS.find((t) => t.name === name)!;
export const PERC_MCP_INSTRUCTIONS = "Read-only tools for PERC, perpetual markets on Solana built on the open Percolator engine and margined in PERC or USDC. Amounts are exact decimal text with six decimals; a null field was not read and must not be treated as zero. Never add USDC and PERC amounts together. Recorded activity includes the project's own test wallets. Nothing here can place an order, sign or move money, and no answer is financial advice. PERC is independent and not endorsed by the engine's author.";
