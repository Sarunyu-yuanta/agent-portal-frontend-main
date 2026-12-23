/**
 * Mock upstream: Command Center — risk alerts (`/v1/risk-alerts`, with the
 * IC's acknowledgements) and the book-wide call log (`/v1/call-logs`).
 *
 * Alerts come from the seeds mock mode shows (`risk-alerts.json` through
 * `buildMockRiskAlerts`), stamped afresh on every request so "detected 3 hours
 * ago" stays 3 hours. Acknowledgements are held in process per employee until
 * the server restarts.
 *
 * The call log reads `CALL_LOG_DATA` directly — not `getCallLogs`, whose
 * stand-in calls for a client with none would be counted once per client (the
 * reason `buildCallLog` reads it directly too).
 */

import type { Up } from "@/server/contract";
import { buildMockRiskAlerts } from "@/mocks/risk-mock-data";
import { CALL_LOG_DATA } from "@/mocks/call-log-data";
import { mockClients } from "@/mocks/mock-data";
import type { RiskAlert } from "@/types/risk-alert";
import { requireAccessToken } from "./auth";
import { mockTable, resetMockTable } from "./db";
import { offsetPage } from "./catalog";
import { toCallLog } from "./orders-state";
import { ok, problem, type MockContext, type MockRoutes } from "./router";

type Ack = Up<"RiskAcknowledgement">;
type DueZone = Up<"DueZone">;
type Severity = Up<"RiskSeverity">;

const IN_BOOK = new Set(mockClients.map((c) => c.id));
const SEVERITIES: Severity[] = ["CRITICAL", "WARNING", "WATCH"];
const ZONES: DueZone[] = [
  "OVERDUE",
  "TODAY",
  "TOMORROW",
  "THIS_WEEK",
  "NEXT_2_WEEKS",
  "LATER",
  "NONE",
];
const PAGE_SIZES = [10, 25, 50, 100];

/** employeeId → alertId → the IC's last acknowledgement. */
const acksTable = mockTable("risk-alert-acks", () => new Map<string, Map<string, Ack>>());

/** Tests only: nothing acknowledged. */
export function resetMockRiskAlertsForTests() {
  resetMockTable("risk-alert-acks");
}

const upper = (code: string) => code.toUpperCase().replace(/-/g, "_");

function toUpstream(alert: RiskAlert, ack: Ack | undefined): Up<"RiskAlert"> {
  return {
    id: alert.id,
    kind: upper(alert.kind) as Up<"RiskAlertKind">,
    category: upper(alert.category) as Up<"RiskAlertCategory">,
    severity: upper(alert.severity) as Severity,
    title: alert.title,
    message: alert.message,
    metrics: alert.metrics.map((m) => ({
      label: m.label,
      value: m.amountThb === null ? m.value : null,
      amount: m.amountThb === null ? null : { amount: String(m.amountThb), currency: "THB" },
      emphasis: m.emphasis,
    })),
    clientId: alert.clientId,
    accountLabel: alert.accountLabel,
    contactAllowed: alert.contactAllowed,
    contactNote: alert.contactNote,
    dismissible: alert.dismissible,
    detectedAt: alert.detectedAt,
    dueDate: alert.dueDate,
    acknowledgement: ack ?? null,
  };
}

const list = (value: unknown) =>
  value === undefined || value === ""
    ? undefined
    : String(value)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

function invalid(ctx: MockContext, field: string, message: string) {
  return problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
    errors: [{ field, code: "INVALID", message }],
  });
}

export const commandCenterRoutes: MockRoutes = {
  "GET /risk-alerts": (ctx) => {
    const mine = acksTable().get(requireAccessToken(ctx));
    const categories = list(ctx.query?.category);
    const severities = list(ctx.query?.severity);
    const data = buildMockRiskAlerts()
      .filter((a) => !a.clientId || IN_BOOK.has(a.clientId))
      .map((a) => toUpstream(a, mine?.get(a.id)))
      .filter((a) => !categories || categories.includes(a.category))
      .filter((a) => !severities || severities.includes(a.severity));
    const body: Up<"RiskAlertList"> = { data, asOf: new Date().toISOString() };
    return ok(body);
  },

  "POST /risk-alerts/{alertId}/acknowledgements": (ctx) => {
    const employeeId = requireAccessToken(ctx);
    const alert = buildMockRiskAlerts().find((a) => a.id === ctx.params.alertId);
    if (!alert || (alert.clientId && !IN_BOOK.has(alert.clientId))) {
      throw problem(404, "ALERT_NOT_FOUND", "Not found", ctx.requestId);
    }
    const given = (ctx.body && typeof ctx.body === "object" ? ctx.body : {}) as Partial<
      Up<"AcknowledgeRiskAlertRequest">
    >;
    if (!SEVERITIES.includes(given.severity as Severity)) {
      throw invalid(ctx, "severity", "severity must be CRITICAL, WARNING or WATCH");
    }
    if (!ZONES.includes(given.dueZone as DueZone)) {
      throw invalid(ctx, "dueZone", "dueZone must be a DueZone");
    }
    if (!alert.dismissible) {
      throw problem(422, "ALERT_NOT_DISMISSIBLE", "Unprocessable entity", ctx.requestId, {
        detail: "This alert is closed by the desk or Compliance, not acknowledged.",
      });
    }
    const ack: Ack = {
      acknowledgedAt: new Date().toISOString(),
      severity: given.severity as Severity,
      dueZone: given.dueZone as DueZone,
    };
    const acks = acksTable();
    let mine = acks.get(employeeId);
    if (!mine) acks.set(employeeId, (mine = new Map()));
    mine.set(alert.id, ack);
    return ok(ack, 201);
  },

  "GET /call-logs": (ctx) => {
    requireAccessToken(ctx);
    const clientId = ctx.query?.clientId ? String(ctx.query.clientId) : undefined;
    if (clientId && !IN_BOOK.has(clientId)) {
      throw problem(403, "CLIENT_NOT_IN_BOOK", "Forbidden", ctx.requestId, {
        detail: `Client ${clientId} is not in your book.`,
      });
    }
    const limit = ctx.query?.limit === undefined ? 10 : Number(ctx.query.limit);
    if (!PAGE_SIZES.includes(limit)) throw invalid(ctx, "limit", "limit must be 10, 25, 50 or 100");
    const rows: Up<"CallLog">[] = Object.entries(CALL_LOG_DATA)
      .filter(([id]) => IN_BOOK.has(id) && (!clientId || id === clientId))
      .flatMap(([id, calls]) => calls.map((call) => ({ ...toCallLog(call), clientId: id })))
      // Stable, so calls at the same minute keep the order `buildCallLog` gives them.
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    const page: Up<"CallLogPage"> = offsetPage(rows, {
      ...ctx,
      query: { ...ctx.query, limit },
    });
    return ok(page);
  },
};
