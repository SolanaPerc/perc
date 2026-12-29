import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PERC_VAULT_POOLS, percPoolAccess, percPoolOwnership } from "@/lib/perc-pool-owner";
import { PERC_VAULT_FIRST } from "@/lib/perc-vault-tx";
import { PERC_VAULT_FIRST_MARKET } from "@/lib/perc-vault";

const V = PERC_VAULT_POOLS[0], LAUNCHER = "Launcher1111111111111111111111111111111111";
const vaultMarket = { market: V.market, launcher: LAUNCHER, pool: { account: V.pool } };
const ownMarket = { market: "Market11111111111111111111111111111111111", launcher: LAUNCHER, pool: { account: "Pool1111111111111111111111111111111111111" } };

describe("who owns a pool", () => {
  it("the vault list is the builders' record of the first vault", () => {
    expect({ vault: V.vault, address: V.address, market: V.market, pool: V.pool }).toEqual({ vault: PERC_VAULT_FIRST.vault, address: PERC_VAULT_FIRST.address, market: PERC_VAULT_FIRST.market, pool: PERC_VAULT_FIRST.pool });
    expect(V.market).toBe(PERC_VAULT_FIRST_MARKET);
  });
  it("a listed vault's pool is a shared-vault pool, confirmed only by Solana's owner", () => {
    expect(percPoolOwnership(vaultMarket)).toEqual({ kind: "vault", owner: V.address, vault: V.vault, open: V.open, confirmed: false });
    expect(percPoolOwnership(vaultMarket, V.address)).toMatchObject({ kind: "vault", confirmed: true });
  });
  it("any other pool is the launcher's, confirmed only by Solana's owner", () => {
    expect(percPoolOwnership(ownMarket)).toEqual({ kind: "launcher", owner: LAUNCHER, confirmed: false });
    expect(percPoolOwnership(ownMarket, LAUNCHER)).toEqual({ kind: "launcher", owner: LAUNCHER, confirmed: true });
  });
  it("says nothing when Solana and the records disagree", () => {
    expect(percPoolOwnership(vaultMarket, LAUNCHER).kind).toBe("unknown");
    expect(percPoolOwnership(ownMarket, V.address).kind).toBe("unknown");
    expect(percPoolOwnership(ownMarket, "Someone1111111111111111111111111111111111").kind).toBe("unknown");
  });
  it("a vault's market with another pool, or a vault's pool on another market, is not called a vault", () => {
    expect(percPoolOwnership({ ...vaultMarket, pool: { account: ownMarket.pool.account } }).kind).toBe("unknown");
    expect(percPoolOwnership({ ...ownMarket, pool: { account: V.pool } }).kind).toBe("unknown");
  });
  it("never reads a ticker or a name", () => {
    const named = { ...ownMarket, symbol: "SOL", name: "Shared vault SOL" } as typeof ownMarket;
    expect(percPoolOwnership(named).kind).toBe("launcher");
    const src = readFileSync("src/lib/perc-pool-owner.ts", "utf8");
    expect(src).not.toMatch(/\.symbol|\.name\b|ticker\s*[=!]==/);
  });
  it("no market means no owner", () => expect(percPoolOwnership({ ...ownMarket, pool: null }).kind).toBe("unknown"));
  it("offers a deposit only where the record allows one", () => {
    expect(percPoolAccess(percPoolOwnership(vaultMarket, V.address), null).manage).toBe("vault");
    expect(percPoolAccess(percPoolOwnership(ownMarket, LAUNCHER), LAUNCHER)).toMatchObject({ label: "Your pool", manage: "market" });
    expect(percPoolAccess(percPoolOwnership(ownMarket, LAUNCHER), "Other").manage).toBeNull();
    expect(percPoolAccess(percPoolOwnership(ownMarket, V.address), LAUNCHER).manage).toBeNull();
    expect(percPoolAccess({ kind: "vault", owner: V.address, vault: V.vault, open: false, confirmed: true }, null).deposit).toMatch(/No deposits/);
  });
});
