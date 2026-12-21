// @vitest-environment node
/**
 * Command Center, http mode: risk alerts (+ acknowledge) and the book-wide call
 * log through the BFF routes and the mock backend, against mock mode.
 *
 * Every alert and every call must match mock mode, except (decision log
 * 2026-12-21, Command Center round 1):
 * - `ruleCode` and `recommendedAction` are empty (not in the contract); only the
 *   CTA's Lorem ipsum toast prints the rule code
 * - `detectedAt` is stamped by the backend when it answers, so it is the mock's
 *   to within the test's own running time
 * - an acknowledgement is the backend's (`acknowledgedAs`), not a stored preference
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import { resetMockRiskAlertsForTests } from "@/server/be/mock/command-center";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as alertsRoute from "@/app/api/v1/risk-alerts/route";
import * as ackRoute from "@/app/api/v1/risk-alerts/[alertId]/acknowledgements/route";
import * as callLogsRoute from "@/app/api/v1/call-logs/route";
import { expectContract } from "@/server/testing/contract";
import { mockClients } from "@/mocks/mock-data";
import { buildCallLog } from "@/features/command-center/lib/call-log-feed";
import { riskAckId } from "@/features/command-center/lib/risk-feed";
import type * as CommandCenterApi from "@/features/command-center/api/command-center.api";

type Handler = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;

let cookie = "";
let requested: string[] = [];

async function browserFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(new URL(String(input), "http://localhost"), init);
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  if (cookie) headers.set("cookie", cookie);
  if (request.method !== "GET") headers.set("origin", "http://localhost");
  const text = request.method === "GET" ? undefined : await request.text();
  const forward = new Request(request.url, { method: request.method, headers, body: text });
  let handler: Handler | undefined;
  let params: Record<string, string> = {};
  const ack = /^\/api\/v1\/risk-alerts\/([^/]+)\/acknowledgements$/.exec(url.pathname);
  if (url.pathname === "/api/v1/session") handler = sessionRoute.POST as Handler;
  else if (url.pathname === "/api/v1/risk-alerts") handler = alertsRoute.GET as Handler;
  else if (url.pathname === "/api/v1/call-logs") handler = callLogsRoute.GET as Handler;
  else if (ack) {
    handler = ackRoute.POST as Handler;
    params = { alertId: decodeURIComponent(ack[1]!) };
  }
  if (url.pathname !== "/api/v1/session")
    requested.push(`${request.method} ${url.pathname}${url.search}`);
  if (!handler) return new Response(null, { status: 404 });
  const response = await handler(forward, { params: Promise.resolve(params) });
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0] ?? "";
  return response;
}

async function signIn() {
  vi.resetModules();
  const auth = await import("@/features/auth/api/auth.api");
  await auth.signIn({ identifier: "100234", password: "correct-horse" });
  requested = [];
  return import("@/features/command-center/api/command-center.api");
}

/** The same endpoints answered from the fixtures (mock mode). */
async function mockApi(): Promise<typeof CommandCenterApi> {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "mock");
  vi.resetModules();
  const api = await import("@/features/command-center/api/command-center.api");
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "http");
  return api;
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "http");
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "/api/v1");
  vi.stubGlobal("fetch", browserFetch);
  cookie = "";
  resetServerEnvForTests();
  resetSessionStoreForTests();
  resetMockRiskAlertsForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Command Center — risk alerts in http mode", () => {
  it("match mock mode alert by alert", async () => {
    const mock = await mockApi();
    const api = await signIn();
    const want = mock.riskAlertsEndpoint.peek([])!;
    const got = await api.riskAlertsEndpoint.fetch([]);
    expect(got.map((a) => a.id)).toEqual(want.map((a) => a.id));
    for (const [i, alert] of got.entries()) {
      const w = want[i]!;
      const strip = ({
        ruleCode: _r,
        recommendedAction: _a,
        detectedAt: _d,
        acknowledgedAs: _k,
        ...rest
      }: typeof alert) => rest;
      expect(strip(alert), alert.id).toEqual(strip(w));
      expect(Math.abs(Date.parse(alert.detectedAt) - Date.parse(w.detectedAt))).toBeLessThan(
        60_000,
      );
      expect(alert.acknowledgedAs, alert.id).toBeNull();
    }
  });

  it("an acknowledgement comes back as the row's own ack id, and only for that row", async () => {
    const api = await signIn();
    const before = await api.riskAlertsEndpoint.fetch([]);
    for (const id of ["ra-02", "ra-10", "ra-17"]) {
      await api.acknowledgeRiskAlertRequest(before.find((a) => a.id === id)!);
    }
    expect(requested.filter((r) => r.startsWith("POST"))).toEqual([
      "POST /api/v1/risk-alerts/ra-02/acknowledgements",
      "POST /api/v1/risk-alerts/ra-10/acknowledgements",
      "POST /api/v1/risk-alerts/ra-17/acknowledgements",
    ]);
    const after = await api.riskAlertsEndpoint.fetch([]);
    for (const alert of after) {
      const acknowledged = ["ra-02", "ra-10", "ra-17"].includes(alert.id);
      expect(alert.acknowledgedAs, alert.id).toBe(acknowledged ? riskAckId(alert) : null);
    }
  });

  it("an alert the IC may not close is refused (422)", async () => {
    const api = await signIn();
    const locked = (await api.riskAlertsEndpoint.fetch([])).find((a) => a.id === "ra-01")!;
    await expect(api.acknowledgeRiskAlertRequest(locked)).rejects.toMatchObject({ status: 422 });
  });

  it("GET /risk-alerts answers in the contract's shape with names joined", async () => {
    await signIn();
    const res = await fetch("/api/v1/risk-alerts");
    const view = await res.json();
    expectContract("bff", { path: "/risk-alerts", method: "get", status: 200 }, view);
    const names = new Map(mockClients.map((c) => [c.id, c.name]));
    for (const a of view.data) expect(a.clientName).toBe(names.get(a.clientId));
  });

  it("a failed name join is named in `unavailable` and leaves names null", async () => {
    const { mockUpstream } = await import("@/server/be/mock");
    const { listRiskAlerts, listCallLogs } = await import("@/server/bff/command-center");
    const { problem } = await import("@/server/be/mock/router");
    const token = (
      await mockUpstream({
        method: "POST",
        path: "/auth/token",
        body: { employeeId: "100234", password: "correct-horse" },
        requestId: "t-1",
      })
    ).body as { accessToken: string };
    const upstream = (async (request: Parameters<typeof mockUpstream>[0]) => {
      if (request.path === "/clients") {
        throw problem(503, "SERVICE_UNAVAILABLE", "Service unavailable", "t-2");
      }
      return (await mockUpstream({ ...request, requestId: "t-2", accessToken: token.accessToken }))
        .body;
    }) as never;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const alerts = await listRiskAlerts(upstream, new URLSearchParams());
    expectContract("bff", { path: "/risk-alerts", method: "get", status: 200 }, alerts);
    expect(alerts.unavailable).toEqual(["clientNames"]);
    expect(alerts.data.every((a) => a.clientName === null)).toBe(true);
    const calls = await listCallLogs(upstream, new URLSearchParams());
    expectContract("bff", { path: "/call-logs", method: "get", status: 200 }, calls);
    expect(calls.unavailable).toEqual(["clientNames"]);
    expect(calls.data.every((c) => c.clientName === c.clientId)).toBe(true);
  });
});

