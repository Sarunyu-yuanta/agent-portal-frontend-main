// @vitest-environment node
/**
 * The order book page, http mode against mock mode: for every seeded product,
 * the book `useOrderBook` builds from the BFF (`toOrderBook`) has to show what
 * the store-built book shows — the same figures, the same own rows, the same
 * readiness. The BFF never sends other ICs' bookings (Q-OR-12), so the lists
 * are compared on this IC's rows and the deal-wide figures on their totals.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import { resetMockOrdersForTests } from "@/server/be/mock/orders-state";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as bookRoute from "@/app/api/v1/order-books/[productId]/route";
import * as readinessRoute from "@/app/api/v1/order-readiness/route";
import th from "@/i18n/dictionaries/th";
import {
  ORDER_ACTOR,
  seedBookings,
  seedRequirementRequests,
  seedSubmissions,
} from "@/mocks/order-mock-data";
import { mockClients } from "@/mocks/mock-data";
import { findBookableProduct } from "@/features/orders/lib/bookable-products";
import {
  assembleOrderBook,
  bookFill,
  bookingPhase,
  headlineRound,
  isBookClosed,
  isBookingOpen,
  otherIcsLine,
  ownBookings,
} from "@/features/orders/lib/order-book";
import { clientReadiness } from "@/features/orders/lib/order-requirements";
import type { OrderBook } from "@/types/order";

const ORIGIN = "http://localhost";
let cookie = "";

async function browserFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  if (cookie) headers.set("cookie", cookie);
  if (request.method !== "GET") headers.set("origin", ORIGIN);
  const body = request.method === "GET" ? undefined : await request.text();
  const forward = new Request(request.url, { method: request.method, headers, body });

  const book = /^\/api\/v1\/order-books\/([^/]+)$/.exec(url.pathname);
  let response: Response;
  if (url.pathname === "/api/v1/session" && request.method === "POST") {
    response = await sessionRoute.POST(forward, { params: Promise.resolve({}) });
  } else if (book && request.method === "GET") {
    const productId = decodeURIComponent(book[1] ?? "");
    response = await bookRoute.GET(forward, { params: Promise.resolve({ productId }) });
  } else if (url.pathname === "/api/v1/order-readiness" && request.method === "GET") {
    response = await readinessRoute.GET(forward, { params: Promise.resolve({}) });
  } else {
    return new Response(null, { status: 404 });
  }
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0] ?? "";
  return response;
}

async function loadFe() {
  vi.resetModules();
  const api = await import("@/features/orders/api/order-book.api");
  const auth = await import("@/features/auth/api/auth.api");
  return { ...api, ...auth };
}

/** Everything the book page, Deal Progress and the Order tab render off a book. */
function shown(book: OrderBook) {
  const own = ownBookings(book, ORDER_ACTOR);
  const round = headlineRound(book);
  const ownIds = new Set(own.map((b) => b.id));
  return {
    productId: book.productId,
    productName: book.productName,
    productType: book.productType,
    desk: book.desk,
    mode: book.mode,
    currency: book.currency,
    logos: book.logos,
    targetAmount: book.targetAmount,
    minTicket: book.minTicket,
    quotaUsed: book.mode === "quota" ? book.quotaUsed : null,
    quotaRemaining: book.mode === "quota" ? book.quotaRemaining : null,
    bookedAmount: book.mode === "basket" ? book.bookedAmount : null,
    dealBookedAmount: book.dealBookedAmount,
    confirmedAmount: book.confirmedAmount,
    status: book.status,
    open: isBookingOpen(book),
    closed: isBookClosed(book),
    fill: bookFill(book),
    // A quota order is one IC's booking sent on its own, so other ICs' orders
    // are not listed (Q-OR-12). Only baskets show a round or a book-wide order
    // (`headlineRound`, `ProductOrderNotice`); on quota books compare own orders.
    round:
      book.mode === "basket"
        ? { amount: round.amount, previousRef: round.previousRef, number: round.number }
        : null,
    pendingOrders: book.pendingOrders
      .filter((s) => book.mode === "basket" || s.bookingIds.some((id) => ownIds.has(id)))
      .map((s) => s.id),
    // `placedVia` absent reads as "ic" (see `Booking`).
    // The "ลูกค้าของ IC อื่น" line, under every chip.
    others: ([null, "pending", "processing", "completed", "cancelled"] as const).map((p) =>
      otherIcsLine(book, ORDER_ACTOR, p),
    ),
    own: own.map((b) => ({ ...b, placedVia: b.placedVia ?? "ic", phase: bookingPhase(b, book) })),
  };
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

describe("order book: BFF ↔ store", () => {
  const productIds = [
    ...new Set([
      ...seedBookings.map((b) => b.productId),
      ...seedSubmissions.map((s) => s.productId),
      ...seedRequirementRequests.map((r) => r.productId),
    ]),
  ].filter((id) => findBookableProduct(id));

  it("shows the same book for every seeded product", async () => {
    const fe = await loadFe();
    expect(fe.orderBookViewEndpoint.isMock).toBe(false);
    await fe.signIn({ identifier: "100234", password: "correct-horse" });

    expect(productIds.length).toBeGreaterThan(5);
    for (const id of productIds) {
      const product = findBookableProduct(id)!;
      const store = assembleOrderBook(
        product,
        seedBookings.filter((b) => b.productId === id),
        seedSubmissions.filter((s) => s.productId === id),
        seedRequirementRequests.filter((r) => r.productId === id),
        th,
      );
      const view = await fe.orderBookViewEndpoint.fetch([id]);
      expect(view, id).not.toBeNull();
      const remote = fe.toOrderBook(view!, th);
      expect(shown(remote), id).toEqual(shown(store));
    }
  });

  it("answers null for an unknown product", async () => {
    const fe = await loadFe();
    await fe.signIn({ identifier: "100234", password: "correct-horse" });
    expect(await fe.orderBookViewEndpoint.fetch(["no-such-product"])).toBeNull();
  });

  it("gives the same readiness per client", async () => {
    const fe = await loadFe();
    await fe.signIn({ identifier: "100234", password: "correct-horse" });
    for (const id of productIds) {
      const product = findBookableProduct(id)!;
      const remote = fe.toReadinessMap(await fe.orderReadinessEndpoint.fetch([id]));
      for (const client of mockClients) {
        const requests = seedRequirementRequests.filter(
          (r) => r.clientId === client.id && r.productId === id,
        );
        expect(remote.get(client.id), `${id} ${client.id}`).toEqual(
          clientReadiness(client, product, requests),
        );
      }
    }
  });
});
