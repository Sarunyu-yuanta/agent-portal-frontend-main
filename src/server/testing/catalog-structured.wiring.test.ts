// @vitest-environment node
/**
 * Structured products, http mode against mock mode: through the BFF routes and
 * the mock backend, every FCN has to come out the way the catalogue fixture
 * reads — the same "28.33%", "ทุก 3 เดือน", "10,000 USD" and stamps.
 *
 * The exceptions are the ones agreed for http mode (contracts/product-catalog.md,
 * decision log): one tenor (the term sheet's) on the card too, booked figures
 * from Orders rather than the catalogue, and the underlying names the backend
 * sends (the presentation's own fallback table in mock mode).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import { expectContract } from "@/server/testing/contract";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as listRoute from "@/app/api/v1/catalog/structured-products/route";
import * as oneRoute from "@/app/api/v1/catalog/structured-products/[productId]/route";
import {
  STRUCTURED_SHELF,
  allStructuredProducts,
  findProductById,
} from "@/features/catalog/structured-product/lib/structured-product-data";
import { THAI_STRUCTURED_PRODUCTS } from "@/features/catalog/structured-product/lib/thai-structured-data";
import { TICKER_INFO } from "@/features/catalog/structured-product/lib/ticker-info";

let cookie = "";
const none = { params: Promise.resolve({}) };
let bodies: { path: string; body: unknown }[] = [];

async function browserFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  if (cookie) headers.set("cookie", cookie);
  if (request.method !== "GET") headers.set("origin", "http://localhost");
  const forward = new Request(request.url, {
    method: request.method,
    headers,
    body: request.method === "GET" ? undefined : await request.text(),
  });
  let response: Response;
  const one = /^\/api\/v1\/catalog\/structured-products\/([^/]+)$/.exec(url.pathname);
  if (url.pathname === "/api/v1/session" && request.method === "POST") {
    response = await sessionRoute.POST(forward, none);
  } else if (url.pathname === "/api/v1/catalog/structured-products") {
    response = await listRoute.GET(forward, none);
  } else if (one) {
    response = await oneRoute.GET(forward, {
      params: Promise.resolve({ productId: decodeURIComponent(one[1]!) }),
    });
  } else {
    return new Response(null, { status: 404 });
  }
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0] ?? "";
  if (url.pathname.startsWith("/api/v1/catalog") && response.ok) {
    bodies.push({ path: url.pathname, body: await response.clone().json() });
  }
  return response;
}

async function loadFe() {
  vi.resetModules();
  const api = await import("@/features/catalog/api/structured-products.api");
  const auth = await import("@/features/auth/api/auth.api");
  await auth.signIn({ identifier: "100234", password: "correct-horse" });
  return api;
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "http");
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "/api/v1");
  vi.stubGlobal("fetch", browserFetch);
  cookie = "";
  bodies = [];
  resetServerEnvForTests();
  resetSessionStoreForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Structured products: BFF ↔ catalogue fixture", () => {
  it("answers in the BFF contract's shape", async () => {
    const fe = await loadFe();
    await fe.thaiStructuredProductsEndpoint.fetch([]);
    await fe.structuredProductEndpoint.fetch(["ko-wmt", "th"]);
    expect(bodies.length).toBe(2);
    expectContract(
      "bff",
      { path: "/catalog/structured-products", method: "get", status: 200 },
      bodies[0]!.body,
    );
    expectContract(
      "bff",
      { path: "/catalog/structured-products/{productId}", method: "get", status: 200 },
      bodies[1]!.body,
    );
  });

  it("writes every Global FCN the way the fixture does", async () => {
    const fe = await loadFe();
    const listing = await fe.structuredProductsEndpoint.fetch(["th"]);
    const ids = new Set(allStructuredProducts().map((p) => p.id));
    expect(listing.total).toBe(ids.size);
    expect(new Set(listing.products.map((p) => p.id))).toEqual(ids);

    for (const http of listing.products) {
      const fixture = findProductById(http.id)!;
      const tickers = fixture.underlying.split(" - ");
      const {
        requestNotionalSize: _r,
        confirmedRequest: _c,
        ...expected
      } = {
        ...fixture,
        tenor: fixture.detailTenor,
        underlyingNames: tickers.map((t) => TICKER_INFO[t]?.name ?? t),
        underlyingSectors: tickers.map((t) => TICKER_INFO[t]?.sector ?? ""),
      };
      expect(http).toEqual(expected);
    }
    // The stamp above the list is the newest row's.
    expect(listing.updatedAt.short).toBe("10 Sep 2026 - 09:00");
    expect(listing.updatedAt.long).toBe("10 September 2026 - 09:00");
  });

  it("orders the shelf as the front page does", async () => {
    const fe = await loadFe();
    const shelf = await fe.structuredShelfEndpoint.fetch(["th"]);
    expect(shelf.slice(0, STRUCTURED_SHELF.length).map((p) => p.id)).toEqual(
      STRUCTURED_SHELF.map((p) => p.id),
    );
  });

  it("writes every Thai FCN the way the fixture does", async () => {
    const fe = await loadFe();
    expect(await fe.thaiStructuredProductsEndpoint.fetch([])).toEqual(THAI_STRUCTURED_PRODUCTS);
    expect(await fe.thaiStructuredProductEndpoint.fetch(["thai-big-data"])).toEqual(
      THAI_STRUCTURED_PRODUCTS[0],
    );
  });

  it("finds nothing for an unknown id, or one from the other desk", async () => {
    const fe = await loadFe();
    expect(await fe.structuredProductEndpoint.fetch(["nope", "th"])).toBeUndefined();
    expect(await fe.structuredProductEndpoint.fetch(["thai-big-data", "th"])).toBeUndefined();
    expect(await fe.thaiStructuredProductEndpoint.fetch(["ko-wmt"])).toBeNull();
  });

  it("writes units in the language asked for", async () => {
    const fe = await loadFe();
    const en = await fe.structuredProductEndpoint.fetch(["ko-wmt", "en"]);
    expect(en?.tenor).toBe("12 months");
    expect(en?.couponPeriod).toBe("Every 3 months");
  });
});
