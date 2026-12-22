// @vitest-environment node
/**
 * Insights → House View, http mode: the list, the analysts and the article page
 * through the BFF routes and the mock backend, against mock mode.
 *
 * Every strategy, article, analyst and related product must match mock mode,
 * except (decision log 2026-12-21, Insights round 1):
 * - a list card carries its `rationale` (mock mode reads `STRATEGY_DETAIL`) and its
 *   edition's PDF (mock mode serves a sample file under the same name)
 * - fields the contract has no place for (conviction, allocation, pitch, products,
 *   matched clients, asset class) are neutral — nothing on screen reads them
 * - a weekly article's date line is its publish date ("22 มิถุนายน 2026"); mock mode
 *   prints the week's range there
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as editionsRoute from "@/app/api/v1/insights/house-view-editions/route";
import * as strategyRoute from "@/app/api/v1/insights/strategies/[strategyId]/route";
import * as analystsRoute from "@/app/api/v1/insights/analysts/route";
import { expectContract } from "@/server/testing/contract";
import { STRATEGY_DETAIL } from "@/features/insights/lib/house-view-data";
import type * as InsightsApi from "@/features/insights/api/insights.api";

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
  const one = /^\/api\/v1\/insights\/strategies\/([^/]+)$/.exec(url.pathname);
  if (url.pathname === "/api/v1/session") handler = sessionRoute.POST as Handler;
  else if (url.pathname === "/api/v1/insights/house-view-editions") {
    handler = editionsRoute.GET as Handler;
  } else if (url.pathname === "/api/v1/insights/analysts") handler = analystsRoute.GET as Handler;
  else if (one) {
    handler = strategyRoute.GET as Handler;
    params = { strategyId: decodeURIComponent(one[1]!) };
  }
  if (url.pathname !== "/api/v1/session") requested.push(`${url.pathname}${url.search}`);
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
  return import("@/features/insights/api/insights.api");
}

async function mockApi(): Promise<typeof InsightsApi> {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "mock");
  vi.resetModules();
  const api = await import("@/features/insights/api/insights.api");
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

/**
 * Fields Catalog's http mode writes differently from the fixtures (contracts/
 * product-catalog.md, decision log 2026-12-17/18): the term sheet's tenor and
 * booked figures from Orders on a structured note, the underlying names the
 * backend sends, a bond's tenor and maturity from its maturity date and its
 * files, a fund's tags and sparkline, and an issuer's bonds (the card shows
 * the issuer's own ranges, not the bonds).
 */
const CATALOG_EXCEPTIONS = {
  structured: [
    "tenor",
    "requestNotionalSize",
    "confirmedRequest",
    "underlyingNames",
    "underlyingSectors",
  ],
  fixedIncome: ["tenor", "maturity", "documents"],
  // `periodReturns`: sent by the backend; mock mode works the same figures out
  // on demand (`fundPeriodReturn`, checked in catalog-funds.wiring.test.ts).
  mutualFund: ["isHighlight", "isView", "sparkline", "periodReturns"],
  globalBond: ["bonds"],
} as const satisfies Record<string, readonly string[]>;

/** What a card or a group header shows of a strategy. */
const shown = (s: InsightsApi.InsightArticle["strategy"]) => ({
  id: s.id,
  name: s.name,
  category: s.category,
  period: s.period,
  periodLabel: s.periodLabel,
});

describe("Insights round 1 — the House View list in http mode", () => {
  it("matches mock mode strategy by strategy, in the same order and groups", async () => {
    const mock = await mockApi();
    const api = await signIn();
    const want = mock.houseViewStrategiesEndpoint.peek([])!;
    const got = await api.houseViewStrategiesEndpoint.fetch([]);
    // The screen groups by period in first-seen order and keeps each group's
    // own order; the fixture interleaves groups, the editions don't.
    const grouped = (rows: typeof got) => {
      const groups = new Map<string, ReturnType<typeof shown>[]>();
      for (const s of rows) {
        const key = `${s.period}__${s.periodLabel}`;
        groups.set(key, [...(groups.get(key) ?? []), shown(s)]);
      }
      return [...groups.entries()];
    };
    expect(grouped(got)).toEqual(grouped(want));
    expect(got.length).toBe(want.length);
    for (const s of got) {
      expect(s.rationale, s.id).toBe(STRATEGY_DETAIL[s.id]?.rationale);
      const cadence = s.period === "weekly" ? "Weekly" : "Monthly";
      expect(s.pdf?.fileName).toBe(
        `House-View-${cadence}-${s.periodLabel.trim().replace(/\s+/g, "-")}.pdf`,
      );
      expect(s.pdf?.href).toMatch(
        /^\/api\/v1\/documents\/doc-hv-hv-[\d-]+\?disposition=attachment$/,
      );
    }
    expect(requested).toEqual(["/api/v1/insights/house-view-editions?limit=52"]);
  });

  it("the analysts match mock mode", async () => {
    const mock = await mockApi();
    const api = await signIn();
    expect(await api.analystsEndpoint.fetch([])).toEqual(mock.analystsEndpoint.peek([]));
  });
});

