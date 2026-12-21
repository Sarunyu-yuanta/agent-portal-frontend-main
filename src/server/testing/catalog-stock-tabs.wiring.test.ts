// @vitest-environment node
/**
 * One stock's Related Product and Company tabs, http mode: read through the
 * BFF routes and the mock backend, against what mock mode shows from the
 * fixtures.
 *
 * DRs, futures and the company calendar must match the fixture field for
 * field, except where the http value follows the contract (decision log
 * 2026-12-18, Catalog round 6c), applied by name in `asFixture`:
 * - a DR with no change shows "0.00%" (the fixture prints 0.61% beside a 0.00 change)
 * - the futures' "updated" stamp has the space the fixture drops ("16 July 2026 - 10:30")
 * The product cards are each catalogue's own http cards (rounds 1–4 and their
 * logged differences); here they must be the same products, in the same order.
 * Global bonds are the issuers' own bonds with the fixture row's ISIN.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as relatedRoute from "@/app/api/v1/securities/[symbol]/related-products/route";
import * as actionsRoute from "@/app/api/v1/securities/[symbol]/corporate-actions/route";

let cookie = "";
let requested: string[] = [];
const none = { params: Promise.resolve({}) };

type Route = {
  GET: (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
};
const ROUTES: [RegExp, Route, string?][] = [
  [/^\/api\/v1\/securities\/([^/]+)\/related-products$/, relatedRoute as Route, "symbol"],
  [/^\/api\/v1\/securities\/([^/]+)\/corporate-actions$/, actionsRoute as Route, "symbol"],
];

async function browserFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(
    new URL(String(input instanceof Request ? input.url : input), "http://localhost"),
    init,
  );
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  if (cookie) headers.set("cookie", cookie);
  if (request.method !== "GET") headers.set("origin", "http://localhost");
  const forward = new Request(request.url, {
    method: request.method,
    headers,
    body: request.method === "GET" ? undefined : await request.text(),
  });
  let response: Response | undefined;
  if (url.pathname === "/api/v1/session" && request.method === "POST") {
    response = await sessionRoute.POST(forward, none);
  } else {
    requested.push(url.pathname);
    for (const [re, route, param] of ROUTES) {
      const m = re.exec(url.pathname);
      if (!m) continue;
      const params = param ? { [param]: decodeURIComponent(m[1]!) } : {};
      response = await route.GET(forward, { params: Promise.resolve(params) });
      break;
    }
  }
  if (!response) return new Response(null, { status: 404 });
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0] ?? "";
  return response;
}

async function signIn() {
  vi.resetModules();
  const auth = await import("@/features/auth/api/auth.api");
  await auth.signIn({ identifier: "100234", password: "correct-horse" });
  requested = [];
  return import("@/features/catalog/api/stock-tabs.api");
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
});

import {
  getRelatedProducts,
  relatedProductKinds,
  type StockRelatedProducts,
} from "@/features/catalog/stock/lib/stock-product-detail-data";
import { getStockCompanyEvents } from "@/features/catalog/stock/lib/stock-company-data";

/** The fixture's view with the logged differences taken from http. */
function asFixture(http: StockRelatedProducts, fixture: StockRelatedProducts) {
  const out: StockRelatedProducts = { ...fixture };
  if (fixture.dr && http.dr) {
    out.dr = {
      yuanta: fixture.dr.yuanta,
      others: fixture.dr.others.map((row, i) =>
        row.changeAmount === "0.00"
          ? { ...row, changePercent: http.dr!.others[i]!.changePercent }
          : row,
      ),
    };
  }
  if (fixture.derivative && http.derivative) {
    out.derivative = { ...fixture.derivative, updated: http.derivative.updated };
  }
  return out;
}

/** Each card list as its products' ids. */
const identity = (r: StockRelatedProducts) => ({
  kinds: relatedProductKinds(r),
  structured: r.structured?.map((p) => p.id),
  thaiStructured: r.thaiStructured?.map((p) => p.productId),
  fixedIncome: r.fixedIncome?.map((b) => b.id),
  globalBond: r.globalBond?.map((b) => b.isin),
  mutualFund: r.mutualFund?.map((f) => f.id),
});

const CARDS = ["structured", "thaiStructured", "fixedIncome", "globalBond", "mutualFund"] as const;
const withoutCards = (r: StockRelatedProducts) => {
  const rest = { ...r };
  for (const key of CARDS) delete rest[key];
  return rest;
};

