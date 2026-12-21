/**
 * Portfolio Advisory — `GET /advisory-plans?type=ROBO|DEFINIT&clientId=` in
 * http mode, the plan fixtures in mock mode.
 *
 * With a client the backend says whether each plan suits them (`suitability`);
 * mock mode keeps the portal's own ceiling rule (`planSuitability`). The plan
 * copy (descriptions, fees, target investors) is the provider's, shown as sent.
 */

import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { apiFetch } from "@/lib/api/http";
import { formatDecimal, formatInteger } from "@/lib/format/number";
import {
  DEFINIT_PLANS,
  type DefinitPlan,
} from "@/features/catalog/robo-advisory/lib/definit-plan-data";
import {
  ROBO_ADVISORY_PLANS,
  type RoboAdvisoryPlan,
  type RoboPlanDetail,
} from "@/features/catalog/robo-advisory/lib/robo-advisory-plan-data";
import type { RoboRiskTier } from "@/features/catalog/robo-advisory/lib/robo-risk-level";

const moneySchema = z.object({ amount: z.string(), currency: z.string() });

const planSchema = z.object({
  planId: z.string(),
  type: z.enum(["ROBO", "DEFINIT"]),
  provider: z.string().nullish(),
  name: z.string(),
  description: z.string().nullish(),
  intro: z.string().nullish(),
  factors: z.array(z.string()).optional(),
  riskTier: z.enum(["LOW", "LOW_MEDIUM", "MEDIUM", "HIGH", "SUPER_HIGH"]),
  seats: z.object({ available: z.number(), total: z.number() }),
  minInvestment: moneySchema,
  topUpMin: moneySchema.nullish(),
  holdingPeriodYears: z.object({ min: z.number(), max: z.number().nullable() }).nullish(),
  dividendPerYearPct: z.number().nullish(),
  maxDrawdownPct: z.number(),
  tradingStyle: z.string().nullish(),
  marketTiming: z.string().nullish(),
  rebalancing: z.string().nullish(),
  knowledgeStyles: z.array(z.string()).optional(),
  targetInvestors: z.array(z.string()).optional(),
  allocation: z.array(z.object({ label: z.string(), pct: z.number() })),
  fees: z.array(z.object({ label: z.string(), value: z.string() })),
  feeFootnote: z.string().nullish(),
  accountOpeningNote: z.string().nullish(),
  suitability: z.enum(["SUITABLE", "EXCEEDS_PROFILE"]).nullish(),
  documents: z.array(z.object({ documentId: z.string(), fileName: z.string() })).optional(),
});
type ApiPlan = z.infer<typeof planSchema>;

const listSchema = z.object({ data: z.array(planSchema) });

const RISK_TIER: Record<ApiPlan["riskTier"], RoboRiskTier> = {
  LOW: "low",
  LOW_MEDIUM: "low-medium",
  MEDIUM: "medium",
  HIGH: "high",
  SUPER_HIGH: "super-high",
};

/** Figma 33787:150290 — the allocation chart's orange scale, largest slice first. */
const ALLOCATION_COLORS = ["#7E2A0C", "#CA3500", "#FF6900", "#FF8904", "#FFD7A8", "#FFF7ED"];

/** 500000 → "500,000" · 1250.5 → "1,250.50". */
const amountText = (amount: string) => {
  const n = Number(amount);
  return Number.isInteger(n) ? formatInteger(n) : formatDecimal(n, 2);
};

/** -10 → "-10%" · -33.2 → "-33.20%" — whole numbers bare, others to two places. */
const pctText = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2)}%`;

/** The plan sheet writes Thai units, whatever the page language (as the design). */
const holdingText = (h: ApiPlan["holdingPeriodYears"]) =>
  !h ? "-" : h.max === null ? `${h.min}+ ปี` : `${h.min} - ${h.max} ปี`;

function detailOf(p: ApiPlan): RoboPlanDetail {
  return {
    topUpMin: p.topUpMin ? `${formatDecimal(Number(p.topUpMin.amount), 2)} บาท` : "-",
    tradingStyle: p.tradingStyle ?? "",
    marketTiming: p.marketTiming ?? "",
    timing: p.rebalancing ?? "",
    knowledgeStyles: p.knowledgeStyles ?? [],
    targetInvestors: p.targetInvestors ?? [],
    allocation: p.allocation.map((a, i) => ({
      label: a.label,
      percent: a.pct,
      color: ALLOCATION_COLORS[Math.min(i, ALLOCATION_COLORS.length - 1)]!,
    })),
    fees: p.fees,
    feeFootnote: p.feeFootnote ?? "",
    accountOpeningNote: p.accountOpeningNote ?? "",
  };
}

/** The card and sheet figures both plan kinds share. */
function common(p: ApiPlan) {
  return {
    id: p.planId,
    name: p.name,
    riskTier: RISK_TIER[p.riskTier],
    availableRoom: `${p.seats.available}/${p.seats.total}`,
    minInvestment: amountText(p.minInvestment.amount),
    holdingPeriod: holdingText(p.holdingPeriodYears),
    maxDrawdown: pctText(p.maxDrawdownPct),
    detail: detailOf(p),
    ...(p.suitability
      ? { suitability: p.suitability === "SUITABLE" ? ("suitable" as const) : ("exceeds" as const) }
      : {}),
    documents: (p.documents ?? []).map((d) => ({ documentId: d.documentId, fileName: d.fileName })),
  };
}

export function toRoboPlan(p: ApiPlan): RoboAdvisoryPlan {
  return {
    ...common(p),
    provider: p.provider ?? "",
    description: p.description ?? "",
    dividendPerYear: p.dividendPerYearPct == null ? "-" : pctText(p.dividendPerYearPct),
  };
}

export function toDefinitPlan(p: ApiPlan): DefinitPlan {
  return { ...common(p), intro: p.intro ?? "", factors: p.factors ?? [] };
}

const plans = (signal: AbortSignal | undefined, type: ApiPlan["type"], clientId: string | null) =>
  apiFetch("/advisory-plans", {
    query: clientId ? { type, clientId } : { type },
    schema: listSchema,
    signal,
  }).then((list) => list.data);

/** The Robo Advisory page's plans, judged for `clientId` when one is selected. */
export const roboAdvisoryPlansEndpoint = defineEndpoint("robo-advisory-plans", {
  mock: (_clientId: string | null): RoboAdvisoryPlan[] => ROBO_ADVISORY_PLANS,
  http: async (signal, clientId: string | null) =>
    (await plans(signal, "ROBO", clientId)).map(toRoboPlan),
});

/** The Definit page's plans, judged for `clientId` when one is selected. */
export const definitPlansEndpoint = defineEndpoint("definit-plans", {
  mock: (_clientId: string | null): DefinitPlan[] => DEFINIT_PLANS,
  http: async (signal, clientId: string | null) =>
    (await plans(signal, "DEFINIT", clientId)).map(toDefinitPlan),
});
