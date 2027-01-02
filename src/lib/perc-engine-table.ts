/**
 * WRITTEN BY A PROGRAM of PERC's that is not in this repository. Do not change it by hand: that program compares every copy with upstream's own files.
 *
 * The Percolator engines that PERC works with: sizes, places of every field, numbers of the operations, and the compiled programs. A later
 * engine is written as what it changes. Which engine a program runs is SAID, by its address (`runs`), and never guessed from the size of an
 * account: the markets of PERC's very first engine have 464 bytes and the marker MKTP too, exactly as those of d0ba6efa.
 */
/** percolator-lean a6c7e9d1. */
const E_a6c7e9d1 = {
  revision: "a6c7e9d12f5b183a3a4e83139a90475af8ca1416",
  size: {
    dex: 80, market: 456, portfolio: 904, leg: 96, adapter: 464, propAmm: 776,
  },
  createMarketBytes: 209,
  code: {
    core: { bytes: 253872, sha256: "66e481611c5b5c295e50e5b0b9704564c3973d0c4a5dd17260407e4a7f498ccd" },
    adapterProgram: { bytes: 64976, sha256: "045b7e752a45d9603f54d25feb020be74d6ebf9ca6a2c79051946a1ae5d2bc91" },
    matcherProgram: { bytes: 19584, sha256: "14b7c4ad7c496d0c9cfcadc3e1867f7834c814d29ee15f79153c246630a3ffe3" },
  },
  ops: {
    initDex: 0, createMarket: 2, updateOracle: 4, initPortfolio: 5, depositCollateral: 6, withdrawCollateral: 7, depositInsurance: 8, withdrawInsurance: 9,
    refreshLeg: 10, trade: 11, liquidate: 12, clearDeadLeg: 13, startWindDown: 14, takeover: 15, resolveMarket: 16, claimResolved: 17, closeAccount: 19,
    closeMarket: 26, claimReward: 21, setPortfolioMatcher: 22, tradeWithMatcher: 23, depositBuffer: 24, withdrawBuffer: 25,
  },
  createMarket: {
    imBps: [1, "u64"], mmBps: [9, "u64"], liqFeeBps: [17, "u64"], tradeFeeBps: [25, "u64"], maxMoveBps: [33, "u64"], maxOi: [41, "u64"],
    maxStaleness: [49, "u64"], minMm: [57, "u64"], fundingCfg: [65, "u64"], maxFrontBps: [73, "u64"], rewardRecipient: [81, "key"],
    insuranceAuth: [113, "key"], bufferAuth: [145, "key"], rentTo: [177, "key"],
  },
  dex: {
    vaultBump: [4, "u8"], decimals: [5, "u8"], allowFreeze: [6, "u8"], quoteMint: [8, "key"], vaultPda: [40, "key"], nextMarketId: [72, "u64"],
  },
  market: {
    status: [4, "u8"], maxFrontBps: [6, "u16"], marketId: [8, "u64"], dex: [16, "key"], oracleAuth: [48, "key"], rewardRecipient: [80, "key"],
    insuranceAuth: [112, "key"], bufferAuth: [144, "key"], rentTo: [176, "key"], imBps: [208, "u64"], mmBps: [216, "u64"], liqFeeBps: [224, "u64"],
    tradeFeeBps: [232, "u64"], maxMoveBps: [240, "u64"], maxOi: [248, "u64"], minMm: [256, "u64"], maxStaleness: [264, "u64"], fundingCfg: [272, "u64"],
    markPrice: [280, "u64"], lastOracleSlot: [288, "u64"], premiumEwma: [296, "u64"], kLong: [304, "u64"], kShort: [312, "u64"], oiLong: [320, "u64"],
    oiShort: [328, "u64"], rawBasisLong: [336, "u64"], rawBasisShort: [344, "u64"], activeLegs: [352, "u64"], realizedPool: [360, "u64"],
    insurance: [368, "u64"], totalPosPnl: [376, "u64"], insFronted: [384, "u64"], buffer: [392, "u64"], rewardAccrued: [400, "u64"],
    resolvedNum: [408, "u64"], resolvedDen: [416, "u64"], remLong: [424, "u64"], remShort: [432, "u64"], premiumSlot: [440, "u64"],
    fundingOwed: [448, "u64"],
  },
  portfolio: {
    dex: [8, "key"], owner: [40, "key"], matcherCtx: [72, "key"], capital: [104, "u64"], totalLockedMm: [112, "u64"], totalMm: [120, "u64"],
    totalIm: [128, "u64"],
  },
  leg: {
    active: [0, "u8"], side: [1, "u8"], marketId: [8, "u64"], market: [16, "key"], rawBasis: [48, "u64"], entryK: [56, "u64"], posPnl: [64, "u64"],
    cachedMm: [72, "u64"], cachedIm: [80, "u64"], lockedMm: [88, "u64"],
  },
  adapter: {
    pdaBump: [4, "u8"], feedType: [5, "u8"], quoteFeedType: [6, "u8"], flags: [7, "u8"], percProg: [8, "key"], market: [40, "key"],
    feedAccount: [72, "key"], maxFeedAge: [104, "u64"], maxConfBps: [112, "u64"], feedOwner: [120, "key"], feedId: [152, "key"], quoteFeed: [184, "key"],
    quoteFeedOwner: [216, "key"], quoteFeedId: [248, "key"], ewmaAlphaBps: [280, "u64"], average: [288, "u64"], ewmaMaxDevBps: [296, "u64"],
    movedAt: [304, "u64"], baseSeen: [312, "u64"], baseLive: [320, "u64"], baseId: [328, "u64"], basePrice: [336, "u64"], baseConf: [344, "u64"],
    baseTime: [352, "u64"], baseLookedAt: [360, "u64"], quoteSeen: [368, "u64"], quoteLive: [376, "u64"], quoteId: [384, "u64"], quotePrice: [392, "u64"],
    quoteConf: [400, "u64"], quoteTime: [408, "u64"], quoteLookedAt: [416, "u64"], dex: [424, "key"], marketId: [456, "u64"],
  },
  propAmm: {
    status: [4, "u32"], seq: [8, "u64"], owner: [144, "key"], halfSpreadBps: [176, "u64"], impactBps: [184, "u64"], maxFillQty: [192, "u64"],
    paused: [200, "u8"], allowedCount: [201, "u8"], market0: [208, "u64"], market1: [216, "u64"], market2: [224, "u64"], market3: [232, "u64"],
    market4: [240, "u64"], market5: [248, "u64"], market6: [256, "u64"], market7: [264, "u64"], maxAge: [272, "u64"], maxConfBps: [280, "u64"],
    staleCentiBps: [288, "u64"], adapterProg: [296, "key"],
  },
} as const;

