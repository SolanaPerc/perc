import { describe, expect, it } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";
import { PERC_METEORA, PERC_METEORA_BUY, PERC_METEORA_COIN, PERC_METEORA_EVENTS, PERC_METEORA_GAS_LAMPORTS, PERC_METEORA_OWNER, PERC_METEORA_PROGRAM, PERC_METEORA_SETTINGS, percMeteoraCoinProblem, percMeteoraSettingsProblem } from "@/lib/perc-meteora";
import { PERC_LAUNCH_NOT_ASKED, PERC_PUMP_FEE_WALLET, PERC_PUMP_GAS_LAMPORTS, PERC_PUMP_NAME_TOO_LONG, PERC_PUMP_PROGRAM, percCoinDetailsUrl, percPriorityFee, percPumpLaunchProblem, percPumpNameProblem, percTextBytes, percWordBytes, type PercStep } from "@/lib/perc-pump";

const key = () => Keypair.generate().publicKey.toBase58(), SYSTEM = "11111111111111111111111111111111", BUDGET = "ComputeBudget111111111111111111111111111111";
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", OPENER = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", CALLS = "Sysvar1nstructions1111111111111111111111111";
const hex = (text: string) => [...Buffer.from(text, "hex")], bytes = (...n: number[]) => Uint8Array.from(n), wallet = key(), mint = key(), config = key(), name = "Test coin", symbol = "test";

describe("a pump.fun launch, before the wallet is asked", () => {
  const want = { wallet, mint, name, symbol, plan: false };
  const launch = (creator = PERC_PUMP_FEE_WALLET, off = 0, price = 10_000n): PercStep[] => [
    { program: BUDGET, accounts: [], data: bytes(2, 0x40, 0x0d, 0x03, 0) },
    { program: BUDGET, accounts: [], data: bytes(3, ...percWordBytes(price)) },
    { program: PERC_PUMP_PROGRAM, accounts: [mint, ...Array.from({ length: 4 }, key), wallet, ...Array.from({ length: 10 }, key)], data: bytes(0xd6, 0x90, 0x4c, 0xec, 0x5f, 0x8b, 0x31, 0xb4, ...percTextBytes(name), ...percTextBytes("TEST"), ...percTextBytes(percCoinDetailsUrl(mint)), ...new PublicKey(creator).toBytes(), ...Array<number>(11).fill(off)) },
    { program: SYSTEM, accounts: [wallet, creator], data: bytes(2, 0, 0, 0, ...percWordBytes(PERC_PUMP_GAS_LAMPORTS)) },
  ];
  it("takes exactly the coin that was asked for", () => {
    expect(percPumpLaunchProblem(launch(), want)).toBeNull();
    expect(percPumpLaunchProblem(launch(key()), { ...want, plan: true })).toBeNull();
  });
  it("refuses another name, coin, payer, fee wallet, extra, fee or step", () => {
    for (const other of [{ name: "Other" }, { symbol: "other" }, { mint: key() }, { wallet: key() }, { plan: true }]) expect(percPumpLaunchProblem(launch(), { ...want, ...other })).toBe(PERC_LAUNCH_NOT_ASKED);
    expect(percPumpLaunchProblem(launch(key()), want)).toBe(PERC_LAUNCH_NOT_ASKED);
    expect(percPumpLaunchProblem(launch(PERC_PUMP_FEE_WALLET, 1), want)).toBe(PERC_LAUNCH_NOT_ASKED);
    expect(percPumpLaunchProblem(launch(PERC_PUMP_FEE_WALLET, 0, 10_000_000n), want)).toBe(PERC_LAUNCH_NOT_ASKED);
    for (let i = 2; i < 4; i++) { expect(percPumpLaunchProblem(launch().filter((_, n) => n !== i), want)).toBe(PERC_LAUNCH_NOT_ASKED); expect(percPumpLaunchProblem([...launch(), launch()[i]!], want)).toBe(PERC_LAUNCH_NOT_ASKED); }
    const more = launch(); more[3] = { ...more[3]!, data: bytes(2, 0, 0, 0, ...percWordBytes(PERC_PUMP_GAS_LAMPORTS + 1n)) };
    expect(percPumpLaunchProblem(more, want)).toBe(PERC_LAUNCH_NOT_ASKED);
  });
  it("counts the priority fee at its most", () => {
    expect(percPriorityFee([])).toBe(0n);
    expect(percPriorityFee([bytes(3, ...percWordBytes(1_000_000n))])).toBe(1_400_000n);
    expect(percPriorityFee([bytes(2, 0xe8, 3, 0, 0), bytes(3, ...percWordBytes(1_000_000n))])).toBe(1_000n);
    expect(percPriorityFee([bytes(1, 0)])).toBeNull();
  });
  it("counts a name in bytes, as pump.fun does", () => {
    expect(percPumpNameProblem("a".repeat(32))).toBeNull();
    expect(percPumpNameProblem("é".repeat(16))).toBeNull();
    expect(percPumpNameProblem("é".repeat(17))).toBe(PERC_PUMP_NAME_TOO_LONG);
  });
});

