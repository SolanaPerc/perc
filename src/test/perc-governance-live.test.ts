import { describe, expect, it } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";
import {
  PERC_GOV_LIVE,
  PERC_GOV_MAGICS,
  PERC_GOV_PROGRAM,
  PERC_GOV_REALM,
  PERC_GOV_SIZES,
  percGovDecideIx,
  percGovDepthIx,
  percGovDepthProblem,
  percGovObserveIx,
  percGovRealmIx,
  percGovRealmProblem,
  percGovSettleIx,
  percReadGovDepth,
  percReadGovProposal,
  percReadGovRealm,
} from "@/lib/perc-governance";

describe("perc-governance live realm and builders", () => {
  it("records the governance realm that was opened on mainnet, and that the program is closed and depth accounts", () => {
    expect(PERC_GOV_LIVE).toBe(false);
    expect(PERC_GOV_PROGRAM).toBe("EZdZk9MtAW4PtfYQPoBRZYsgvmBSTN6Bkrs2AhQH5j9n");
    expect(PERC_GOV_REALM.realm).toBe("9FzNMBnpfJ5whdxnj4LxNqRJRtvzKMrZKk5u39DwATtJ");
    expect(PERC_GOV_REALM.depth).toBe("Evs5Zp5pAyuaPu3ej8n4vCwpeDuCvCwtrrBiNwmCnQx1");
  });

  it("encodes op 30 depth and op 0 realm instructions matching Pools.lean", () => {
    const depth = Keypair.generate().publicKey;
    const realm = Keypair.generate().publicKey;
    const mint = new PublicKey(PERC_GOV_REALM.moneyMint);
    const refProg = new PublicKey(PERC_GOV_REALM.refProgram);
    const refMkt = new PublicKey(PERC_GOV_REALM.refMarket);

    const dIx = percGovDepthIx({
      depth,
      moneyMint: mint,
      refProgram: refProg,
      refMarket: refMkt,
      minMoney: 10_000_000n,
      deepMoney: 100_000_000n,
      thinBps: 2_000n,
      withReference: true,
      feeBps: 100n,
      minBurn: 100_000n,
    });
    expect(dIx.data.length).toBe(42);
    expect(dIx.data[0]).toBe(30);
    expect(dIx.data[25]).toBe(1);
    expect(dIx.keys).toHaveLength(4);

    const rIx = percGovRealmIx({ realm, depth, marginBps: 200n, minSlots: 100n, step: 4_000n, periodSlots: 216_000n });
    expect(rIx.data.length).toBe(33);
    expect(rIx.data[0]).toBe(0);
    expect(rIx.keys).toHaveLength(2);
  });

  it("encodes permissionless observe (25), decide (29), and settle (26) instructions", () => {
    const k = () => Keypair.generate().publicKey;
    expect(percGovObserveIx({ realm: k(), proposal: k(), decision: k(), book: k(), reference: k() }).data[0]).toBe(25);
    expect(percGovDecideIx({ realm: k(), proposal: k(), decision: k(), book: k() }).data[0]).toBe(29);
    expect(percGovSettleIx({ book: k(), proposal: k() }).data[0]).toBe(26);
  });

  it("decodes Realm, Depth, and Proposal records from raw Solana bytes", () => {
    const rBuf = new Uint8Array(PERC_GOV_SIZES.realm);
    const rv = new DataView(rBuf.buffer);
    rv.setUint32(0, PERC_GOV_MAGICS.realm, true);
    rv.setBigUint64(8, 200n, true);
    rv.setBigUint64(16, 100n, true);
    rv.setBigUint64(24, 4_000n, true);
    rv.setBigUint64(32, 216_000n, true);
    rv.setBigUint64(40, 2n, true);
    rBuf.set(new PublicKey(PERC_GOV_REALM.depth).toBytes(), 48);
    const realm = percReadGovRealm(PERC_GOV_REALM.realm, rBuf);
    expect(realm?.marginBps).toBe(200n);
    expect(realm?.periodSlots).toBe(216_000n);
    expect(realm?.depthAddress).toBe(PERC_GOV_REALM.depth);

    const dBuf = new Uint8Array(PERC_GOV_SIZES.depth);
    const dv = new DataView(dBuf.buffer);
    dv.setUint32(0, PERC_GOV_MAGICS.depth, true);
    dBuf.set(new PublicKey(PERC_GOV_REALM.moneyMint).toBytes(), 8);
    dv.setBigUint64(40, 10_000_000n, true);
    dv.setBigUint64(48, 100_000_000n, true);
    dv.setBigUint64(56, 2_000n, true);
    dBuf.set(new PublicKey(PERC_GOV_REALM.refProgram).toBytes(), 64);
    dBuf.set(new PublicKey(PERC_GOV_REALM.refMarket).toBytes(), 96);
    dv.setBigUint64(128, 100n, true);
    dv.setBigUint64(136, 100_000n, true);
    const depth = percReadGovDepth(PERC_GOV_REALM.depth, dBuf);
    expect(depth?.minMoney).toBe(10_000_000n);
    expect(depth?.feeBps).toBe(100n);
    expect(depth?.minBurn).toBe(100_000n);

    const pBuf = new Uint8Array(PERC_GOV_SIZES.proposal);
    const pv = new DataView(pBuf.buffer);
    pv.setUint32(0, PERC_GOV_MAGICS.proposal, true);
    pBuf[4] = 1;
    pBuf.set(new PublicKey(PERC_GOV_REALM.realm).toBytes(), 8);
    pv.setBigUint64(40, 7n, true);
    const prop = percReadGovProposal(Keypair.generate().publicKey.toBase58(), pBuf);
    expect(prop?.passed).toBe(1);
    expect(prop?.proposalId).toBe(7n);
  });

  it("refuses out-of-range depth and realm parameters", () => {
    expect(percGovDepthProblem({ minMoney: 0n, deepMoney: 100n, thinBps: 0n, feeBps: 100n, minBurn: 0n })).toBeTruthy();
    expect(percGovDepthProblem({ minMoney: 200n, deepMoney: 100n, thinBps: 0n, feeBps: 100n, minBurn: 0n })).toBeTruthy();
    expect(percGovDepthProblem({ minMoney: 10n, deepMoney: 100n, thinBps: 0n, feeBps: 0n, minBurn: 1n })).toBeTruthy();
    expect(percGovDepthProblem({ minMoney: 10_000_000n, deepMoney: 100_000_000n, thinBps: 2_000n, feeBps: 100n, minBurn: 100_000n })).toBeNull();
    expect(percGovRealmProblem({ marginBps: 200n, minSlots: 100n, step: 4_000n, periodSlots: 216_000n })).toBeNull();
    expect(percGovRealmProblem({ marginBps: 200n, minSlots: 300n, step: 4_000n, periodSlots: 100n })).toBeTruthy();
  });
});