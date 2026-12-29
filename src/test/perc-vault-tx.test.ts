// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";
import { PERC_VAULT_FIRST, PERC_VAULT_PATCHED, PERC_VAULT_PROGRAM, PERC_VAULT_PROGRAM_BYTES, PERC_VAULT_PROGRAM_SHA256, PERC_VAULT_DEAD_SHARES, PERC_VAULT_RECEIPT_SIZE, PERC_VAULT_SIZE, percReadVault, percReadVaultReceipt, percVaultAuthority, percVaultBindRules, percVaultCancel, percVaultCoinsFor, percVaultDeposit, percVaultInit, percVaultRequest, percVaultSettle, percVaultSharesFor, percVaultTermsProblem, percVaultWithdraw } from "@/lib/perc-vault-tx";
import { percVaultDeposit as modelDeposit, percVaultPayout, PERC_VAULT_FIRST_MARKET, PERC_VAULT_LIVE, PERC_VAULT_LOCKED_SHARES } from "@/lib/perc-vault";
import { percVault as percDexVault } from "@/lib/perp-launch-tx";
import { PERC_PROGRAM } from "@/lib/perp-launch";
import { PERC_MATCHER } from "@/lib/perp-trade";

const k = () => Keypair.generate().publicKey, P = k(), vault = k(), payer = k(), dex = k(), pool = k(), fee = k(), coin = k(), receipt = k(), who = k(), tok = k(), rules = k(), market = k(), feed = k();
const terms = { lockupSlots: 0n, depositCap: 0n, minDeposit: 10_000_000n, withdrawDelaySlots: 20n, markets: [1n] };
const flags = (ix: { keys: { isSigner: boolean; isWritable: boolean }[] }) => ix.keys.map((m) => `${m.isWritable ? "w" : "r"}${m.isSigner ? "s" : ""}`).join(" ");
const common = { vault, receipt, dex, pool, coin };

