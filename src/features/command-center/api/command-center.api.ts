/**
 * Command Center data — `GET /risk-alerts` (+ acknowledge) and `GET /call-logs`
 * in http mode, the fixtures in mock mode.
 *
 * The screens keep the shapes they had (`RiskAlert`, `CallLogEntry`). What the
 * contract leaves out (decision log 2026-12-14) arrives empty: `ruleCode` and
 * `recommendedAction` — nothing draws them except the CTA's Lorem ipsum toast.
 */

import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { apiFetch } from "@/lib/api/http";
import { reportError } from "@/lib/report-error";
import { formatThbWhole } from "@/lib/client-utils";
import { zoneForDays } from "@/lib/notification-zones";
import { mockNBAActions } from "@/mocks/mock-data";
import { mockRiskAlerts } from "@/mocks/risk-mock-data";
import { CALL_LOG_DATA } from "@/mocks/call-log-data";
import { callLogSchema, toCallLogEntry } from "@/features/clients/api/client-kyc.api";
import type { CallLogEntry } from "@/types/call-log";
import type { RiskAlert, RiskAlertCategory, RiskAlertKind, RiskSeverity } from "@/types/risk-alert";

/** AI next-best actions across the IC's book. */
export const nbaActionsEndpoint = defineEndpoint("nba-actions", {
  mock: () => mockNBAActions,
});

// ── Risk alerts ─────────────────────────────────────────────────────────────

const severitySchema = z.enum(["CRITICAL", "WARNING", "WATCH"]);
const dueZoneSchema = z.enum([
  "OVERDUE",
  "TODAY",
  "TOMORROW",
  "THIS_WEEK",
  "NEXT_2_WEEKS",
  "LATER",
  "NONE",
]);
type DueZone = z.infer<typeof dueZoneSchema>;

const riskAlertSchema = z.object({
  id: z.string(),
  kind: z.string(),
  category: z.string(),
  severity: severitySchema,
  title: z.string(),
  message: z.string(),
  metrics: z.array(
    z.object({
      label: z.string(),
      value: z.string().nullish(),
      amount: z.object({ amount: z.string(), currency: z.string() }).nullish(),
      emphasis: z.boolean(),
    }),
  ),
  clientId: z.string().nullish(),
  clientName: z.string().nullish(),
  accountLabel: z.string().nullish(),
  contactAllowed: z.boolean(),
  contactNote: z.string().nullish(),
  dismissible: z.boolean(),
  detectedAt: z.string(),
  dueDate: z.string().nullish(),
  acknowledgement: z.object({ severity: severitySchema, dueZone: dueZoneSchema }).nullish(),
});

const riskAlertListSchema = z.object({
  data: z.array(riskAlertSchema),
  unavailable: z.array(z.string()),
});

const kebab = (code: string) => code.toLowerCase().replace(/_/g, "-");

/** Whole days from today (local) to an ISO day — negative once passed. Same sum as the fixtures. */
function daysFromToday(isoDay: string): number {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const [y, m, d] = isoDay.split("-").map(Number) as [number, number, number];
  return Math.round((new Date(y, m - 1, d).getTime() - today.getTime()) / 86_400_000);
}

/** The contract's due zone ↔ the band `riskAckId` writes. */
const BAND_OF_ZONE: Record<DueZone, string> = {
  OVERDUE: "overdue",
  TODAY: "today",
  TOMORROW: "tomorrow",
  THIS_WEEK: "thisWeek",
  NEXT_2_WEEKS: "next2Weeks",
  LATER: "far",
  NONE: "nodate",
};

/** The due zone an alert is in now, as the contract counts it (`riskAckId`'s band). */
export function dueZoneOf({ daysLeft }: Pick<RiskAlert, "daysLeft">): DueZone {
  if (daysLeft === null) return "NONE";
  if (daysLeft < 0) return "OVERDUE";
  if (daysLeft === 0) return "TODAY";
  if (daysLeft === 1) return "TOMORROW";
  if (daysLeft <= 7) return "THIS_WEEK";
  if (daysLeft <= 15) return "NEXT_2_WEEKS";
  return "LATER";
}

