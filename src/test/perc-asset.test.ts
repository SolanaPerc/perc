import { describe, expect, it } from "vitest";
import { percMintRead, percVenues, percWholeCoins } from "@/lib/perc-asset";

function mint(o: { supply: bigint; decimals: number; mintKey: boolean; freezeKey: boolean; init?: boolean }) {
  const b = new Uint8Array(82), v = new DataView(b.buffer);
  v.setUint32(0, o.mintKey ? 1 : 0, true); v.setBigUint64(36, o.supply, true); b[44] = o.decimals; b[45] = o.init === false ? 0 : 1; v.setUint32(46, o.freezeKey ? 1 : 0, true);
  return b;
}
describe("the PERC coin read from its mint account", () => {
  it("reads supply, decimals and whether a mint or freeze key remains", () => {
    expect(percMintRead(mint({ supply: 999_123_456_000_000n, decimals: 6, mintKey: false, freezeKey: false }))).toEqual({ supply: 999_123_456_000_000n, decimals: 6, canMint: false, canFreeze: false });
    expect(percMintRead(mint({ supply: 1n, decimals: 9, mintKey: true, freezeKey: true }))).toMatchObject({ canMint: true, canFreeze: true });
  });
  it("gives nothing for a missing, short, uninitialised or malformed account", () => {
    expect(percMintRead(null)).toBeNull();
    expect(percMintRead(new Uint8Array(40))).toBeNull();
    expect(percMintRead(mint({ supply: 1n, decimals: 6, mintKey: false, freezeKey: false, init: false }))).toBeNull();
    const bad = mint({ supply: 1n, decimals: 6, mintKey: false, freezeKey: false }); bad[0] = 7;
    expect(percMintRead(bad)).toBeNull();
  });
  it("shows whole coins and links to venues for this coin only", () => {
    expect(percWholeCoins(999_123_456_789_012n, 6)).toBe("999,123,456");
    expect(percVenues("MINT", "POOL").every((v) => v.href.includes("MINT") || v.href.includes("POOL"))).toBe(true);
  });
});
