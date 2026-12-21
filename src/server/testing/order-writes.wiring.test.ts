// @vitest-environment node
/**
 * Order Management's writes in http mode, end to end: the FE's write functions
 * (`api/order-writes.api`, what `OrdersProvider` calls when the BFF is the
 * store) → BFF routes → mock upstream, then read back the way the screens read
 * (`/order-books/{id}`, `/order-readiness`, `/proposals`, `/order-books?desk=`).
 *
 * The back office stand-in now lives behind the BFF; its timeline is checked
 * against the one the store's timers keep in mock mode (10 s pickup, 12 s
 * answer, 15 s for a client's forms).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import { MOCK_DELAYS, resetMockOrdersForTests } from "@/server/be/mock/orders-state";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as bookingsRoute from "@/app/api/v1/bookings/route";
import * as cancellationRoute from "@/app/api/v1/bookings/[bookingId]/cancellation/route";
import * as evidenceRoute from "@/app/api/v1/order-evidence/route";
import * as requestsRoute from "@/app/api/v1/requirement-requests/route";
import * as proposalsRoute from "@/app/api/v1/proposals/route";
import * as bookRoute from "@/app/api/v1/order-books/[productId]/route";
import * as booksRoute from "@/app/api/v1/order-books/route";
import * as readinessRoute from "@/app/api/v1/order-readiness/route";
import { seedBookings } from "@/mocks/order-mock-data";
import {
  bookingModeForId,
  deskForId,
  findBookableProduct,
} from "@/features/orders/lib/bookable-products";
import type { OrderEvidence } from "@/types/order";

const ORIGIN = "http://localhost";
let cookie = "";

/** The path's one dynamic segment, when it has one, is `id`. */
type Handler = (r: Request, id: string) => Promise<Response>;
const none = { params: Promise.resolve({}) };
const ROUTES: [string, RegExp, Handler][] = [
  ["POST", /^\/api\/v1\/session$/, (r) => sessionRoute.POST(r, none)],
  ["POST", /^\/api\/v1\/bookings$/, (r) => bookingsRoute.POST(r, none)],
  [
    "POST",
    /^\/api\/v1\/bookings\/([^/]+)\/cancellation$/,
    (r, bookingId) => cancellationRoute.POST(r, { params: Promise.resolve({ bookingId }) }),
  ],
  ["POST", /^\/api\/v1\/order-evidence$/, (r) => evidenceRoute.POST(r, none)],
  ["POST", /^\/api\/v1\/requirement-requests$/, (r) => requestsRoute.POST(r, none)],
  ["POST", /^\/api\/v1\/proposals$/, (r) => proposalsRoute.POST(r, none)],
  ["GET", /^\/api\/v1\/proposals$/, (r) => proposalsRoute.GET(r, none)],
  ["GET", /^\/api\/v1\/order-books$/, (r) => booksRoute.GET(r, none)],
  [
    "GET",
    /^\/api\/v1\/order-books\/([^/]+)$/,
    (r, productId) => bookRoute.GET(r, { params: Promise.resolve({ productId }) }),
  ],
  ["GET", /^\/api\/v1\/order-readiness$/, (r) => readinessRoute.GET(r, none)],
];

async function browserFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  const url = new URL(request.url);
  for (const [method, pattern, handler] of ROUTES) {
    const match = pattern.exec(url.pathname);
    if (!match || method !== request.method) continue;
    const headers = new Headers(request.headers);
    if (cookie) headers.set("cookie", cookie);
    if (request.method !== "GET") headers.set("origin", ORIGIN);
    const forward = new Request(request.url, {
      method: request.method,
      headers,
      body: request.method === "GET" ? undefined : await request.arrayBuffer(),
    });
    const response = await handler(forward, decodeURIComponent(match[1] ?? ""));
    const setCookie = response.headers.get("set-cookie");
    if (setCookie) cookie = setCookie.split(";")[0] ?? "";
    return response;
  }
  return new Response(null, { status: 404 });
}