function toRiskAlert(a: z.infer<typeof riskAlertSchema>): RiskAlert {
  const dueDate = a.dueDate ?? null;
  const daysLeft = dueDate === null ? null : daysFromToday(dueDate);
  const severity = a.severity.toLowerCase() as RiskSeverity;
  return {
    id: a.id,
    kind: kebab(a.kind) as RiskAlertKind,
    category: a.category.toLowerCase() as RiskAlertCategory,
    severity,
    ruleCode: "",
    title: a.title,
    message: a.message,
    metrics: a.metrics.map((m) => {
      const amountThb = m.amount ? Number(m.amount.amount) : null;
      return {
        label: m.label,
        value: amountThb === null ? (m.value ?? "") : formatThbWhole(amountThb),
        amountThb,
        emphasis: m.emphasis,
      };
    }),
    recommendedAction: "",
    clientId: a.clientId ?? null,
    clientName: a.clientName ?? a.clientId ?? "ยังระบุตัวตนไม่ได้",
    accountLabel: a.accountLabel ?? null,
    contactAllowed: a.contactAllowed,
    contactNote: a.contactNote ?? null,
    dismissible: a.dismissible,
    detectedAt: a.detectedAt,
    dueDate,
    daysLeft,
    zone: daysLeft === null ? null : zoneForDays(daysLeft),
    acknowledgedAs: a.acknowledgement
      ? `risk:${a.id}:${a.acknowledgement.severity.toLowerCase()}:${BAND_OF_ZONE[a.acknowledgement.dueZone]}`
      : null,
  };
}

/**
 * Every open risk & compliance finding across the book, in authored order.
 * Critical findings are a push-tier feed (docs/api-by-page.md).
 */
export const riskAlertsEndpoint = defineEndpoint("risk-alerts", {
  mock: () => mockRiskAlerts,
  http: async (signal) => {
    const list = await apiFetch("/risk-alerts", { schema: riskAlertListSchema, signal });
    if (list.unavailable.length) {
      // Names fall back to the client id; nothing on screen says why yet.
      reportError("risk alerts: parts unavailable", list.unavailable.join(", "));
    }
    return list.data.map(toRiskAlert);
  },
});

/** `POST /risk-alerts/{id}/acknowledgements` with the severity and due zone the IC saw. */
export async function acknowledgeRiskAlertRequest(alert: RiskAlert): Promise<void> {
  await apiFetch(`/risk-alerts/${encodeURIComponent(alert.id)}/acknowledgements`, {
    method: "POST",
    body: { severity: alert.severity.toUpperCase(), dueZone: dueZoneOf(alert) },
  });
}

// ── Book-wide call log ──────────────────────────────────────────────────────

/** One logged call and whose it was. `clientName` comes from the BFF in http mode. */
export type BookCall = { clientId: string; clientName?: string; entry: CallLogEntry };

const callLogPageSchema = z.object({
  data: z.array(callLogSchema.extend({ clientId: z.string(), clientName: z.string() })),
  page: z.object({ total: z.number() }),
  unavailable: z.array(z.string()),
});

/** The largest page the contract allows. */
const PAGE = 100;
/** Guards against a backend whose `total` never stops growing. */
const MAX_PAGES = 50;

/**
 * Every call across the book, newest first. Read whole — the page filters by
 * client, counts and pages in the browser, as it always has.
 */
export const bookCallLogEndpoint = defineEndpoint("book-call-log", {
  mock: (): BookCall[] =>
    Object.entries(CALL_LOG_DATA).flatMap(([clientId, entries]) =>
      entries.map((entry) => ({ clientId, entry })),
    ),
  http: async (signal): Promise<BookCall[]> => {
    const calls: BookCall[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const result = await apiFetch("/call-logs", {
        query: { limit: PAGE, offset: page * PAGE },
        schema: callLogPageSchema,
        signal,
      });
      if (result.unavailable.length) {
        reportError("call log: parts unavailable", result.unavailable.join(", "));
      }
      calls.push(
        ...result.data.map((c) => ({
          clientId: c.clientId,
          clientName: c.clientName,
          entry: toCallLogEntry(c),
        })),
      );
      if (calls.length >= result.page.total || result.data.length === 0) return calls;
    }
    throw new Error(`/call-logs: more than ${MAX_PAGES} pages`);
  },
});