describe("Insights round 1 — the article page in http mode", () => {
  it("matches mock mode for every article, in both languages", async () => {
    const mock = await mockApi();
    const api = await signIn();
    const ids = mock.houseViewStrategiesEndpoint.peek([])!.map((s) => s.id);
    // "ดู PDF ฉบับเต็ม" downloads the article's edition PDF — the same file the
    // edition list's group button downloads.
    const listPdf = new Map(
      (await api.houseViewStrategiesEndpoint.fetch([])).map((s) => [s.id, s.pdf]),
    );
    for (const lang of ["th", "en"] as const) {
      for (const id of ids) {
        const want = mock.insightArticleEndpoint.peek([id, lang])!;
        const got = (await api.insightArticleEndpoint.fetch([id, lang]))!;
        const label = `${id} ${lang}`;
        expect(shown(got.strategy), label).toEqual(shown(want.strategy));
        const { date: gotDate, ...gotBody } = got.detail;
        const { date: wantDate, ...wantBody } = want.detail;
        expect(gotBody, label).toEqual(wantBody);
        if (want.strategy.period === "monthly") expect(gotDate, label).toBe(wantDate);
        else expect(gotDate, label).toMatch(/^\d{2} \S+ 2026$/);
        expect(got.analysts, label).toEqual(want.analysts);
        expect(got.strategy.pdf, label).toEqual(listPdf.get(id));
        expect(got.strategy.pdf, label).toBeDefined();
        expect(got.samePeriod.map(shown), label).toEqual(want.samePeriod.map(shown));
        // The same products, kind by kind; each written the way Catalog's own
        // http mode writes it — so only the Catalog's agreed exceptions differ.
        for (const kind of ["mutualFund", "structured", "fixedIncome", "globalBond"] as const) {
          const gotRows = got.products[kind] as unknown as Record<string, unknown>[];
          const wantRows = want.products[kind] as unknown as Record<string, unknown>[];
          expect(
            gotRows.map((r) => r.id),
            `${label} ${kind}`,
          ).toEqual(wantRows.map((r) => r.id));
          if (lang !== "th") continue;
          const strip = (r: Record<string, unknown>) =>
            Object.fromEntries(
              Object.entries(r).filter(
                ([k]) => !(CATALOG_EXCEPTIONS[kind] as readonly string[]).includes(k),
              ),
            );
          expect(gotRows.map(strip), `${label} ${kind}`).toEqual(wantRows.map(strip));
        }
      }
    }
  });

  it("an unknown article is `undefined` (not found)", async () => {
    const api = await signIn();
    expect(await api.insightArticleEndpoint.fetch(["s99", "th"])).toBeUndefined();
  });

  it("GET /insights/strategies/{id} answers in the contract's shape", async () => {
    await signIn();
    const view = await (await fetch("/api/v1/insights/strategies/s1")).json();
    expectContract(
      "bff",
      { path: "/insights/strategies/{strategyId}", method: "get", status: 200 },
      view,
    );
    expect(view.edition).toEqual({
      id: "hv-2026-07",
      period: "MONTHLY",
      periodStart: "2026-07-01",
      periodEnd: "2026-07-31",
      pdf: {
        documentId: "doc-hv-hv-2026-07",
        kind: "HOUSE_VIEW",
        fileName: "House-View-Monthly-กรกฎาคม-2569.pdf",
        mediaType: "application/pdf",
        sizeBytes: 1258291,
      },
    });
    expect(view.unavailable).toEqual([]);
    const list = await (await fetch("/api/v1/insights/house-view-editions")).json();
    expectContract(
      "bff",
      { path: "/insights/house-view-editions", method: "get", status: 200 },
      list,
    );
    const analysts = await (await fetch("/api/v1/insights/analysts")).json();
    expectContract("bff", { path: "/insights/analysts", method: "get", status: 200 }, analysts);
  });

  it("names a failed part in `unavailable` and still answers", async () => {
    const { mockUpstream } = await import("@/server/be/mock");
    const { getStrategyView } = await import("@/server/bff/insights");
    const { problem } = await import("@/server/be/mock/router");
    const token = (
      await mockUpstream({
        method: "POST",
        path: "/auth/token",
        body: { employeeId: "100234", password: "correct-horse" },
        requestId: "t-1",
      })
    ).body as { accessToken: string };
    const failing = ["/analysts", "/house-view-editions/hv-2026-07"];
    const upstream = (async (request: Parameters<typeof mockUpstream>[0]) => {
      if (failing.includes(request.path)) {
        throw problem(503, "SERVICE_UNAVAILABLE", "Service unavailable", "t-2");
      }
      return (await mockUpstream({ ...request, requestId: "t-2", accessToken: token.accessToken }))
        .body;
    }) as never;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const view = await getStrategyView(upstream, "s1");
    expectContract(
      "bff",
      { path: "/insights/strategies/{strategyId}", method: "get", status: 200 },
      view,
    );
    expect([view.unavailable, view.analysts, view.samePeriod, view.edition]).toEqual([
      ["analysts", "samePeriod"],
      [],
      [],
      null,
    ]);
    expect(view.relatedProducts.structuredProducts.length).toBeGreaterThan(0);
  });
});
