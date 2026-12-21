// @vitest-environment node
/**
 * Insights → Research and the mutual-fund insights, http mode: the Research
 * feed (reports, analysts, categories), the MF insights pages and the article
 * ids they open, through the BFF routes and the mock backend, against mock mode.
 *
 * Everything must match mock mode, except (decision log 2026-12-21, Insights round 2):
 * - each report opens its own PDF (`pdfHref`); mock mode opens one sample file
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as analystsRoute from "@/app/api/v1/insights/analysts/route";
import * as categoriesRoute from "@/app/api/v1/insights/research-categories/route";
import * as reportsRoute from "@/app/api/v1/insights/research-reports/route";
import * as fundInsightsRoute from "@/app/api/v1/insights/fund-insights/route";
import { expectContract } from "@/server/testing/contract";
import type * as InsightsApi from "@/features/insights/api/insights.api";
import type * as FundInsightsApi from "@/features/catalog/api/fund-insights.api";

type Handler = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;

const ROUTES: Record<string, Handler> = {
  "/api/v1/session": sessionRoute.POST as Handler,
  "/api/v1/insights/analysts": analystsRoute.GET as Handler,
  "/api/v1/insights/research-categories": categoriesRoute.GET as Handler,
  "/api/v1/insights/research-reports": reportsRoute.GET as Handler,
  "/api/v1/insights/fund-insights": fundInsightsRoute.GET as Handler,
};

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
  const handler = ROUTES[url.pathname];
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
  return {
    insights: await import("@/features/insights/api/insights.api"),
    funds: await import("@/features/catalog/api/fund-insights.api"),
  };
}

async function mockApi(): Promise<{ insights: typeof InsightsApi; funds: typeof FundInsightsApi }> {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "mock");
  vi.resetModules();
  const insights = await import("@/features/insights/api/insights.api");
  const funds = await import("@/features/catalog/api/fund-insights.api");
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "http");
  return { insights, funds };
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

async function bff(path: string) {
  const response = await browserFetch(path);
  return { status: response.status, body: await response.json() };
}

describe("Insights round 2 — the Research feed in http mode", () => {
  it("matches mock mode report by report, with each report's own PDF", async () => {
    const mock = (await mockApi()).insights.researchFeedEndpoint.peek([])!;
    const { insights } = await signIn();
    const feed = await insights.researchFeedEndpoint.fetch([]);

    expect(feed.reports.map(({ pdfHref: _, ...r }) => r)).toEqual(mock.reports);
    for (const r of feed.reports) {
      expect(r.pdfHref).toBe(`/api/v1/documents/doc-rr-${r.id}?disposition=inline`);
    }
    expect(feed.analysts).toEqual(mock.analysts);
    expect(feed.categories).toEqual([...mock.categories]);
    expect(requested).toEqual(
      expect.arrayContaining([
        "/api/v1/insights/research-reports?limit=200",
        "/api/v1/insights/analysts",
        "/api/v1/insights/research-categories",
      ]),
    );
  });

  it("serves the contract's shapes and filters, and passes a bad filter back as 400", async () => {
    await signIn();
    const categories = await bff("/api/v1/insights/research-categories");
    expectContract(
      "bff",
      { path: "/insights/research-categories", method: "get", status: 200 },
      categories.body,
    );
    const bdms = await bff("/api/v1/insights/research-reports?symbol=BDMS");
    expectContract(
      "bff",
      { path: "/insights/research-reports", method: "get", status: 200 },
      bdms.body,
    );
    expect(bdms.body.data.map((r: { id: string }) => r.id)).toContain("r24");
    expect(bdms.body.data.every((r: { symbols: string[] }) => r.symbols.includes("BDMS"))).toBe(
      true,
    );

    const short = await bff("/api/v1/insights/research-reports?q=b");
    expect(short.status).toBe(400);
    expectContract(
      "bff",
      { path: "/insights/research-reports", method: "get", status: 400 },
      short.body,
    );
  });
});

describe("Insights round 2 — the mutual-fund insights in http mode", () => {
  it("matches mock mode page by page, and a page past the end shows the last", async () => {
    const mock = (await mockApi()).funds;
    const { funds } = await signIn();
    for (const page of [1, 2, 5, 10, 11]) {
      expect(await funds.mutualFundInsightsEndpoint.fetch([page])).toEqual(
        mock.mutualFundInsightsEndpoint.peek([page]),
      );
    }
    const page = await bff("/api/v1/insights/fund-insights?limit=8&offset=0");
    expectContract(
      "bff",
      { path: "/insights/fund-insights", method: "get", status: 200 },
      page.body,
    );
  });

  it("knows the same fund-insight articles as mock mode", async () => {
    const mock = (await mockApi()).funds.fundInsightStrategyIdsEndpoint.peek([])!;
    const { funds } = await signIn();
    const ids = await funds.fundInsightStrategyIdsEndpoint.fetch([]);
    expect([...ids].sort()).toEqual([...mock].sort());
    expect(requested).toEqual([
      "/api/v1/insights/fund-insights?limit=50&offset=0",
      "/api/v1/insights/fund-insights?limit=50&offset=50",
    ]);
  });
});
