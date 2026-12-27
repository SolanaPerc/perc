/** Mainnet preparation only. No wallet, signing, simulation, sends or change to PERC's devnet configuration. */
export const PERC_MAINNET_READ_RPC = "https://api.mainnet-beta.solana.com";
export const PERC_MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";

const READ_METHODS = new Set(["getGenesisHash", "getAccountInfo"]);

/** Unsupported operations fail before fetch; the destination cannot be supplied by a caller. */
export async function percMainnetRead(method: string, params: unknown[] = [], transport: typeof fetch = fetch): Promise<unknown> {
  if (!READ_METHODS.has(method)) throw new Error(`Read-only preflight refuses ${method}.`);
  const response = await transport(PERC_MAINNET_READ_RPC, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Mainnet read failed: HTTP ${response.status}.`);
  const body = await response.json() as { result?: unknown; error?: unknown };
  if (body.error !== undefined || body.result === undefined) throw new Error(`Mainnet read failed: ${JSON.stringify(body.error)}.`);
  return body.result;
}

export function requirePercMainnet(genesis: unknown): void {
  if (genesis !== PERC_MAINNET_GENESIS) throw new Error("The read service is not Solana mainnet.");
}

export const PERC_MAINNET_GATES = {
  deployment: "Verified mainnet Core, adapter and matcher deployment, source/build correspondence and reviewed upgrade authority",
  collateral: "Approved real collateral, token-authority checks and reviewed pool, insurance and bad-debt funding",
  oracle: "Verified mainnet BTC/ETH/SOL feed addresses, owners, freshness and confidence limits",
  lifecycle: "Full public-devnet lifecycle and adversarial replay tests, including liquidation and recovery",
  operations: "Operated liquidation, price refresh, monitoring, incident response and tested funding policy",
  audit: "Independent security and economic review covering the deployed versions",
  approval: "Owner's separate explicit approval of deployment and real-fund operation",
} as const;
export type PercMainnetGate = keyof typeof PERC_MAINNET_GATES;

/** Absence of evidence is a blocker. This assessment is NOT an execution permission or a network switch. */
export function percMainnetBlockers(evidence: Partial<Record<PercMainnetGate, boolean>>): string[] {
  return (Object.keys(PERC_MAINNET_GATES) as PercMainnetGate[])
    .filter((gate) => evidence[gate] !== true)
    .map((gate) => PERC_MAINNET_GATES[gate]);
}
/**
 * The engine on Solana mainnet, deployed 27 Dec 2026 from the sealed deploy wallet (scripts/perc-mainnet): the same
 * bytes as the devnet programs, at new addresses, with no upgrade authority. `elf` is the sha256 of the program bytes.
 * The engine only accepts a 6-decimal margin coin, so mainnet markets are margined in USDC, never in SOL itself.
 */
export const PERC_MAINNET_DEPLOYER = "7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB";
export const PERC_MAINNET_PROGRAMS = {
  core: { address: "CD8iXoY6WgHvmmeULEcu1KdecKsEGucxD7YfkGEEnG4H", elf: "a79323f143268571169ff496118d9e8149e0eb942297a40779e5280d0d947e26" },
  adapter: { address: "5iwrujMGjp2v1JvYuAnEmEn29BZaaN16E2qN63zSHLFV", elf: "2b4c1e5a6cffe48634e00213b1ff4a4a5c15350a540b7c4b0dc0b957beba4182" },
  matcher: { address: "7DeXwEVJwoVtzq2A3ZYBH986NnUhjFX8QaDwoGcAfkrg", elf: "763e3465f58fa70bfe94f40ab688420fdfd240a9e89bbb52ea3fa634757990bc" },
} as const;
export const PERC_MAINNET_USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
