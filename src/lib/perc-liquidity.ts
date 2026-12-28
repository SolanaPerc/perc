import { z } from "zod";

const address = z.string().trim().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "Enter a Solana wallet address.");
const email = z.email();
export const percLiquidityRequestSchema = z.object({
  id: z.uuid(),
  wallet: address,
  contact: z.string().trim().min(2).max(254).refine((v) => /^@[A-Za-z0-9_]{1,15}$/.test(v) || email.safeParse(v).success, "Enter an email address or an X handle starting with @."),
  market: z.union([z.literal(""), address]),
  currency: z.enum(["USDC", "PERC"]),
  amount: z.string().trim().regex(/^\d{1,12}(?:\.\d{1,6})?$/, "Enter a positive amount with up to 6 decimal places.").refine((v) => Number(v) > 0 && Number(v) <= 999999999999, "Enter an amount above zero and at most 999,999,999,999."),
  message: z.string().trim().max(1000),
  acceptsRisks: z.literal(true, { error: "Acknowledge the risks before requesting access." }),
  trap: z.string().max(200).default(""),
});
export type PercLiquidityRequest = z.infer<typeof percLiquidityRequestSchema>;

export function percLiquidityMarketProblem(input: Pick<PercLiquidityRequest, "market" | "currency">, market: { coin: string; pool: string | null } | null, currencyCoin: string): string | null {
  if (!input.market) return null;
  if (!market?.pool) return "Choose a listed market with a verified pool, or select Any future pool.";
  return market.coin !== currencyCoin ? "Choose the currency used by this market’s pool." : null;
}