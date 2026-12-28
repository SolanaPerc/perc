// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PublicKey, SystemProgram, type TransactionInstruction } from "@solana/web3.js";
import {
  percFarmAddress, percFarmEscrow, percFarmPosition,
  percFarmInit, percFarmJoin, percFarmExit, percFarmReclaim,
} from "../lib/perc-farm-tx";

// Fixed public keys and little-endian ID for cross-checking the Solana program.
const key = (byte: number) => new PublicKey(new Uint8Array(32).fill(byte));
const program = key(1), sponsor = key(2), owner = key(3), sponsorToken = key(4), ownerToken = key(5);
const id = 0x0102_0304_0506_0708n;
const farm = new PublicKey("CqMF7Bk7Kr4qAgKdhdZEKooydkmXZrsJ1ZF2Tw5mAbi4");
const escrow = new PublicKey("53bsFDeVTTn9fkvkaFN5RvSYyQoEmPZquKtWMdNZE2KZ");
const position = new PublicKey("Aq9TZMNZ1YhcvGJt8fcukRvc7JmV6h8nHRyVtaMsSkiz");
const mint = new PublicKey("2egvfkeDNvEShcRkRCyWitcm7eR5pRxJaarHyyXRperc");
const token = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const terms = { sponsor, sponsorToken, id, budget: 1_000n, start: 256n, end: 512n };
const participant = { owner, ownerToken, farm };
const sponsorKeys = [sponsor, sponsorToken, farm, escrow, mint, token];
const participantKeys = [owner, ownerToken, farm, escrow, mint, token, position];

function checkAccounts(ix: TransactionInstruction, keys: PublicKey[], flags: string) {
  expect(ix.programId.equals(program)).toBe(true);
  expect(ix.keys.map((m) => m.pubkey.toBase58())).toEqual(keys.map((k) => k.toBase58()));
  expect(ix.keys.map((m) => `${m.isWritable ? "w" : "r"}${m.isSigner ? "s" : ""}`).join(" ")).toBe(flags);
}

describe("local PERC Farm instructions", () => {
  it("derives the round, its escrow and the owner's position with canonical bumps", () => {
    expect(percFarmAddress(program, sponsor, id)).toEqual([farm, 248]);
    expect(percFarmEscrow(program, farm)).toEqual([escrow, 254]);
    expect(percFarmPosition(program, farm, owner)).toEqual([position, 252]);
    expect(percFarmAddress(program, sponsor, 0n)[0].equals(farm)).toBe(false);
    expect(percFarmPosition(program, farm, sponsor)[0].equals(position)).toBe(false);
  });

  it("initializes with ID, budget and absolute slot bounds, paid by the sponsor", () => {
    const ix = percFarmInit(program, terms);
    expect(ix.data.toString("hex")).toBe("00" + "0807060504030201" + "e803000000000000" + "0001000000000000" + "0002000000000000");
    checkAccounts(ix, [...sponsorKeys, SystemProgram.programId], "ws w w w r r r");
  });

  it("encodes a full-width stake and includes the system program only when joining", () => {
    const join = percFarmJoin(program, { ...participant, stake: 0x8070_6050_4030_2010n });
    expect(join.data.toString("hex")).toBe("011020304050607080");
    checkAccounts(join, [...participantKeys, SystemProgram.programId], "ws w w w r r w r");
    const exit = percFarmExit(program, participant);
    expect([...exit.data]).toEqual([2]);
    checkAccounts(exit, participantKeys, "ws w w w r r w");
  });

  it("reclaims as sponsor without a user position", () => {
    const ix = percFarmReclaim(program, { sponsor, sponsorToken, id });
    expect([...ix.data]).toEqual([3]);
    checkAccounts(ix, sponsorKeys, "ws w w w r r");
  });

  it("rejects invalid slots, zero amounts and out-of-range integers", () => {
    for (const value of [-1n, 1n << 64n]) {
      expect(() => percFarmAddress(program, sponsor, value)).toThrow(/Farm ID/);
      expect(() => percFarmReclaim(program, { sponsor, sponsorToken, id: value })).toThrow(/Farm ID/);
    }
    for (const value of [0n, -1n, 1n << 64n]) {
      expect(() => percFarmInit(program, { ...terms, budget: value })).toThrow(/Budget/);
      expect(() => percFarmJoin(program, { ...participant, stake: value })).toThrow(/Stake/);
      expect(() => percFarmInit(program, { ...terms, start: value })).toThrow(/Start slot/);
      expect(() => percFarmInit(program, { ...terms, end: value })).toThrow(/End slot/);
    }
    for (const end of [terms.start, terms.start - 1n]) {
      expect(() => percFarmInit(program, { ...terms, end })).toThrow(/after start/);
    }
  });
});