describe("a Meteora launch, before the wallet is asked", () => {
  const fees = key(), holder = key(), to = key(), [pool, coins, percs] = [key(), key(), key()], perc = PERC_METEORA.quote, firstBuy = 5_000_000n;
  const settings = (): PercStep[] => [
    { program: PERC_METEORA_PROGRAM, accounts: [config, fees, wallet, perc, wallet, SYSTEM, PERC_METEORA_EVENTS, PERC_METEORA_PROGRAM], data: bytes(...hex(PERC_METEORA_SETTINGS)) },
    { program: SYSTEM, accounts: [wallet, fees], data: bytes(2, 0, 0, 0, ...percWordBytes(PERC_METEORA_GAS_LAMPORTS)) },
  ];
  const coin = (): PercStep[] => [
    { program: PERC_METEORA_PROGRAM, accounts: [config, PERC_METEORA_OWNER, wallet, mint, perc, pool, coins, percs, wallet, TOKEN, TOKEN_2022, SYSTEM, PERC_METEORA_EVENTS, PERC_METEORA_PROGRAM], data: bytes(...hex(PERC_METEORA_COIN), ...percTextBytes(name), ...percTextBytes("TEST"), ...percTextBytes(percCoinDetailsUrl(mint))) },
    { program: OPENER, accounts: [wallet, holder, wallet, perc, SYSTEM, TOKEN], data: bytes(1) },
    { program: OPENER, accounts: [wallet, to, wallet, mint, SYSTEM, TOKEN_2022], data: bytes(1) },
    { program: PERC_METEORA_PROGRAM, accounts: [PERC_METEORA_OWNER, config, pool, holder, to, coins, percs, mint, perc, wallet, TOKEN_2022, TOKEN, PERC_METEORA_PROGRAM, PERC_METEORA_EVENTS, PERC_METEORA_PROGRAM, CALLS], data: bytes(...hex(PERC_METEORA_BUY), ...percWordBytes(firstBuy), ...percWordBytes(1n)) },
  ];
  const want = { wallet, mint, config, name, symbol, holder, firstBuy };
  it("takes the offered curve and the coin that was asked for, with or without an open PERC account", () => {
    expect(percMeteoraSettingsProblem(settings(), want)).toBeNull();
    expect(percMeteoraCoinProblem(coin(), want)).toBeNull();
    expect(percMeteoraCoinProblem(coin().filter((_, i) => i !== 1), want)).toBeNull();
  });
  it("refuses a change of any byte, any account or any step", () => {
    for (const [make, check] of [[settings, (s: PercStep[]) => percMeteoraSettingsProblem(s, want)], [coin, (s: PercStep[]) => percMeteoraCoinProblem(s, want)]] as const) {
      make().forEach((step, i) => {
        for (let at = 0; at < step.data.length; at++) { const s = make(), data = Uint8Array.from(step.data); data[at] = data[at]! ^ 1; s[i] = { ...step, data }; expect(check(s)).toBe(PERC_LAUNCH_NOT_ASKED); }
        for (let at = 0; at < step.accounts.length; at++) { const s = make(), accounts = [...step.accounts]; accounts[at] = key(); s[i] = { ...step, accounts }; expect(check(s)).toBe(PERC_LAUNCH_NOT_ASKED); }
      });
      expect(check([...make(), make()[0]!])).toBe(PERC_LAUNCH_NOT_ASKED); expect(check([])).toBe(PERC_LAUNCH_NOT_ASKED);
    }
    for (const other of [{ firstBuy: firstBuy + 1n }, { name: "Other" }, { mint: key() }, { wallet: key() }]) expect(percMeteoraCoinProblem(coin(), { ...want, ...other })).toBe(PERC_LAUNCH_NOT_ASKED);
  });
});
