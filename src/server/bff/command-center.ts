/**
 * Command Center (BFF contract): risk alerts and the book-wide call log, each
 * with the client's name joined in from `/clients`. The name join is the part
 * that may fail (`unavailable: ["clientNames"]`); the list itself may not.
 */

import "server-only";
import type { Bff, Up } from "@/server/contract";
import { settle } from "./aggregate";
import { readAllPages } from "./clients";
import type { UpstreamCall } from "./handler";
import { validationFailed } from "./problem";

const PAGE_SIZES = ["10", "25", "50", "100"];

/** `clientId` → display name, or `undefined` when the join failed. */
async function clientNames(
  upstream: UpstreamCall,
): Promise<{ names: Map<string, string> | undefined; unavailable: string[] }> {
  const { values, unavailable } = await settle({
    clientNames: readAllPages<Up<"ClientSummary">>(upstream, "/clients").then(
      (rows) => new Map<string, string>(rows.map((c) => [c.clientId, c.displayName])),
    ),
  });
  return { names: values.clientNames as Map<string, string> | undefined, unavailable };
}

/** `GET /api/v1/risk-alerts`. */
export async function listRiskAlerts(
  upstream: UpstreamCall,
  search: URLSearchParams,
): Promise<Bff<"RiskAlertViewList">> {
  const query: Record<string, string> = {};
  for (const key of ["category", "severity"]) {
    const value = search.get(key);
    if (value) query[key] = value;
  }
  const [alerts, { names, unavailable }] = await Promise.all([
    upstream<Up<"RiskAlertList">>({ method: "GET", path: "/risk-alerts", query }),
    clientNames(upstream),
  ]);
  return {
    data: alerts.data.map((a) => ({
      ...a,
      // Null when the alert has no client, or the names could not be loaded.
      clientName: a.clientId && names ? (names.get(a.clientId) ?? a.clientId) : null,
    })),
    asOf: alerts.asOf,
    unavailable,
  };
}

/** `POST /api/v1/risk-alerts/{alertId}/acknowledgements` — passed through. */
export async function acknowledgeRiskAlert(
  upstream: UpstreamCall,
  alertId: string,
  body: Partial<Up<"AcknowledgeRiskAlertRequest">>,
): Promise<Up<"RiskAcknowledgement">> {
  if (typeof body.severity !== "string") {
    throw validationFailed("severity", "REQUIRED", "give severity");
  }
  if (typeof body.dueZone !== "string") {
    throw validationFailed("dueZone", "REQUIRED", "give dueZone");
  }
  return upstream<Up<"RiskAcknowledgement">>({
    method: "POST",
    path: `/risk-alerts/${encodeURIComponent(alertId)}/acknowledgements`,
    body: { severity: body.severity, dueZone: body.dueZone },
  });
}

/** `GET /api/v1/call-logs?clientId=&limit=&offset=`. */
export async function listCallLogs(
  upstream: UpstreamCall,
  search: URLSearchParams,
): Promise<Bff<"CallLogViewPage">> {
  const limit = search.get("limit") ?? "10";
  if (!PAGE_SIZES.includes(limit)) {
    throw validationFailed("limit", "INVALID", "limit must be 10, 25, 50 or 100");
  }
  const offset = search.get("offset") ?? "0";
  if (!/^\d+$/.test(offset))
    throw validationFailed("offset", "INVALID", "offset must be 0 or more");
  const clientId = search.get("clientId");
  const [calls, { names, unavailable }] = await Promise.all([
    upstream<Up<"CallLogPage">>({
      method: "GET",
      path: "/call-logs",
      query: { limit, offset, ...(clientId && { clientId }) },
    }),
    clientNames(upstream),
  ]);
  return {
    data: calls.data.map((c) => ({ ...c, clientName: names?.get(c.clientId) ?? c.clientId })),
    page: calls.page,
    unavailable,
  };
}
