// @vitest-environment node
/**
 * Calendar feed, http mode: `calendarMonthEndpoint` through `GET /calendar/feed`
 * (BFF) and the mock backend, against what mock mode shows (`mock-market-feed`).
 *
 * Every month must match mock mode exactly — corporate actions, desk events and
 * the holidays on the month's grid. What the contract does differently is undone
 * in `calendar.api` (decision log 2026-12-21, Notes/Calendar round 2): a
 * `ProductRef` becomes the catalog link again, UPPER_SNAKE codes kebab-case,
 * holiday ids are worked out from the day, one holiday a day.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as feedRoute from "@/app/api/v1/calendar/feed/route";
import { expectContract } from "@/server/testing/contract";
import type * as CalendarApi from "@/features/calendar/api/calendar.api";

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
  if (url.pathname === "/api/v1/session") handler = sessionRoute.POST as Handler;
  else if (url.pathname === "/api/v1/calendar/feed") handler = feedRoute.GET as Handler;
  if (url.pathname !== "/api/v1/session") requested.push(`${url.pathname}${url.search}`);
  if (!handler) return new Response(null, { status: 404 });
  const response = await handler(forward, { params: Promise.resolve({}) });
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0] ?? "";
  return response;
}

async function signIn() {
  vi.resetModules();
  const auth = await import("@/features/auth/api/auth.api");
  await auth.signIn({ identifier: "100234", password: "correct-horse" });
  requested = [];
  return import("@/features/calendar/api/calendar.api");
}

/** The same endpoint answered from the seeds (mock mode). */
async function mockApi(): Promise<typeof CalendarApi> {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "mock");
  vi.resetModules();
  const api = await import("@/features/calendar/api/calendar.api");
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
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Across a year boundary, a month with a substitute day, and the months the app opens on. */
const MONTHS = ["2026-01", "2026-04", "2026-07", "2026-11", "2026-12", "2027-01", "2027-02"];

describe("Notes/Calendar round 2 — the month feed in http mode", () => {
  it("matches mock mode month by month (actions, events, holidays)", async () => {
    const mock = await mockApi();
    const api = await signIn();
    for (const key of MONTHS) {
      const want = mock.calendarMonthEndpoint.peek([key])!;
      const got = await api.calendarMonthEndpoint.fetch([key]);
      expect(got.corporateActions, key).toEqual(want.corporateActions);
      expect(got.events, key).toEqual(want.events);
      expect(got.holidays, key).toEqual(want.holidays);
      expect(want.corporateActions.length + want.events.length, key).toBeGreaterThan(0);
    }
  });

  it("asks for the month's six-week grid", async () => {
    const api = await signIn();
    await api.calendarMonthEndpoint.fetch(["2026-12"]);
    // December 2026 starts on a Tuesday: the grid runs Sun 29 Nov → Sat 9 Jan.
    expect(requested).toEqual(["/api/v1/calendar/feed?from=2026-11-29&to=2027-01-09"]);
  });
});

describe("Notes/Calendar round 2 — GET /calendar/feed", () => {
  it("answers in the contract's shape, filtered to a client", async () => {
    await signIn();
    const res = await fetch("/api/v1/calendar/feed?from=2026-12-01&to=2026-12-31");
    expect(res.status).toBe(200);
    const view = await res.json();
    expectContract("bff", { path: "/calendar/feed", method: "get", status: 200 }, view);
    expect(view.unavailable).toEqual([]);
    expect(view.holidays.length).toBeGreaterThan(0);

    const withClient = view.corporateActions.find((a: { clientIds: string[] }) => a.clientIds[0]);
    expect(withClient).toBeDefined();
    const clientId: string = withClient.clientIds[0];
    const one = await (
      await fetch(`/api/v1/calendar/feed?from=2026-12-01&to=2026-12-31&clientId=${clientId}`)
    ).json();
    expect(one.corporateActions.length).toBeGreaterThan(0);
    for (const row of [...one.corporateActions, ...one.events]) {
      expect(row.clientIds).toContain(clientId);
    }
    // Holidays are everyone's.
    expect(one.holidays).toEqual(view.holidays);
  });

  it("refuses a missing, backwards or too-long range (400)", async () => {
    await signIn();
    for (const query of [
      "from=2026-12-01",
      "from=01/12/2026&to=2026-12-31",
      "from=2026-12-31&to=2026-12-01",
      "from=2026-01-01&to=2027-03-01",
    ]) {
      const res = await fetch(`/api/v1/calendar/feed?${query}`);
      expect(res.status, query).toBe(400);
      expect((await res.json()).code, query).toBe("VALIDATION_FAILED");
    }
  });

  it("names a part that fails in `unavailable` and still sends the rest", async () => {
    const { mockUpstream } = await import("@/server/be/mock");
    const { getCalendarFeed } = await import("@/server/bff/calendar");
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
      if (request.path === "/market-holidays") {
        throw problem(503, "SERVICE_UNAVAILABLE", "Service unavailable", "t-2");
      }
      return (await mockUpstream({ ...request, requestId: "t-2", accessToken: token.accessToken }))
        .body;
    }) as never;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const view = await getCalendarFeed(
      upstream,
      new URLSearchParams({ from: "2026-12-01", to: "2026-12-31" }),
    );
    expectContract("bff", { path: "/calendar/feed", method: "get", status: 200 }, view);
    expect([view.unavailable, view.holidays]).toEqual([["holidays"], []]);
    expect(view.corporateActions.length).toBeGreaterThan(0);
  });
});
