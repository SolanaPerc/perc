import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PERC_VAULT_LIVE, PERC_VAULT_LOCKED_SHARES, PERC_VAULT_THEOREMS, percRaiseProblem, percRaiseSettle, percVaultClaim, percVaultDeposit, percVaultMint, percVaultPayout, percVaultWithdraw, type PercVault } from "@/lib/perc-vault";

const U = 1_000_000n;
const must = (r: ReturnType<typeof percVaultDeposit>) => { if (!r.ok) throw new Error(r.error); return r; };

describe("vault shares", () => {
  it("the first deposit locks a few shares for good and needs a minimum", () => {
    const r = must(percVaultDeposit({ shares: 0n, value: 0n }, 100n * U));
    expect(r.vault).toEqual({ shares: 100n * U, value: 100n * U });
    expect(r.shares).toBe(100n * U - PERC_VAULT_LOCKED_SHARES);
    expect(percVaultDeposit({ shares: 0n, value: 0n }, 1n * U).ok).toBe(false);
  });
  it("mints and pays rounded against the person acting", () => {
    const v: PercVault = { shares: 3n, value: 10n };
    expect(percVaultMint(5n, v)).toBe(1n); // 1.5 shares rounds down
    expect(percVaultPayout(1n, v)).toBe(3n); // 3.33 coins rounds down
    expect(percVaultDeposit({ shares: 1n, value: 1_000n }, 5n).ok).toBe(false); // would mint nothing
  });
  it("after the pool gained, a new depositor gets fewer shares and old holders keep the gain", () => {
    let v = must(percVaultDeposit({ shares: 0n, value: 0n }, 100n * U)).vault;
    v = { ...v, value: 150n * U }; // the pool earned 50
    const late = must(percVaultDeposit(v, 150n * U));
    expect(late.shares).toBe(100n * U);
    const out = percVaultWithdraw(late.vault, late.shares);
    expect(out.ok && out.coins).toBe(150n * U);
  });
  it("after the pool lost, everyone shares the loss equally", () => {
    let v = must(percVaultDeposit({ shares: 0n, value: 0n }, 100n * U)).vault;
    v = must(percVaultDeposit(v, 100n * U)).vault;
    v = { ...v, value: 100n * U }; // traders won half
    expect(percVaultPayout(100n * U, v)).toBe(50n * U);
  });
  it("holds the proved properties on many cases: no dilution, no round-trip gain, no gain from splitting", () => {
    let seed = 7n; const next = (m: bigint) => { seed = (seed * 6364136223846793005n + 1442695040888963407n) % (1n << 64n); return (seed >> 11n) % m + 1n; };
    for (let i = 0; i < 400; i++) {
      const v: PercVault = { shares: next(10n ** 12n), value: next(10n ** 12n) }, a = next(10n ** 10n), m = percVaultMint(a, v);
      expect(v.value * (v.shares + m) <= (v.value + a) * v.shares).toBe(true);
      expect(percVaultPayout(m, { shares: v.shares + m, value: v.value + a }) <= a).toBe(true);
      const b = next(v.shares), c = next(v.shares);
      expect(percVaultPayout(b, v) + percVaultPayout(c, v) <= percVaultPayout(b + c, v)).toBe(true);
      const paid = percVaultPayout(b, v);
      expect(v.value * (v.shares - b) <= (v.value - paid) * v.shares).toBe(true);
    }
  });
  it("a queued withdrawal pays the lower value, and the locked shares can never leave", () => {
    expect(percVaultClaim(10n, { shares: 100n, value: 1_000n }, { shares: 100n, value: 800n })).toBe(80n);
    expect(percVaultClaim(10n, { shares: 100n, value: 1_000n }, { shares: 100n, value: 1_500n })).toBe(100n);
    const v = must(percVaultDeposit({ shares: 0n, value: 0n }, 100n * U)).vault;
    expect(percVaultWithdraw(v, v.shares).ok).toBe(false);
    expect(percVaultWithdraw(v, v.shares - PERC_VAULT_LOCKED_SHARES).ok).toBe(true);
  });
  it("is live for the first mainnet vault", () => { expect(PERC_VAULT_LIVE).toBe(true); });
});

describe("Fair Launch", () => {
  const raise = { target: 1_000n * U, cap: 2_000n * U };
  it("under the target everyone is refunded in full", () => {
    const r = percRaiseSettle(raise, [300n * U, 400n * U]);
    expect(r.funded).toBe(false);
    expect(r.rows.map((x) => x.refunded)).toEqual([300n * U, 400n * U]);
    expect(r.rows.every((x) => x.charged === 0n)).toBe(true);
  });
  it("between target and cap everything is accepted", () => {
    const r = percRaiseSettle(raise, [600n * U, 900n * U]);
    expect(r.funded).toBe(true);
    expect(r.rows.map((x) => x.charged)).toEqual([600n * U, 900n * U]);
    expect(r.dust).toBe(0n);
  });
  it("over the cap everyone is charged the same ratio and refunded the rest", () => {
    const r = percRaiseSettle(raise, [1_000n * U, 3_000n * U]);
    expect(r.accepted).toBe(2_000n * U);
    expect(r.rows.map((x) => x.charged)).toEqual([500n * U, 1_500n * U]);
    expect(r.rows.map((x) => x.refunded)).toEqual([500n * U, 1_500n * U]);
  });
  it("rounding never charges more than the cap or more than a commitment; every coin is charged or refunded", () => {
    const r = percRaiseSettle({ target: 10n, cap: 10n }, [7n, 7n, 7n]);
    expect(r.rows.map((x) => x.charged)).toEqual([3n, 3n, 3n]);
    expect(r.dust).toBe(1n);
    for (const x of r.rows) { expect(x.charged <= x.committed).toBe(true); expect(x.charged + x.refunded).toBe(x.committed); }
    expect(r.rows.reduce((n, x) => n + x.charged, 0n) <= 10n).toBe(true);
  });
  it("refuses terms that make no sense, and an empty raise funds nothing", () => {
    expect(percRaiseProblem({ target: 0n, cap: 5n })).toMatch(/target/);
    expect(percRaiseProblem({ target: 10n, cap: 5n })).toMatch(/cap/);
    expect(percRaiseProblem(raise)).toBeNull();
    expect(percRaiseSettle({ target: 0n, cap: 0n }, []).funded).toBe(false);
  });
});

describe("the theorems named on the page", () => {
  it("exist in the Lean source", () => {
    for (const t of PERC_VAULT_THEOREMS) expect(readFileSync(`programs/perc-vault/PercVault/${t.file}`, "utf8")).toMatch(new RegExp(`^theorem ${t.name}\\b`, "m"));
  });
});