async function loadFe() {
  vi.resetModules();
  const writes = await import("@/features/orders/api/order-writes.api");
  const reads = await import("@/features/orders/api/order-book.api");
  const auth = await import("@/features/auth/api/auth.api");
  const th = (await import("@/i18n/dictionaries/th")).default;
  await auth.signIn({ identifier: "100234", password: "correct-horse" });
  const book = async (productId: string) => {
    const view = await reads.orderBookViewEndpoint.fetch([productId]);
    if (!view) throw new Error(`no book ${productId}`);
    return reads.toOrderBook(view, th);
  };
  const readiness = async (productId: string) =>
    reads.toReadinessMap(await reads.orderReadinessEndpoint.fetch([productId]));
  return { ...writes, ...reads, book, readiness };
}
type Fe = Awaited<ReturnType<typeof loadFe>>;

/** A product of the desk's mode the IC has a ready client on, and that client. */
async function readyPair(fe: Fe, mode: "basket" | "quota") {
  const ids = [...new Set(seedBookings.map((b) => b.productId))].filter(
    (id) => findBookableProduct(id) && bookingModeForId(id) === mode,
  );
  for (const productId of ids) {
    const book = await fe.book(productId);
    if (!book || !isOpen(book)) continue;
    const ready = [...(await fe.readiness(productId)).values()].find((r) => r.status === "ready");
    if (ready) return { productId, clientId: ready.clientId, book };
  }
  throw new Error(`no open ${mode} book with a ready client`);
}

const isOpen = (book: Awaited<ReturnType<Fe["book"]>>) =>
  book.mode === "quota" ? book.quotaRemaining >= book.minTicket : book.submissions.length === 0;

const fileEvidence = (): OrderEvidence => ({
  channel: "email",
  source: "file",
  fileName: "instruction.pdf",
  fileSize: 9,
  fileType: "application/pdf",
  attachedAt: new Date().toISOString(),
  note: "ลูกค้าตอบอีเมล",
  file: new File(["%PDF-1.4\n"], "instruction.pdf", { type: "application/pdf" }),
});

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
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetMockOrdersForTests();
});

