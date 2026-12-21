// @vitest-environment node
/**
 * The figures a booking is checked against — minimum ticket and target — come
 * from the book now (HANDOFF items 15–16), not from the catalogue's constants
 * (`THAI_*`, `GB_*`). In http mode that is the BFF card; these have to read
 * exactly what mock mode shows, written the way the screens write them:
 *
 * - the "ลงทุนขั้นต่ำ" row and the picker's "ขั้นต่ำ …" (`minTicket` + currency),
 * - the "ยอดจอง … / target" box (`targetAmount`).
 *
 * And Thai notes are keyed by their `productId`, the one the card carries.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import { resetMockOrdersForTests } from "@/server/be/mock/orders-state";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as booksRoute from "@/app/api/v1/order-books/route";
import th from "@/i18n/dictionaries/th";
import {
  bookableProductsForDesk,
  catalogHrefFor,
  findBookableProduct,
} from "@/features/orders/lib/bookable-products";
import { orderTargetFor } from "@/features/orders/lib/order-book";
import { structuredProductRows } from "@/features/catalog/structured-product/components/StructuredProductDetail";
import {
  THAI_STRUCTURED_PRODUCTS,
  findThaiStructuredByTheme,
  getThaiStructuredProduct,
} from "@/features/catalog/structured-product/lib/thai-structured-data";
import { thaiStructuredPath } from "@/lib/routes";
import type { Desk } from "@/features/orders/lib/bookable-products";

let cookie = "";
const none = { params: Promise.resolve({}) };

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
  if (url.pathname === "/api/v1/session" && request.method === "POST") {
    response = await sessionRoute.POST(forward, none);
  } else if (url.pathname === "/api/v1/order-books" && request.method === "GET") {
    response = await booksRoute.GET(forward, none);
  } else {
    return new Response(null, { status: 404 });
  }
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0] ?? "";
  return response;
}

const DESKS: Desk[] = ["Global Structured", "Thai Structured", "Fixed Income", "Global Bond"];

async function cards() {
  vi.resetModules();
  const api = await import("@/features/orders/api/order-book.api");
  const auth = await import("@/features/auth/api/auth.api");
  await auth.signIn({ identifier: "100234", password: "correct-horse" });
  const lists = await Promise.all(
    DESKS.map((desk) => api.orderBookCardsEndpoint.fetch([api.API_DESK[desk]])),
  );
  return lists.flatMap((list) => list.data);
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "http");
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "/api/v1");
  vi.stubGlobal("fetch", browserFetch);
  cookie = "";
  resetServerEnvForTests();
  resetSessionStoreForTests();
  resetMockOrdersForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetMockOrdersForTests();
});

describe("Booking terms: BFF card ↔ catalogue", () => {
  it("lists every bookable product, with the minimum and target mock mode shows", async () => {
    const all = await cards();
    const expected = DESKS.flatMap((desk) => bookableProductsForDesk(desk).map((p) => p.id));
    expect(all.map((c) => c.productId).sort()).toEqual([...expected].sort());

    for (const card of all) {
      const product = findBookableProduct(card.productId)!;
      // The picker's label and the term sheet's row, from the card.
      expect(`${card.minTicket.toLocaleString("en-US")} ${card.currency}`).toBe(
        product.minInvestment,
      );
      const fromBook = structuredProductRows(product, th, card.minTicket);
      const fromCatalogue = structuredProductRows(product, th);
      expect(fromBook).toEqual(fromCatalogue);
      expect(card.targetAmount).toBe(orderTargetFor(product));
    }
  });

  it("keys Thai notes by the card's productId, and still finds an old theme link", async () => {
    const thai = (await cards()).filter((c) => c.desk === "THAI_STRUCTURED");
    expect(thai).toHaveLength(THAI_STRUCTURED_PRODUCTS.length);
    for (const card of thai) {
      const row = getThaiStructuredProduct(card.productId);
      expect(row?.productId).toBe(card.productId);
      expect(catalogHrefFor(findBookableProduct(card.productId)!)).toBe(
        thaiStructuredPath(card.productId),
      );
      expect(findThaiStructuredByTheme(row!.theme)?.productId).toBe(card.productId);
    }
  });
});
