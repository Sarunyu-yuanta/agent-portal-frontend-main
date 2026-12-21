// @vitest-environment node
/**
 * Order Management's products, http mode: every desk's shelf (the "สร้าง Order"
 * picker) and each product by id (receipts, booking form) through the BFF's
 * catalogue routes and the mock backend, against the catalogue fixtures.
 *
 * Every product must match mock mode, except the fields Catalog's http mode
 * already writes differently (contracts/product-catalog.md, decision log
 * 2026-12-17/18 — see `EXCEPTIONS`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as spListRoute from "@/app/api/v1/catalog/structured-products/route";
import * as spOneRoute from "@/app/api/v1/catalog/structured-products/[productId]/route";
import * as fiListRoute from "@/app/api/v1/catalog/fixed-income-bonds/route";
import * as fiOneRoute from "@/app/api/v1/catalog/fixed-income-bonds/[bondId]/route";
import * as gbListRoute from "@/app/api/v1/catalog/global-bonds/route";
import * as gbIssuersRoute from "@/app/api/v1/catalog/global-bond-issuers/route";
import type { BookableProduct, Desk } from "@/features/orders/lib/bookable-products";

let cookie = "";
const none = { params: Promise.resolve({}) };
let requested: string[] = [];

type Route = {
  GET: (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
};
const ROUTES: [RegExp, Route, string?][] = [
  [/^\/api\/v1\/catalog\/structured-products$/, spListRoute as Route],
  [/^\/api\/v1\/catalog\/structured-products\/([^/]+)$/, spOneRoute as Route, "productId"],
  [/^\/api\/v1\/catalog\/fixed-income-bonds$/, fiListRoute as Route],
  [/^\/api\/v1\/catalog\/fixed-income-bonds\/([^/]+)$/, fiOneRoute as Route, "bondId"],
  [/^\/api\/v1\/catalog\/global-bonds$/, gbListRoute as Route],
  [/^\/api\/v1\/catalog\/global-bond-issuers$/, gbIssuersRoute as Route],
];

async function browserFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(new URL(String(input), "http://localhost"), init);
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
  return import("@/features/orders/api/bookable-products.api");
}

async function mockApi() {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "mock");
  vi.resetModules();
  const api = await import("@/features/orders/api/bookable-products.api");
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "http");
  return api;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-09T03:00:00Z"));
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "http");
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "/api/v1");
  vi.stubGlobal("fetch", browserFetch);
  cookie = "";
  resetServerEnvForTests();
  resetSessionStoreForTests();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const DESKS: Desk[] = ["Global Structured", "Thai Structured", "Fixed Income", "Global Bond"];

/** Fields Catalog's http mode writes its own way (decision logs of product-catalog). */
const EXCEPTIONS: Record<Desk, (keyof BookableProduct)[]> = {
  // Tenor from the issue/maturity dates, the request size and the confirmed
  // request from the book, the underlyings' names and sectors from the backend.
  "Global Structured": [
    "tenor",
    "requestNotionalSize",
    "confirmedRequest",
    "underlyingNames",
    "underlyingSectors",
  ],
  "Thai Structured": [],
  // Tenor counted to the maturity date from today.
  "Fixed Income": ["tenor", "detailTenor"],
  "Global Bond": [],
};

const strip = (desk: Desk, p: BookableProduct) => {
  const copy: Record<string, unknown> = { ...p };
  for (const key of EXCEPTIONS[desk]) delete copy[key];
  return copy;
};

describe("Order Management products in http mode", () => {
  it.each(DESKS)("%s: the shelf matches mock mode product by product", async (desk) => {
    const mock = (await mockApi()).bookableProductsEndpoint.peek([desk, "th"])!;
    const api = await signIn();
    const http = await api.bookableProductsEndpoint.fetch([desk, "th"]);
    const byId = new Map(http.map((p) => [p.id, p]));
    expect(http.map((p) => p.id)).toEqual(mock.map((p) => p.id));
    for (const p of mock) expect(strip(desk, byId.get(p.id)!), p.id).toEqual(strip(desk, p));
  });

  it("finds each desk's product by id, and nothing for an unknown id", async () => {
    const mockApiMod = await mockApi();
    const api = await signIn();
    for (const desk of DESKS) {
      const [first] = mockApiMod.bookableProductsEndpoint.peek([desk, "th"])!;
      const found = await api.bookableProductEndpoint.fetch([first!.id, "th"]);
      expect(found && strip(desk, found), first!.id).toEqual(strip(desk, first!));
    }
    expect(await api.bookableProductEndpoint.fetch(["fi-nope", "th"])).toBeNull();
    expect(await api.bookableProductEndpoint.fetch(["nope", "th"])).toBeNull();
  });
});