describe("vault transactions, as the vault program reads them", () => {
  it("init: op 0, bump, market count, terms, markets, then the withdrawal wait; eight accounts", () => {
    const ix = percVaultInit(P, { vault, payer, dex, pool, feeAccount: fee, terms }), [authority, bump] = percVaultAuthority(P, vault), d = ix.data;
    expect(d.length).toBe(28 + 8 + 8);
    expect([d[0], d[1], d[2]]).toEqual([0, bump, 1]);
    expect([d.readBigUInt64LE(4), d.readBigUInt64LE(12), d.readBigUInt64LE(20), d.readBigUInt64LE(28), d.readBigUInt64LE(36)]).toEqual([0n, 0n, 10_000_000n, 1n, 20n]);
    expect(ix.keys.map((m) => m.pubkey.toBase58())).toEqual([vault, payer, dex, pool, authority, fee, new PublicKey(PERC_PROGRAM), new PublicKey(PERC_MATCHER)].map((x) => x.toBase58()));
    expect(flags(ix)).toBe("ws r w w r r r r");
    // The authority is a program address: no wallet can sign for it.
    expect(PublicKey.isOnCurve(authority.toBytes())).toBe(false);
  });
  it("refuses terms the program would refuse", () => {
    expect(percVaultTermsProblem(terms)).toBeNull();
    expect(percVaultTermsProblem({ ...terms, markets: [] })).toMatch(/one to eight/);
    expect(percVaultTermsProblem({ ...terms, minDeposit: 999_999n })).toMatch(/at least one coin/);
    expect(percVaultTermsProblem({ ...terms, withdrawDelaySlots: 1_512_001n })).toMatch(/week/);
    expect(percVaultTermsProblem({ ...terms, lockupSlots: 216_001n })).toMatch(/day/);
    expect(percVaultTermsProblem({ ...terms, depositCap: 5_000_000n })).toMatch(/limit/);
    expect(() => percVaultInit(P, { vault, payer, dex, pool, feeAccount: fee, terms: { ...terms, markets: [] } })).toThrow();
  });
  it("bind rules: op 1, the vault signs, six accounts", () => {
    const ix = percVaultBindRules(P, { vault, payer, pool, rules });
    expect([...ix.data]).toEqual([1]); expect(flags(ix)).toBe("ws r w r r r"); expect(ix.keys[5]!.pubkey.equals(rules)).toBe(true);
  });
  it("deposit: op 2 and the amount; a fresh receipt signs; an open vault adds markets, rules, feeds", () => {
    const flat = percVaultDeposit(P, { ...common, depositor: who, from: tok, units: 5n, firstForReceipt: true, open: null });
    expect([...flat.data]).toEqual([2, 5, 0, 0, 0, 0, 0, 0, 0]); expect(flags(flat)).toBe("w ws rs w w w r w r r");
    expect(flat.keys[7]!.pubkey.equals(percDexVault(dex)[0])).toBe(true);
    const open = percVaultDeposit(P, { ...common, depositor: who, from: tok, units: 5n, minShares: 4n, firstForReceipt: false, open: { markets: [market], rules, feeds: [feed] } });
    expect(open.data.length).toBe(17); expect(open.data.readBigUInt64LE(9)).toBe(4n);
    expect(open.keys.length).toBe(13); expect(open.keys[1]!.isSigner).toBe(false);
    expect(open.keys.slice(10).map((m) => m.pubkey.toBase58())).toEqual([market, rules, feed].map((x) => x.toBase58()));
    expect(() => percVaultDeposit(P, { ...common, depositor: who, from: tok, units: 0n, firstForReceipt: true, open: null })).toThrow();
  });
  it("withdraw signs as the owner; a stranger's settlement does not sign for them", () => {
    const wd = percVaultWithdraw(P, { ...common, owner: who, to: tok, shares: 7n, open: null }), settle = percVaultSettle(P, { ...common, owner: who, to: tok, open: null });
    expect([...wd.data]).toEqual([3, 7, 0, 0, 0, 0, 0, 0, 0]); expect(flags(wd)).toBe("w w ws w w w r r w r r");
    expect(wd.keys[6]!.pubkey.equals(percVaultAuthority(P, vault)[0])).toBe(true);
    expect([...settle.data]).toEqual([9]); expect(flags(settle)).toBe("w w w w w w r r w r r");
  });
  it("request and cancel", () => {
    const rq = percVaultRequest(P, { vault, receipt, owner: who, pool, shares: 3n, markets: [market] });
    expect([...rq.data]).toEqual([5, 3, 0, 0, 0, 0, 0, 0, 0]); expect(flags(rq)).toBe("w w rs r r r");
    const c = percVaultCancel(P, { vault, receipt, owner: who });
    expect([...c.data]).toEqual([6]); expect(flags(c)).toBe("w w rs");
  });
  it("reads a vault and a receipt, and nothing else", () => {
    const v = Buffer.alloc(PERC_VAULT_SIZE); v.writeUInt32LE(0x544c5650, 0); v.writeUInt8(1, 5); dex.toBuffer().copy(v, 40); pool.toBuffer().copy(v, 72);
    v.writeBigUInt64LE(900n, 152); v.writeBigUInt64LE(10n, 160); v.writeBigUInt64LE(1n, 200); v.writeBigUInt64LE(20n, 264); v.writeBigUInt64LE(7n, 296);
    expect(percReadVault(v)).toMatchObject({ dex: dex.toBase58(), pool: pool.toBase58(), totalShares: 900n, minDeposit: 10n, withdrawDelaySlots: 20n, pendingShares: 7n, markets: [1n] });
    expect(percReadVault(Buffer.alloc(PERC_VAULT_SIZE))).toBeNull(); expect(percReadVault(v.subarray(1))).toBeNull(); expect(percReadVault(null)).toBeNull();
    const r = Buffer.alloc(PERC_VAULT_RECEIPT_SIZE); r.writeUInt32LE(0x524c5650, 0); vault.toBuffer().copy(r, 8); who.toBuffer().copy(r, 40); r.writeBigUInt64LE(5n, 72); r.writeBigUInt64LE(2n, 88); r.writeBigUInt64LE(99n, 96); r.writeBigUInt64LE(4n, 120);
    expect(percReadVaultReceipt(r)).toEqual({ vault: vault.toBase58(), owner: who.toBase58(), shares: 5n, lastDepositSlot: 0n, pendingShares: 2n, unlockSlot: 99n, capPayout: 4n });
    expect(percReadVaultReceipt(Buffer.alloc(PERC_VAULT_RECEIPT_SIZE))).toBeNull();
  });
  it("names the deployed program without calling the vault live", () => {
    expect(new PublicKey(PERC_VAULT_PROGRAM).toBase58()).toBe("37e2nhoxrzRPFysHd7F3kTva1k1BHu9u1GUQeUHDSmTp");
    expect(PERC_VAULT_PROGRAM_SHA256).toMatch(/^abffc019[0-9a-f]{56}$/); expect(PERC_VAULT_PROGRAM_BYTES).toBe(69_120);
    expect(PERC_VAULT_LIVE).toBe(false);
    expect(PERC_VAULT_PATCHED.program).toBe("56znbX2QbED7GoPYDRjw7Y8RGPnBGoVTEzYtCKjZ51h7"); expect(PERC_VAULT_PATCHED.bytes).toBe(74_192);
    expect(PERC_VAULT_FIRST.market).toBe(PERC_VAULT_FIRST_MARKET); expect(PERC_VAULT_FIRST.program).toBe(PERC_VAULT_PATCHED.program);
  });
  it("prices shares as PERC's proved rules do", () => {
    expect(PERC_VAULT_DEAD_SHARES).toBe(PERC_VAULT_LOCKED_SHARES);
    expect(percVaultSharesFor(600_000_000n, 0n, 0n)).toBe(599_999_000n);
    const first = modelDeposit({ shares: 0n, value: 0n }, 600_000_000n); expect(first.ok && first.shares).toBe(599_999_000n);
    // Figures from the private-chain run: 100 coins into a vault worth 900.758795 behind 900,000,000 shares.
    expect(percVaultSharesFor(100_000_000n, 900_000_000n, 900_758_795n)).toBe(99_915_760n);
    for (const [s, t, v] of [[599_999_000n, 999_915_760n, 1_000_758_795n], [1n, 3n, 2n], [0n, 5n, 9n]] as const) expect(percVaultCoinsFor(s, t, v)).toBe(percVaultPayout(s, { shares: t, value: v }));
    expect(percVaultCoinsFor(5n, 0n, 9n)).toBe(0n); expect(percVaultSharesFor(5n, 10n, 0n)).toBe(0n);
  });

  it("keeps a shared vault away from markets near the engine's stale-price band", async () => {
    const { percVaultMarketProblem, PERC_VAULT_BAND_MARGIN } = await import("@/lib/perc-vault-tx");
    expect(PERC_VAULT_BAND_MARGIN).toBe(10n);
    // At a step of 100 (10x), the band reaches 200 units ($0.0002); a vault needs ten times that.
    expect(percVaultMarketProblem(1_999n, 100n)).not.toBeNull();
    expect(percVaultMarketProblem(2_000n, 100n)).toBeNull();
    expect(percVaultMarketProblem(59_000_000n, 50n)).toBeNull();
    expect(percVaultMarketProblem(0n, 100n)).not.toBeNull();
    expect(percVaultMarketProblem(59_000_000n, 0n)).not.toBeNull();
  });
  it("reads the patched vault's longer account and builds its pool pause and reopen", async () => {
    const V = await import("@/lib/perc-vault-tx"), { PublicKey: K } = await import("@solana/web3.js");
    const program = new K(V.PERC_VAULT_PROGRAM), vault = new K(new Uint8Array(32).fill(3)), pool = new K(new Uint8Array(32).fill(4)), rules = new K(new Uint8Array(32).fill(5));
    const v = Buffer.alloc(V.PERC_VAULT_PATCHED.size); v.writeUInt32LE(0x544c5650, 0); v.writeUInt8(1, 5); v.writeBigUInt64LE(77n, 296); v.writeBigUInt64LE(42n, 312);
    expect(V.percReadVault(v)!.pendingShares).toBe(77n); expect(V.percReadVault(v)!.armedShares).toBe(42n);
    const old = Buffer.alloc(V.PERC_VAULT_SIZE); old.writeUInt32LE(0x544c5650, 0); old.writeUInt8(1, 5);
    expect(V.percReadVault(old)!.armedShares).toBeNull();
    expect(V.percReadVault(Buffer.alloc(312))).toBeNull();
    const pause = V.percVaultPausePool(program, { vault, pool, rules }), reopen = V.percVaultReopenPool(program, { vault, pool, rules });
    expect([...pause.data]).toEqual([7]); expect([...reopen.data]).toEqual([8]);
    expect(pause.keys.map((k) => k.isSigner)).toEqual([false, false, false, false, false]);
    expect(pause.keys.map((k) => k.isWritable)).toEqual([true, false, false, false, true]);
    expect(reopen.keys.map((k) => k.isWritable)).toEqual([false, false, false, false, true]);
    expect(pause.keys[2]!.pubkey.equals(V.percVaultAuthority(program, vault)[0])).toBe(true);
  });
});
