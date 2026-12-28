import { describe, expect, it } from "vitest";
import { PERC_STREAM_MAX, percStreamKeys, percStreamRead } from "@/lib/perc-market-live";

const decode = (b64: string) => Uint8Array.from(Buffer.from(b64, "base64"));
const SIG = "5".repeat(88);

describe("percStreamKeys", () => {
  it("keeps well-formed addresses once each and drops the rest", () => {
    const a = "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE";
    expect(percStreamKeys(`${a}, ${a},not an address,0OIl,`)).toEqual([a]);
    expect(percStreamKeys(null)).toEqual([]);
  });
  it("never follows more than the cap", () => {
    const many = Array.from({ length: 30 }, (_, i) => `${"1".repeat(31)}${"ABCDEFGHJKLMNPQRSTUVWXYZabcdef"[i]}`).join(",");
    expect(percStreamKeys(many)).toHaveLength(PERC_STREAM_MAX);
  });
});

describe("percStreamRead", () => {
  it("reads a subscription confirmation", () => {
    expect(percStreamRead(JSON.stringify({ jsonrpc: "2.0", id: 100, result: 77 }), decode)).toEqual({ kind: "subscribed", request: 100, subscription: 77 });
  });
  it("passes on a successful transaction and drops a failed or malformed one", () => {
    const note = (value: object) => JSON.stringify({ method: "logsNotification", params: { subscription: 9, result: { value } } });
    expect(percStreamRead(note({ signature: SIG, err: null }), decode)).toEqual({ kind: "trade", subscription: 9, signature: SIG });
    expect(percStreamRead(note({ signature: SIG, err: { InstructionError: [0, "Custom"] } }), decode)).toBeNull();
    expect(percStreamRead(note({ signature: "<script>", err: null }), decode)).toBeNull();
  });
  it("gives no price for bytes that are not a price account", () => {
    const note = (data: unknown) => JSON.stringify({ method: "accountNotification", params: { subscription: 3, result: { value: { data } } } });
    expect(percStreamRead(note([Buffer.alloc(200).toString("base64"), "base64"]), decode)).toBeNull();
    expect(percStreamRead(note(["AAAA", "base58"]), decode)).toBeNull();
    expect(percStreamRead(note("AAAA"), decode)).toBeNull();
  });
  it("ignores anything else", () => {
    for (const text of ["", "not json", "null", "{}", JSON.stringify({ id: 2, result: "pong" })]) expect(percStreamRead(text, decode)).toBeNull();
  });
});