describe("Related Product tab — http mode against the fixture", () => {
  // BBL has every category, ADVANC DRs only, the rest futures only.
  for (const symbol of ["BBL", "ADVANC", "CPALL"]) {
    it(`${symbol}: the same chips, DRs, futures and products`, async () => {
      const api = await signIn();
      const http = (await api.stockRelatedProductsEndpoint.fetch([symbol, "th"]))!;
      const fixture = getRelatedProducts(symbol);
      expect(withoutCards(http)).toEqual(withoutCards(asFixture(http, fixture)));
      expect(identity(http)).toEqual(identity(fixture));
      expect(requested).toEqual([`/api/v1/securities/${symbol}/related-products`]);
    });
  }

  it("follows the contract where the fixture disagrees (logged)", async () => {
    const api = await signIn();
    const http = (await api.stockRelatedProductsEndpoint.fetch(["ADVANC", "th"]))!;
    const flat = http.dr!.others.find((r) => r.changeAmount === "0.00")!;
    expect([flat.changePercent, flat.amountTone]).toEqual(["0.00%", "flat"]);
    const cpall = (await api.stockRelatedProductsEndpoint.fetch(["CPALL", "th"]))!;
    expect(cpall.derivative!.updated).toBe("16 July 2026 - 10:30");
  });

  it("an unknown symbol has no tab", async () => {
    const api = await signIn();
    expect(await api.stockRelatedProductsEndpoint.fetch(["NOPE", "th"])).toBeNull();
  });
});

describe("Company tab — http mode against the fixture", () => {
  it("April 2026 shows the fixture's calendar, asked for the grid's six weeks", async () => {
    const api = await signIn();
    const calls: string[] = [];
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input instanceof Request ? input.url : input), "http://localhost");
      calls.push(url.pathname + url.search);
      return real(input, init);
    });
    const http = await api.stockCompanyEventsEndpoint.fetch(["BBL", 2026, 3]);
    expect(http).toEqual(getStockCompanyEvents("BBL"));
    expect(calls).toEqual([
      "/api/v1/securities/BBL/corporate-actions?from=2026-03-29&to=2026-05-09",
    ]);
  });

  it("another month has its own window; its out-of-month days are muted", async () => {
    const api = await signIn();
    // May 2026's grid starts on 26 April: the XD of 29 April is muted there.
    const may = (await api.stockCompanyEventsEndpoint.fetch(["BBL", 2026, 4]))!;
    expect(may.initialMonth).toEqual({ year: 2026, month: 4 });
    expect(
      Object.entries(may.markersByDay).map(([day, m]) => [day, m[0]!.kind, !!m[0]!.muted]),
    ).toEqual([
      ["2026-3-29", "XD", true],
      ["2026-4-2", "XT", false],
    ]);
    const june = (await api.stockCompanyEventsEndpoint.fetch(["BBL", 2026, 5]))!;
    expect(june.markersByDay).toEqual({});
    expect(await api.stockCompanyEventsEndpoint.fetch(["NOPE", 2026, 3])).toBeNull();
  });
});

describe("Related Product tab — a card list that fails", () => {
  it("is named in `unavailable` and loses its chip; the rest still show", async () => {
    const { mockUpstream } = await import("@/server/be/mock");
    const { getSecurityRelatedProducts } = await import("@/server/bff/catalog");
    const { expectContract } = await import("@/server/testing/contract");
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
      if (request.path === "/funds") {
        throw problem(503, "SERVICE_UNAVAILABLE", "Service unavailable", "t-2");
      }
      return (await mockUpstream({ ...request, requestId: "t-2", accessToken: token.accessToken }))
        .body;
    }) as never;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const view = await getSecurityRelatedProducts(upstream, "BBL");
    expectContract(
      "bff",
      { path: "/securities/{symbol}/related-products", method: "get", status: 200 },
      view,
    );
    expect([view.unavailable, view.funds, view.structuredProducts.length]).toEqual([
      ["funds"],
      [],
      5,
    ]);

    // The screen: the fund chip is gone, every other one stays.
    const api = await signIn();
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) =>
      String(input).includes("/related-products")
        ? Response.json(view)
        : new Response(null, { status: 404 }),
    );
    const related = (await api.stockRelatedProductsEndpoint.fetch(["BBL", "th"]))!;
    expect(relatedProductKinds(related)).toEqual(
      relatedProductKinds(getRelatedProducts("BBL")).filter((k) => k !== "mutual-fund"),
    );
  });
});