/** percolator-lean d0ba6efa: what is not here is as in a6c7e9d1. */
const E_d0ba6efa = {
  ...E_a6c7e9d1,
  revision: "d0ba6efadc8809f53282e02a5a0b1b73039f3c24",
  size: {
    ...E_a6c7e9d1.size, market: 464,
  },
  code: {
    ...E_a6c7e9d1.code,
    core: { bytes: 255376, sha256: "c2efd61446b5f6038040cef21a7a02484921b933381fbf16607c9bc52b094efe" },
    adapterProgram: { bytes: 64976, sha256: "3f33da6dd6b396c7bf18937206a70ee17c149ad1b71533f47e4e47ce0ae11967" },
  },
  market: {
    ...E_a6c7e9d1.market, windDownSlot: [456, "u64"],
  },
} as const;

/** percolator-lean 521fd3c2: what is not here is as in d0ba6efa. */
const E_521fd3c2 = {
  ...E_d0ba6efa,
  revision: "521fd3c22984bb6dfc2274e93d0501729fb761ca",
  size: {
    ...E_d0ba6efa.size, market: 472,
  },
  createMarketBytes: 217,
  code: {
    ...E_d0ba6efa.code,
    core: { bytes: 255712, sha256: "2a94fa018410792e97ab8cd5bef1de4267a45a4d18a7608510ac08040ef2ff89" },
    adapterProgram: { bytes: 64976, sha256: "3d9febbb2cc9b8ba5ae161df5826618acc0d233a4b49fe23670e24e5ff2af8b8" },
  },
  createMarket: {
    ...E_d0ba6efa.createMarket, minBufferBps: [209, "u64"],
  },
  market: {
    ...E_d0ba6efa.market, minBufferBps: [464, "u64"],
  },
} as const;

/** percolator-lean 7a501e72: what is not here is as in 521fd3c2. */
const E_7a501e72 = {
  ...E_521fd3c2,
  revision: "7a501e7246469533e3f81b47efbceee3a740201d",
  code: {
    ...E_521fd3c2.code,
    core: { bytes: 260200, sha256: "4bb51399a2b554d185b2802cb9fbe683bf9bbc5d86d276ca96e814b7717ffdf8" },
  },
  ops: {
    ...E_521fd3c2.ops, closeEmptied: 27,
  },
  portfolio: {
    ...E_521fd3c2.portfolio, bankrupt: [4, "u32"],
  },
} as const;

/** percolator-lean 180dce3e: what is not here is as in 7a501e72. */
const E_180dce3e = {
  ...E_7a501e72,
  revision: "180dce3ece8ade85313d5607bf4f3f2172688afe",
  code: {
    ...E_7a501e72.code,
    core: { bytes: 260296, sha256: "162f869f5a92e4390f02430f44f82d62a53ebd0dd1cb68b3efef909b45636591" },
  },
} as const;