describe("Command Center — the book's call log in http mode", () => {
  it("matches mock mode row for row (ids, names, calls, order)", async () => {
    const mock = await mockApi();
    const api = await signIn();
    const clients = mockClients as Parameters<typeof buildCallLog>[1];
    const want = buildCallLog(mock.bookCallLogEndpoint.peek([])!, clients, false);
    const got = buildCallLog(await api.bookCallLogEndpoint.fetch([]), clients, false);
    expect(got).toEqual(want);
    expect(got.length).toBeGreaterThan(10);
    // Read whole at the largest page the contract allows.
    expect(requested).toEqual(["GET /api/v1/call-logs?limit=100&offset=0"]);
  });

  it("names come from the BFF when the client list doesn't have them", async () => {
    const api = await signIn();
    const calls = await api.bookCallLogEndpoint.fetch([]);
    const names = new Map(mockClients.map((c) => [c.id, c.name]));
    for (const c of calls) expect(c.clientName).toBe(names.get(c.clientId));
    const rows = buildCallLog(calls, [], false);
    expect(rows.map((r) => r.clientName)).toEqual(rows.map((r) => names.get(r.clientId)));
  });

  it("GET /call-logs pages by offset in the contract's shape; a bad page size is 400", async () => {
    await signIn();
    const page = await (await fetch("/api/v1/call-logs?limit=10&offset=10")).json();
    expectContract("bff", { path: "/call-logs", method: "get", status: 200 }, page);
    expect(page.page.total).toBeGreaterThan(10);
    expect(page.data.length).toBe(Math.min(10, page.page.total - 10));
    const bad = await fetch("/api/v1/call-logs?limit=7");
    expect([bad.status, (await bad.json()).code]).toEqual([400, "VALIDATION_FAILED"]);
  });
});
