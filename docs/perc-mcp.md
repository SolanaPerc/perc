# MCP server

PERC serves a Model Context Protocol endpoint so AI agents can read its public data.

- URL: `https://solanapercolator.com/mcp` (streamable HTTP)
- Access: public, no login. Read-only.
- Source of every answer: the public API (`docs/perc-api.md`). The server imports no database client, key or signing code, and `src/test/perc-mcp.test.ts` fails if it ever does.

## Connect

```sh
# Claude Code
claude mcp add --transport http perc https://solanapercolator.com/mcp
```

```toml
# Codex: ~/.codex/config.toml
[mcp_servers.perc]
url = "https://solanapercolator.com/mcp"
```

Claude desktop or web: Settings → Connectors → Add custom connector, and paste the URL.

## Tools

| Tool | Answers |
| --- | --- |
| `list_markets` | Markets with engine settings, price, feed state and 24-hour trading |
| `get_market` | One market by address |
| `get_market_trades` | Confirmed orders and liquidations, newest first |
| `get_market_positions` | Last saved open positions, pool position and open interest |
| `get_pool` | A market's pool: balance, locked margin, owner deposits, result since launch |
| `get_pool_history` | Hourly pool readings |
| `get_oracle_status` | Price account, source, age and freshness for one market or all |
| `get_market_risk` | Leverage limit, maintenance margin, insurance, open interest, feed state |
| `get_protocol_stats` | Totals per margin coin, project test wallets apart from others |
| `list_coins`, `get_coin` | Coins launched from PERC |
| `get_burn_receipts` | Confirmed PERC burns |
| `get_program_verification` | Engine programs read from Solana now and compared with the published fingerprints |
| `get_lean_proofs` | The proof registry, by kind of evidence |
| `list_research_problems` | Open research problems and disclosure instructions |
| `get_status` | Measurements taken now |
| `check_transaction` | Whether Solana confirmed a signature and which PERC events it holds |

## Example prompts

- Which PERC markets are tradable right now, and how old is each price feed?
- Show the last ten trades of the SOL market margined in PERC.
- Do the engine programs on Solana still match the published fingerprints?
- What has PERC not proved?

## Limits

No tool places an order, prepares a transaction, signs or moves money, and none can see an account, a key or a private record. Amounts are exact decimal text; a null field was not read. USDC and PERC amounts are never added together. Recorded activity includes the project's own test wallets. An agent's summary of these answers is not financial advice.

Unsigned transaction preparation for agents is not offered. If it is ever added, signing stays with the user's own wallet.
