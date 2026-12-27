// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { PERC_MAINNET_GATES, PERC_MAINNET_GENESIS, PERC_MAINNET_READ_RPC, percMainnetBlockers, percMainnetRead, requirePercMainnet, type PercMainnetGate } from "@/lib/perc-mainnet";
import { PERC_NETWORK, PERC_RPC } from "@/lib/perp-launch";

describe("mainnet preparation is read-only and fails closed", () => {
  it("refuses every transaction operation before calling the network", async () => {
    const transport = vi.fn<typeof fetch>();
    for (const method of ["sendTransaction", "simulateTransaction", "requestAirdrop", "getLatestBlockhash", "unknown"]) {
      await expect(percMainnetRead(method, [], transport)).rejects.toThrow("Read-only preflight refuses");
    }
    expect(transport).not.toHaveBeenCalled();
  });
  it("requires mainnet identity for the read-only inspection", () => {
    expect(() => requirePercMainnet(PERC_MAINNET_GENESIS)).not.toThrow();
    for (const genesis of ["devnet", null, "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG"]) {
      expect(() => requirePercMainnet(genesis)).toThrow("not Solana mainnet");
    }
  });
  it("permits reads only at the fixed public service", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ result: PERC_MAINNET_GENESIS })));
    expect(await percMainnetRead("getGenesisHash", [], transport)).toBe(PERC_MAINNET_GENESIS);
    expect(transport.mock.calls[0]?.[0]).toBe(PERC_MAINNET_READ_RPC);
  });
  it("does not disguise provider failures as a passed inspection", async () => {
    await expect(percMainnetRead("getAccountInfo", [], vi.fn<typeof fetch>().mockResolvedValue(new Response("unavailable", { status: 503 })))).rejects.toThrow("HTTP 503");
    await expect(percMainnetRead("getAccountInfo", [], vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ error: { code: -1 } }))))).rejects.toThrow("Mainnet read failed");
  });
  const gates = Object.keys(PERC_MAINNET_GATES) as PercMainnetGate[];
  const complete = Object.fromEntries(gates.map((gate) => [gate, true])) as Record<PercMainnetGate, boolean>;
  for (const gate of gates) it(`requires separate evidence for ${gate}`, () => {
    expect(percMainnetBlockers({ ...complete, [gate]: false })).toEqual([PERC_MAINNET_GATES[gate]]);
    const missing = { ...complete }; delete (missing as Partial<typeof complete>)[gate];
    expect(percMainnetBlockers(missing)).toEqual([PERC_MAINNET_GATES[gate]]);
  });
  it("the readiness checklist only reports: it lists every missing gate and switches nothing", () => {
    expect(percMainnetBlockers(complete)).toEqual([]);
    expect(percMainnetBlockers({})).toHaveLength(7);
  });
  it("the owner's switch puts launch and trading on the deployed mainnet programs, margined in USDC, through the site's relay", async () => {
    const { PERC_NET, PERC_NETS } = await import("@/lib/perp-network");
    const { PERC_MAINNET_PROGRAMS, PERC_MAINNET_USDC } = await import("@/lib/perc-mainnet");
    expect(PERC_NET.id).toBe("mainnet");
    expect(PERC_NETWORK).toBe("Solana mainnet");
    expect(PERC_RPC).toBe("/api/perc-rpc");
    expect([PERC_NET.program, PERC_NET.adapter, PERC_NET.matcher]).toEqual([PERC_MAINNET_PROGRAMS.core.address, PERC_MAINNET_PROGRAMS.adapter.address, PERC_MAINNET_PROGRAMS.matcher.address]);
    expect(PERC_NET.coin).toBe(PERC_MAINNET_USDC);
    // devnet keeps its own programs and the worthless test coin
    expect(PERC_NETS.devnet.program).toBe("6VQXXxrRcVPQbGTkY9qckiauKU2bAGcndA9ev97bLwrM");
    expect(PERC_NETS.devnet.coin).not.toBe(PERC_MAINNET_USDC);
  });
  it("a pool puts a tenth more behind the market as buffer and a tenth as insurance, and is never under 100 coins", async () => {
    const { percPoolParts } = await import("@/lib/perp-network");
    expect(percPoolParts(1_000_000_000n)).toEqual({ deposit: 1_000_000_000n, buffer: 100_000_000n, insurance: 100_000_000n, total: 1_200_000_000n });
    expect(() => percPoolParts(99_000_000n)).toThrow();
  });
  it("paying in SOL accepts only the swap that was asked for: this much SOL into USDC at the agreed slippage", async () => {
    const { PERC_SOL_MINT, percParseSol, percSwapRead } = await import("@/lib/perp-network");
    const { PERC_MAINNET_USDC: usdc } = await import("@/lib/perc-mainnet");
    const quote = { inputMint: PERC_SOL_MINT, outputMint: usdc, inAmount: "100000000", outAmount: "6058765", otherAmountThreshold: "6028472", swapMode: "ExactIn", slippageBps: 50 };
    expect(percSwapRead(quote, 100_000_000n, usdc)).toEqual({ ok: true, expected: 6_058_765n, atLeast: 6_028_472n });
    expect(percSwapRead({ ...quote, outputMint: PERC_SOL_MINT }, 100_000_000n, usdc).ok).toBe(false);
    expect(percSwapRead({ ...quote, inAmount: "200000000" }, 100_000_000n, usdc).ok).toBe(false);
    expect(percSwapRead({ ...quote, slippageBps: 500 }, 100_000_000n, usdc).ok).toBe(false);
    expect(percSwapRead({ ...quote, otherAmountThreshold: "3000000" }, 100_000_000n, usdc).ok).toBe(false);
    expect(percSwapRead(null, 100_000_000n, usdc).ok).toBe(false);
    expect(percParseSol("0.1")).toBe(100_000_000n); expect(percParseSol("0")).toBeNull(); expect(percParseSol("1e3")).toBeNull();
  });
});