/** percolator-lean 01a93dd3: what is not here is as in 180dce3e. */
const E_01a93dd3 = {
  ...E_180dce3e,
  revision: "01a93dd3c529a0e342ade84b0f5f1d5e8ed68d4f",
  size: {
    ...E_180dce3e.size, adapter: 456,
  },
  code: {
    ...E_180dce3e.code,
    core: { bytes: 260608, sha256: "1c5840cd5428aad17eadea6dc330c897bf655125bdcfa628acbbe32855333eca" },
    adapterProgram: { bytes: 63808, sha256: "28f6d70a0615f1b7c40b27c78c0f0ee31d020332a9cc4991ffc5830afbfc4c3c" },
    matcherProgram: { bytes: 19584, sha256: "51367094c3264c6ec7f0fd600eb9606c45f37e116e9568625c908ff286d65ddd" },
  },
  adapter: {
    pdaBump: [4, "u8"], feedType: [5, "u8"], quoteFeedType: [6, "u8"], flags: [7, "u8"], percProg: [8, "key"], market: [40, "key"],
    feedAccount: [72, "key"], maxFeedAge: [104, "u64"], maxConfBps: [112, "u64"], feedOwner: [120, "key"], feedId: [152, "key"], quoteFeed: [184, "key"],
    quoteFeedOwner: [216, "key"], quoteFeedId: [248, "key"], ewmaAlphaBps: [280, "u64"], average: [288, "u64"], ewmaMaxDevBps: [296, "u64"],
    baseSeen: [304, "u64"], baseLive: [312, "u64"], baseId: [320, "u64"], basePrice: [328, "u64"], baseConf: [336, "u64"], baseTime: [344, "u64"],
    baseLookedAt: [352, "u64"], quoteSeen: [360, "u64"], quoteLive: [368, "u64"], quoteId: [376, "u64"], quotePrice: [384, "u64"], quoteConf: [392, "u64"],
    quoteTime: [400, "u64"], quoteLookedAt: [408, "u64"], dex: [416, "key"], marketId: [448, "u64"],
  },
} as const;

export const ENGINES = { "a6c7e9d1": E_a6c7e9d1, "d0ba6efa": E_d0ba6efa, "521fd3c2": E_521fd3c2, "7a501e72": E_7a501e72, "180dce3e": E_180dce3e, "01a93dd3": E_01a93dd3 } as const;
export type EngineName = keyof typeof ENGINES;
export type Kind = "u8" | "u16" | "u32" | "u64" | "key";
export type Field = readonly [number, Kind];
type First = typeof E_a6c7e9d1;
type Same<G> = { readonly [K in keyof G]: G[K] extends readonly [number, infer T] ? readonly [number, T] : never };
/** Every engine has the fields of the first one, with the same kinds; what only some of them have may be missing. */
export type Engine = {
  readonly revision: string; readonly size: { readonly [K in keyof First["size"]]: number }; readonly createMarketBytes: number;
  readonly code: { readonly [K in keyof First["code"]]: { readonly bytes: number; readonly sha256: string } };
  readonly ops: { readonly [K in keyof First["ops"]]: number } & { readonly closeEmptied?: number };
  readonly createMarket: Same<First["createMarket"]> & { readonly minBufferBps?: readonly [number, "u64"] };
  readonly dex: Same<First["dex"]>;
  readonly market: Same<First["market"]> & { readonly windDownSlot?: readonly [number, "u64"] } & { readonly minBufferBps?: readonly [number, "u64"] };
  readonly portfolio: Same<First["portfolio"]> & { readonly bankrupt?: readonly [number, "u32"] };
  readonly leg: Same<First["leg"]>;
  readonly adapter: Omit<Same<First["adapter"]>, "movedAt"> & Partial<Pick<Same<First["adapter"]>, "movedAt">>;
  readonly propAmm: Same<First["propAmm"]>;
};

/** What settings mean that name no engine: all of them were written when there was only this one. This never changes. */
export const FIRST_ENGINE = "a6c7e9d1" satisfies EngineName;
const said = new Map<string, EngineName>();
export const isEngine = (name: unknown): name is EngineName => typeof name === "string" && Object.hasOwn(ENGINES, name);
/** The program (engine, adapter or PropAMM) at this address belongs to this engine. An unknown name and a second, other answer are errors. */
export function runs(program: string, name: string): void {
  if (!isEngine(name)) throw new Error(`no engine is called ${name}; there are ${Object.keys(ENGINES).join(", ")}`);
  if ((said.get(program) ?? name) !== name) throw new Error(`${program} cannot run ${said.get(program)} and ${name}`);
  said.set(program, name);
}
export const nameOf = (program: string): EngineName => said.get(program) ?? FIRST_ENGINE;
/** The engine of the program that OWNS an account. */
export const engineOf = (program: string): Engine => ENGINES[nameOf(program)];
/** Which engine a compiled program belongs to, or null. The PropAMM is the same file in several of them: then it is the newest. */
export function engineByCode(what: keyof Engine["code"], sha256: string): EngineName | null {
  return (Object.keys(ENGINES) as EngineName[]).reverse().find((n) => ENGINES[n].code[what].sha256 === sha256) ?? null;
}
