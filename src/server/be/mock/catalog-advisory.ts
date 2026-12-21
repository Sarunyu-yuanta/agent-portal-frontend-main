/**
 * Mock backend — Portfolio Advisory plans (docs/api/openapi/upstream/paths/catalog.yaml):
 * `GET /v1/advisory-plans?type=ROBO|DEFINIT&clientId=`.
 *
 * Plans come from the Robo / Definit fixtures, their figures turned back into
 * the contract's numbers ("500,000" → 500000, "3 - 5 ปี" → 3–5 years). With a
 * client, `suitability` follows the portal's ceiling rule (`planSuitability`)
 * — the rule the backend owns from now on (Q-PC-15).
 */

import type { Up } from "@/server/contract";
import {
  DEFINIT_PLANS,
  type DefinitPlan,
} from "@/features/catalog/robo-advisory/lib/definit-plan-data";
import { planSuitability } from "@/features/catalog/robo-advisory/lib/portfolio-advisory-client";
import {
  ROBO_ADVISORY_PLANS,
  type RoboAdvisoryPlan,
} from "@/features/catalog/robo-advisory/lib/robo-advisory-plan-data";
import type { RoboRiskTier } from "@/features/catalog/robo-advisory/lib/robo-risk-level";
import { requireAccessToken } from "./auth";
import { advisoryPlanDocuments } from "./document-refs";
import { myClient } from "./orders-state";
import { ok, problem, type MockContext, type MockRoutes } from "./router";

type Plan = Up<"AdvisoryPlan">;

const RISK_TIER: Record<RoboRiskTier, Plan["riskTier"]> = {
  low: "LOW",
  "low-medium": "LOW_MEDIUM",
  medium: "MEDIUM",
  high: "HIGH",
  "super-high": "SUPER_HIGH",
};

/** "100,000.00 บาท" → 100000 · "500,000" → 500000. */
const amount = (text: string) => Number(text.replace(/[^\d.]/g, ""));
const thb = (n: number) => ({ amount: n.toFixed(2), currency: "THB" });
/** "-33.20%" → -33.2. */
const pct = (text: string) => Number(text.replace(/[%\s]/g, ""));
/** "3 - 5 ปี" / "3-5 ปี" → { min: 3, max: 5 }. */
function years(text: string): Plan["holdingPeriodYears"] {
  const m = /^(\d+)\s*-\s*(\d+)/.exec(text.trim());
  return m ? { min: Number(m[1]), max: Number(m[2]) } : null;
}
const orNull = (text: string) => (text.trim() ? text : null);

function common(p: RoboAdvisoryPlan | DefinitPlan) {
  const [available, total] = p.availableRoom.split("/").map(Number);
  return {
    planId: p.id,
    name: p.name,
    riskTier: RISK_TIER[p.riskTier],
    seats: { available: available!, total: total! },
    minInvestment: thb(amount(p.minInvestment)),
    topUpMin: thb(amount(p.detail.topUpMin)),
    holdingPeriodYears: years(p.holdingPeriod),
    maxDrawdownPct: pct(p.maxDrawdown),
    tradingStyle: orNull(p.detail.tradingStyle),
    marketTiming: orNull(p.detail.marketTiming),
    rebalancing: orNull(p.detail.timing),
    knowledgeStyles: p.detail.knowledgeStyles,
    targetInvestors: p.detail.targetInvestors,
    allocation: p.detail.allocation.map((a) => ({ label: a.label, pct: a.percent })),
    fees: p.detail.fees,
    feeFootnote: orNull(p.detail.feeFootnote),
    accountOpeningNote: orNull(p.detail.accountOpeningNote),
    documents: advisoryPlanDocuments(p.id),
  };
}

const roboPlan = (p: RoboAdvisoryPlan): Plan => ({
  ...common(p),
  type: "ROBO",
  provider: p.provider,
  description: p.description,
  intro: null,
  factors: [],
  dividendPerYearPct: pct(p.dividendPerYear),
});

const definitPlan = (p: DefinitPlan): Plan => ({
  ...common(p),
  type: "DEFINIT",
  provider: null,
  description: null,
  intro: p.intro,
  factors: p.factors,
  dividendPerYearPct: null,
});

let all: Plan[] | undefined;
const plans = () =>
  (all ??= [...ROBO_ADVISORY_PLANS.map(roboPlan), ...DEFINIT_PLANS.map(definitPlan)]);

/** Every plan file — what `documents.ts` serves. */
export const advisoryDocuments = () => plans().flatMap((p) => p.documents ?? []);

const TIER_OF: Record<Plan["riskTier"], RoboRiskTier> = {
  LOW: "low",
  LOW_MEDIUM: "low-medium",
  MEDIUM: "medium",
  HIGH: "high",
  SUPER_HIGH: "super-high",
};

function invalid(ctx: MockContext, field: string, message: string) {
  return problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
    errors: [{ field, code: "INVALID", message }],
  });
}

export const catalogAdvisoryRoutes: MockRoutes = {
  "GET /advisory-plans": (ctx) => {
    requireAccessToken(ctx);
    const type = String(ctx.query?.type ?? "");
    if (type !== "ROBO" && type !== "DEFINIT")
      throw invalid(ctx, "type", "type must be ROBO or DEFINIT");
    const clientId = ctx.query?.clientId ? String(ctx.query.clientId) : undefined;
    const client = clientId ? myClient(clientId) : undefined;
    if (clientId && !client) {
      throw problem(403, "CLIENT_NOT_IN_BOOK", "Client not in your book", ctx.requestId);
    }
    const data = plans()
      .filter((p) => p.type === type)
      .map((p) =>
        client
          ? {
              ...p,
              suitability:
                planSuitability(client, TIER_OF[p.riskTier]) === "suitable"
                  ? ("SUITABLE" as const)
                  : ("EXCEEDS_PROFILE" as const),
            }
          : p,
      );
    return ok({ data });
  },
};
