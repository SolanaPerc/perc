// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";
import fixture from "./fixtures/perp-trade-accounts.json";
import { PERC_KEEPER_MIN_LAMPORTS, percKeeperProblem, percKeeperTargets, percSignatureText, percTakeoverProblem, percTakeoverSizes } from "@/lib/perp-keeper";
import { percHolder } from "@/lib/perp-launch-tx";
import { PERC_TEST_COIN } from "@/lib/perp-trade";
import { percLiquidateInstructions, percTakeOverAndClose } from "@/lib/perp-trade-tx";

const k = fixture.keys, U = 1_000_000n;
const data = (name: keyof typeof fixture.accounts) => new Uint8Array(Buffer.from(fixture.accounts[name].data, "base64"));
const accounts = [{ address: k.pool, data: data("pool") }, { address: k.trader, data: data("trader") }, { address: "not-an-account", data: new Uint8Array(976) }];

describe("PERC liquidation runner", () => {
  it("looks at every account with an open position in the market, and never at its own", () => {
    const all = percKeeperTargets(accounts, k.market);
    expect(all.map((t) => t.account).sort()).toEqual([k.pool, k.trader].sort());
    expect(all.find((t) => t.account === k.trader)).toMatchObject({ long: true, size: 1n * U });
    expect(percKeeperTargets(accounts, k.market, [k.trader]).map((t) => t.account)).toEqual([k.pool]);
    expect(percKeeperTargets(accounts, k.dex)).toEqual([]);
  });
  it("sends nothing while switched off, off mainnet, without a fee account or without SOL for fees", () => {
    const ready = { enabled: true, real: true, lamports: PERC_KEEPER_MIN_LAMPORTS, feeAccount: true };
    expect(percKeeperProblem(ready)).toBeNull();
    expect(percKeeperProblem({ ...ready, enabled: false })).toMatch(/switched off/);
    expect(percKeeperProblem({ ...ready, real: false })).toMatch(/mainnet/);
    expect(percKeeperProblem({ ...ready, feeAccount: false })).toMatch(/fee/);
    expect(percKeeperProblem({ ...ready, lamports: PERC_KEEPER_MIN_LAMPORTS - 1n })).toMatch(/SOL/);
  });
  it("a takeover is sent only when the runner ends without a position and without a loss", () => {
    const before = { deposited: 3n * U, wallet: 0n };
    expect(percTakeoverProblem({ before, after: { deposited: 2_950_000n, wallet: 150_000n }, open: false })).toBeNull();
    expect(percTakeoverProblem({ before, after: { deposited: 3n * U, wallet: 0n }, open: false })).toBeNull();
    expect(percTakeoverProblem({ before, after: { deposited: 2_900_000n, wallet: 50_000n }, open: false })).toMatch(/cost/);
    expect(percTakeoverProblem({ before, after: { deposited: 4n * U, wallet: 0n }, open: true })).toMatch(/position/);
  });
  it("the takeover and its closing order are one transaction, and only the runner signs", () => {
    const key = () => Keypair.generate().publicKey, K = { dex: key(), market: key(), cfg: key(), rules: key(), pool: key(), feed: key() }, taker = key(), takerAccount = key(), account = key(), feeTo = key();
    const ixs = percTakeOverAndClose(K, { account, taker, takerAccount, feeTo, long: true, qty: 5n, worstPrice: 9n, updatePrice: true, poolOpen: true });
    expect(ixs.map((i) => i.data[0])).toEqual([1, 12, 10, 23, 7]);
    expect(ixs[1]!.data[1]).toBe(1);
    // the closing order sells what a taken-over long holds
    expect(ixs[3]!.data[3]).toBe(0);
    expect(Buffer.from(ixs[3]!.data).readBigUInt64LE(4)).toBe(5n);
    const signers = new Set(ixs.flatMap((i) => i.keys.filter((x) => x.isSigner).map((x) => x.pubkey.toBase58())));
    expect([...signers]).toEqual([taker.toBase58()]);
    expect(percTakeOverAndClose(K, { account, taker, takerAccount, feeTo, long: false, qty: 5n, worstPrice: 9n, updatePrice: false, poolOpen: false }).map((i) => i.data[0])).toEqual([12, 23, 7]);
    // the plain liquidation carries no refresh: the engine refuses a refresh of an account that cannot pay
    expect(percLiquidateInstructions(K, { account, feeTo, updatePrice: true }).map((i) => i.data[0])).toEqual([1, 12]);
    expect(percLiquidateInstructions(K, { account, feeTo, updatePrice: false })[0]!.keys.some((x) => x.isSigner)).toBe(false);
  });
  it("takes over exactly what it closes, and closes more than one fill of the pool in several orders", () => {
    const key = () => Keypair.generate().publicKey, K = { dex: key(), market: key(), cfg: key(), rules: key(), pool: key(), feed: key() }, who = { account: key(), taker: key(), takerAccount: key(), feeTo: key() };
    const read = (qty: bigint, maxFill?: bigint) => {
      const [take, ...rest] = percTakeOverAndClose(K, { ...who, long: false, qty, ...(maxFill === undefined ? {} : { maxFill }), worstPrice: 9n, updatePrice: false, poolOpen: false });
      expect([...take!.data.subarray(0, 2)]).toEqual([12, 1]); expect(rest.pop()!.data[0]).toBe(7); expect(rest.every((i) => i.data[0] === 23 && i.data[3] === 1)).toBe(true);
      return { taken: Buffer.from(take!.data).readBigUInt64LE(2), closed: rest.map((i) => Buffer.from(i.data).readBigUInt64LE(4)) };
    };
    expect(read(5n)).toEqual({ taken: 5n, closed: [5n] });
    expect(read(5n, 5n)).toEqual({ taken: 5n, closed: [5n] });
    expect(read(11n, 5n)).toEqual({ taken: 11n, closed: [5n, 5n, 1n] });
    // 0 would ask the engine for the whole position, whatever is closed
    expect(() => read(0n)).toThrow(/size/);
  });
  it("ends with a withdrawal that names no market: the engine refuses it, and everything before it, while the runner holds a position", () => {
    const key = () => Keypair.generate().publicKey, K = { dex: key(), market: key(), cfg: key(), rules: key(), pool: key(), feed: key() }, taker = key(), takerAccount = key(), who = { account: key(), taker, takerAccount, feeTo: key(), long: true, worstPrice: 9n, poolOpen: true };
    for (const coin of [undefined, key()]) for (const updatePrice of [true, false]) for (const [qty, maxFill] of [[5n, 5n], [40n, 5n]] as const) {
      const last = percTakeOverAndClose({ ...K, ...(coin ? { coin } : {}) }, { ...who, qty, maxFill, updatePrice }).at(-1)!;
      // one unit, out of the runner's own account into its own wallet, and not one account beyond the seven of every withdrawal
      expect([...last.data]).toEqual([7, 1, 0, 0, 0, 0, 0, 0, 0]); expect(last.keys).toHaveLength(7); expect(last.keys.some((k) => k.pubkey.equals(K.market))).toBe(false);
      expect(last.keys[1]!.pubkey.equals(takerAccount)).toBe(true); expect(last.keys[2]).toEqual({ pubkey: taker, isSigner: true, isWritable: false });
      expect(last.keys[3]!.pubkey.equals(percHolder(coin ?? new PublicKey(PERC_TEST_COIN), taker))).toBe(true);
    }
  });
  it("tries the whole position first, then as much as one order closes", () => {
    expect(percTakeoverSizes(7n, null)).toEqual([7n]);
    expect(percTakeoverSizes(5n, 5n)).toEqual([5n]);
    expect(percTakeoverSizes(15n, 5n)).toEqual([15n, 5n]);
    expect(percTakeoverSizes(40n, 5n)).toEqual([40n, 5n]);
    expect(percTakeoverSizes(41n, 5n)).toEqual([5n]);
  });
  it("writes a signature the way Solana shows it", () => {
    const bytes = Keypair.generate().publicKey.toBytes();
    expect(percSignatureText(bytes)).toBe(new PublicKey(bytes).toBase58());
  });
});
