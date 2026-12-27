import { describe, expect, it } from "vitest";
import { PublicKey } from "@solana/web3.js";
import { PERC_LOADER, PERC_VERIFY_PROGRAMS, percCodeAccountOf, percCodeRead, percHex, percVerifyProblem } from "@/lib/perc-verify";
import { PERC_MAINNET_PROGRAMS } from "@/lib/perc-mainnet";

const codeAccount = new PublicKey("Eb36Xt1111111111111111111111111111111111111"), holder = new PublicKey("7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB");
const program = () => { const d = new Uint8Array(36); d[0] = 2; d.set(codeAccount.toBytes(), 4); return d; };
const code = (authority: PublicKey | null, body: number[]) => { const d = new Uint8Array(45 + body.length); d[0] = 3; if (authority) { d[12] = 1; d.set(authority.toBytes(), 13); } d.set(body, 45); return d; };

describe("checking the engine programs", () => {
  it("finds the account that holds a program's code", () => {
    expect(percCodeAccountOf({ owner: PERC_LOADER, executable: true, data: program() })).toBe(codeAccount.toBase58());
    expect(percCodeAccountOf({ owner: PERC_LOADER, executable: false, data: program() })).toBeNull();
    expect(percCodeAccountOf({ owner: holder.toBase58(), executable: true, data: program() })).toBeNull();
    expect(percCodeAccountOf(null)).toBeNull();
  });
  it("reads the code and whether anybody can still change it", () => {
    expect(percCodeRead({ owner: PERC_LOADER, data: code(null, [1, 2, 3]) })).toEqual({ authority: null, code: Uint8Array.from([1, 2, 3]) });
    expect(percCodeRead({ owner: PERC_LOADER, data: code(holder, [9]) })?.authority).toBe(holder.toBase58());
    expect(percCodeRead({ owner: PERC_LOADER, data: program() })).toBeNull();
  });
  it("passes only code with the published fingerprint and no key left to change it", () => {
    const expected = PERC_MAINNET_PROGRAMS.core.elf;
    expect(percVerifyProblem({ hash: expected, expected, authority: null })).toBeNull();
    expect(percVerifyProblem({ hash: expected.replace(/^a/, "b"), expected, authority: null })).toMatch(/does not match/);
    expect(percVerifyProblem({ hash: expected, expected, authority: holder.toBase58() })).toMatch(/can still be changed/);
  });
  it("checks the three programs the site trades on", () => {
    expect(PERC_VERIFY_PROGRAMS.map((p) => p.address)).toEqual([PERC_MAINNET_PROGRAMS.core.address, PERC_MAINNET_PROGRAMS.adapter.address, PERC_MAINNET_PROGRAMS.matcher.address]);
    expect(percHex(Uint8Array.from([0, 255, 16]))).toBe("00ff10");
  });
});
