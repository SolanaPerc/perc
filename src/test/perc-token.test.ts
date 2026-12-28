import { describe, expect, it } from "vitest";
import { percTokenQuote, percTokenSelectionMissing } from "@/lib/perc-token";
const q = { inputMint:"a", outputMint:"b", inAmount:"1000000", outAmount:"2000000", otherAmountThreshold:"1990000", swapMode:"ExactIn", slippageBps:50 };
describe("account token swaps", () => {
 it("accepts arbitrary token pairs with exact input and a protected minimum", () => { expect(percTokenQuote(q,"a","b",1000000n)).toEqual({expected:2000000n,minimum:1990000n}); });
 it("refuses changed mints, amounts, same-token swaps and weaker minimums", () => {
  expect(percTokenQuote(q,"c","b",1000000n)).toBeNull(); expect(percTokenQuote(q,"a","c",1000000n)).toBeNull();
  expect(percTokenQuote(q,"a","b",1n)).toBeNull(); expect(percTokenQuote(q,"a","a",1000000n)).toBeNull();
  expect(percTokenQuote({...q,otherAmountThreshold:"1900000"},"a","b",1000000n)).toBeNull();
 });
 it("rejects invalid output, exact-out quotes and increased slippage", () => {
  for (const change of [{outAmount:"-1"},{otherAmountThreshold:"0"},{swapMode:"ExactOut"},{slippageBps:100}]) expect(percTokenQuote({...q,...change},"a","b",1000000n)).toBeNull();
 });
});

describe("token selection after refresh", () => {
 it("blocks a vanished selected token rather than sending the default coin", () => { expect(percTokenSelectionMissing("selected-account",[])).toBe(true); });
 it("keeps normal currency withdrawals and a resolved token enabled", () => { expect(percTokenSelectionMissing("",[])).toBe(false); expect(percTokenSelectionMissing("a",[{account:"a",mint:"m",program:"p",units:"1",decimals:6}])).toBe(false); });
});
