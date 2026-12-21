/**
 * Full Profile → Overview — `GET /clients/{id}/overview` in http mode, the
 * client-detail fixture in mock mode.
 *
 * The aggregate may leave sections out (`unavailable`); each comes back here as
 * `null` so its card can show an error instead of an empty state. The cards
 * keep the shapes they had: holdings as display strings (`"฿ 85M"`), the
 * timeline as label / description / `"May 26"` / dot colour.
 */

import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { apiFetch } from "@/lib/api/http";
import { ASSET_CLASS, formatAumThb } from "@/lib/client-utils";
import { clientDetailById } from "@/features/client-profile/lib/client-detail-data";
import type { ClientActivity, ClientHolding } from "@/types/client";

const assetClassSchema = z.enum([
  "THAI_EQUITY",
  "GLOBAL_EQUITY",
  "MUTUAL_FUND",
  "FIXED_INCOME",
  "GLOBAL_BOND",
  "STRUCTURED_PRODUCT",
  "DERIVATIVES",
  "CASH",
  "OTHER",
]);

const activityTypeSchema = z.enum([
  "CALL",
  "MEETING",
  "PROPOSAL_SENT",
  "ORDER",
  "KYC_REMINDER",
  "COMPLIANCE_ALERT",
  "PORTFOLIO_REVIEW",
  "OTHER",
]);

const overviewSchema = z.object({
  client: z.object({
    allocation: z.array(z.object({ assetClass: assetClassSchema, pct: z.number() })),
  }),
  topHoldings: z
    .array(
      z.object({
        name: z.string(),
        valueThb: z.number(),
        unrealizedPlThb: z.number().optional(),
        unrealizedPlPct: z.number(),
        portfolioPct: z.number(),
      }),
    )
    .optional(),
  recentActivity: z
    .array(
      z.object({
        type: activityTypeSchema,
        title: z.string(),
        description: z.string().nullish(),
        occurredAt: z.string(),
      }),
    )
    .optional(),
  unavailable: z.array(z.string()),
});

type OverviewWire = z.infer<typeof overviewSchema>;

/** What the Overview tab reads. `null` = that section could not be loaded. */
export type ClientOverview = {
  allocationSlices: { label: string; percent: number }[] | null;
  topHoldings: ClientHolding[] | null;
  recentActivity: ClientActivity[] | null;
};

/** The allocation slices are keyed by the data's Thai labels (see `ASSET_CLASS`). */
const ASSET_LABEL: Record<z.infer<typeof assetClassSchema>, string> = {
  CASH: ASSET_CLASS.cash,
  THAI_EQUITY: ASSET_CLASS.thaiStock,
  GLOBAL_EQUITY: ASSET_CLASS.foreignStock,
  STRUCTURED_PRODUCT: ASSET_CLASS.structuredBond,
  MUTUAL_FUND: ASSET_CLASS.mutualFund,
  FIXED_INCOME: ASSET_CLASS.bond,
  DERIVATIVES: ASSET_CLASS.derivatives,
  GLOBAL_BOND: ASSET_CLASS.foreignBond,
  OTHER: "อื่น ๆ",
};

/** One dot colour per kind of activity (the fixture picks one per entry). */
const ACTIVITY_DOT: Record<z.infer<typeof activityTypeSchema>, string> = {
  CALL: "bg-[var(--bg-success-primary)]",
  MEETING: "bg-[var(--bg-success-primary)]",
  PROPOSAL_SENT: "bg-[var(--bg-brand-primary)]",
  ORDER: "bg-[var(--bg-success-primary)]",
  KYC_REMINDER: "bg-[var(--bg-warning-primary)]",
  COMPLIANCE_ALERT: "bg-[var(--bg-danger-primary)]",
  PORTFOLIO_REVIEW: "bg-[var(--bg-default-secondary-medium)]",
  OTHER: "bg-[var(--bg-default-secondary-medium)]",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** `"May 26"` (Bangkok) — the timeline's own short date. */
function monthDay(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Bangkok",
    day: "numeric",
    month: "numeric",
  }).formatToParts(new Date(iso));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return `${MONTHS[get("month") - 1] ?? ""} ${get("day")}`;
}

/** `+12.4M` style: `"+฿ 12.4M"`, `"-฿ 1.2M"`, `"฿ 0"`. */
function signedMillions(thb: number): string {
  if (thb === 0) return "฿ 0";
  return `${thb > 0 ? "+" : "-"}฿ ${(Math.abs(thb) / 1_000_000).toFixed(1)}M`;
}

const signedPct = (pct: number) =>
  `${pct > 0 ? "+" : pct < 0 ? "-" : ""}${Math.abs(pct).toFixed(1)}%`;

function toOverview(wire: OverviewWire): ClientOverview {
  const missing = new Set(wire.unavailable);
  return {
    allocationSlices: missing.has("allocation")
      ? null
      : wire.client.allocation.map((slice) => ({
          label: ASSET_LABEL[slice.assetClass],
          percent: slice.pct,
        })),
    topHoldings: wire.topHoldings
      ? wire.topHoldings.map((h) => {
          const pl = h.unrealizedPlThb ?? 0;
          return {
            asset: h.name,
            value: formatAumThb(h.valueThb),
            pnl: signedMillions(pl),
            pnlPct: signedPct(h.unrealizedPlPct),
            positive: pl >= 0,
            pct: `${h.portfolioPct.toFixed(1)}%`,
          };
        })
      : null,
    recentActivity: wire.recentActivity
      ? wire.recentActivity.map((a) => ({
          label: a.title,
          description: a.description ?? "",
          date: monthDay(a.occurredAt),
          dotColor: ACTIVITY_DOT[a.type],
        }))
      : null,
  };
}

/** Allocation, Top Holdings and Recent Activity of one client. */
export const clientOverviewEndpoint = defineEndpoint("client-overview", {
  mock: (clientId: string): ClientOverview => {
    const detail = clientDetailById[clientId];
    // The record's own slices when it has them, else `allocationData` — what
    // the tab has always fallen back to. No record: every section empty.
    return {
      allocationSlices:
        detail?.assetSummary?.allocationSlices ??
        (detail?.allocationData ?? []).map((s) => ({ label: s.name, percent: s.value })),
      topHoldings: detail?.topHoldings ?? [],
      recentActivity: detail?.recentActivity ?? [],
    };
  },
  http: async (signal, clientId: string) =>
    toOverview(
      await apiFetch(`/clients/${encodeURIComponent(clientId)}/overview`, {
        schema: overviewSchema,
        signal,
      }),
    ),
});