describe("Order writes over the BFF", () => {
  it("quota: books and sends at once, then the back office picks it up and answers", async () => {
    const fe = await loadFe();
    const { productId, clientId, book: before } = await readyPair(fe, "quota");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const placed = await fe.placeOrderHttp({
      productId,
      clientId,
      amount: before.minTicket,
      evidence: fileEvidence(),
    });
    expect(placed.booking).toMatchObject({
      productId,
      clientId,
      status: "booked",
      placedVia: "ic",
    });
    expect(placed.booking.evidence).toMatchObject({
      channel: "email",
      source: "file",
      fileName: "instruction.pdf",
      note: "ลูกค้าตอบอีเมล",
    });
    expect(placed.booking.evidence).not.toHaveProperty("file");
    expect(placed.submission).toMatchObject({ status: "sent", bookingIds: [placed.booking.id] });
    expect(placed.submission!.backendRef).toMatch(/^ORD-\d{4}-\d{6}$/);

    const sent = await fe.book(productId);
    expect(sent.allBookings.map((b) => b.id)).toContain(placed.booking.id);
    expect(sent.quotaUsed).toBe(before.quotaUsed + before.minTicket);

    await vi.advanceTimersByTimeAsync(MOCK_DELAYS.pickupMs);
    const picked = await fe.book(productId);
    expect(picked.submissions.find((s) => s.id === placed.submission!.id)?.status).toBe(
      "processing",
    );

    await vi.advanceTimersByTimeAsync(MOCK_DELAYS.turnaroundMs);
    const answered = await fe.book(productId);
    const order = answered.submissions.find((s) => s.id === placed.submission!.id);
    expect(order?.status).toBe("completed");
    expect(order?.settledAt).not.toBeNull();
  });

  it("quota: a booking cancelled while SENT stops its order", async () => {
    const fe = await loadFe();
    const { productId, clientId, book: before } = await readyPair(fe, "quota");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const placed = await fe.placeOrderHttp({
      productId,
      clientId,
      amount: before.minTicket,
      evidence: fileEvidence(),
    });
    const cancelled = await fe.cancelBookingHttp(placed.booking.id);
    expect(cancelled).toMatchObject({ id: placed.booking.id, productId, status: "cancelled" });

    await vi.advanceTimersByTimeAsync(MOCK_DELAYS.pickupMs + MOCK_DELAYS.turnaroundMs);
    const after = await fe.book(productId);
    expect(after.allBookings.find((b) => b.id === placed.booking.id)?.status).toBe("cancelled");
    expect(after.submissions.find((s) => s.id === placed.submission!.id)?.status).toBe("sent");
    expect(after.quotaUsed).toBe(before.quotaUsed);
  });

  it("basket: joins the open round with no order; filling it closes the product", async () => {
    const fe = await loadFe();
    const { productId, clientId, book: before } = await readyPair(fe, "basket");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const room = before.targetAmount - before.bookedAmount;
    const amount = Math.max(before.minTicket, room);

    const placed = await fe.placeOrderHttp({
      productId,
      clientId,
      amount,
      evidence: fileEvidence(),
    });
    expect(placed.submission).toBeNull();
    const joined = await fe.book(productId);
    expect(joined.bookedAmount).toBe(before.bookedAmount + amount);
    expect(joined.submissions).toHaveLength(0);

    // Full now: the back office collects it after the pickup wait.
    await vi.advanceTimersByTimeAsync(MOCK_DELAYS.pickupMs);
    const collected = await fe.book(productId);
    expect(collected.submissions).toHaveLength(1);
    expect(collected.submissions[0]).toMatchObject({ status: "processing" });
    expect(collected.submissions[0]!.bookingIds).toContain(placed.booking.id);

    const cards = await fe.orderBookCardsEndpoint.fetch([fe.API_DESK[deskForId(productId)]]);
    expect(cards.data.find((c) => c.productId === productId)?.isOpen).toBe(false);
  });

  it("refuses a booking without evidence before anything is sent", async () => {
    const fe = await loadFe();
    const { productId, clientId, book } = await readyPair(fe, "basket");
    await expect(
      fe.placeOrderHttp({ productId, clientId, amount: book.minTicket }),
    ).rejects.toThrow(/evidence/);
    expect((await fe.book(productId)).bookedAmount).toBe(book.bookedAmount);
  });

  it("a requirement request shows on the book, and the client finishing it re-reads readiness", async () => {
    const fe = await loadFe();
    // A client whose checks are not all done, on any product.
    const ids = [...new Set(seedBookings.map((b) => b.productId))].filter((id) =>
      findBookableProduct(id),
    );
    let target: { productId: string; clientId: string; key: "wealth" | "acknowledge" } | null =
      null;
    for (const productId of ids) {
      for (const r of (await fe.readiness(productId)).values()) {
        const item = r.items.find(
          (i) =>
            (i.key === "wealth" || i.key === "acknowledge") &&
            i.status !== "passed" &&
            i.status !== "pending",
        );
        if (item) {
          target = { productId, clientId: r.clientId, key: item.key as "wealth" | "acknowledge" };
          break;
        }
      }
      if (target) break;
    }
    expect(target).not.toBeNull();
    const { productId, clientId, key } = target!;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const request = await fe.sendRequirementRequestHttp({ clientId, productId, keys: [key] });
    expect(request).toMatchObject({ clientId, productId, keys: [key], status: "sent" });
    const pending = (await fe.readiness(productId)).get(clientId)!;
    expect(pending.items.find((i) => i.key === key)?.status).toBe("pending");

    await vi.advanceTimersByTimeAsync(MOCK_DELAYS.requirementMs);
    const done = (await fe.readiness(productId)).get(clientId)!;
    expect(done.items.find((i) => i.key === key)?.status).toBe("passed");
  });

  it("proposals: sent rows come back named, and list under the product", async () => {
    const fe = await loadFe();
    const { productId, clientId } = await readyPair(fe, "basket");
    const sent = await fe.sendProposalHttp({
      productId,
      clientIds: [clientId],
      channels: ["app", "email"],
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ productId, clientId, channels: ["app", "email"] });
    expect(sent[0]!.clientName).not.toBe("");

    const list = await fe.productProposalsEndpoint.fetch([productId]);
    const logs = list.data.map((p) => fe.toProposalLog(p, productId));
    expect(logs.find((p) => p.id === sent[0]!.id)).toEqual(sent[0]);
  });
});
