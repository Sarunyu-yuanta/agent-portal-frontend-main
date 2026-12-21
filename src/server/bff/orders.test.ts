// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { expectContract } from "@/server/testing/contract";
import { resetServerEnvForTests } from "@/server/env";
import { MOCK_DELAYS, resetMockOrdersForTests } from "@/server/be/mock/orders-state";
import { eventBus, resetEventBusForTests, type BusEvent } from "@/server/events/bus";
import { resetWebhookInboxForTests } from "@/server/events/webhook";
import { resetSessionStoreForTests } from "./session";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as booksRoute from "@/app/api/v1/order-books/route";
import * as bookRoute from "@/app/api/v1/order-books/[productId]/route";
import * as readinessRoute from "@/app/api/v1/order-readiness/route";
import * as clientBookingsRoute from "@/app/api/v1/clients/[clientId]/bookings/route";
import * as bookingsRoute from "@/app/api/v1/bookings/route";
import * as cancelRoute from "@/app/api/v1/bookings/[bookingId]/cancellation/route";
import * as evidenceRoute from "@/app/api/v1/order-evidence/route";
import * as requestsRoute from "@/app/api/v1/requirement-requests/route";
import * as proposalsRoute from "@/app/api/v1/proposals/route";
import * as transactionsRoute from "@/app/api/v1/transactions/route";
import * as recordsRoute from "@/app/api/v1/orders/records/route";
import * as activitiesRoute from "@/app/api/v1/order-activities/route";

const ORIGIN = "http://portal.test";
const DELAYS = { ...MOCK_DELAYS };
const ctx = <P>(params: P) => ({ params: Promise.resolve(params) });
const none = ctx({} as Record<string, never>);
let cookie = "";

function request(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("cookie", cookie);
  if (init.method && init.method !== "GET") headers.set("origin", ORIGIN);
  if (typeof init.body === "string") headers.set("content-type", "application/json");
  return new Request(`${ORIGIN}/api/v1${path}`, { ...init, headers });
}
const post = (path: string, body: unknown) =>
  request(path, { method: "POST", body: JSON.stringify(body) });

async function body(res: Response, op: { path: string; method: string; status: number }) {
  const value = await res.json();
  expect(res.status, JSON.stringify(value)).toBe(op.status);
  expectContract("bff", op, value);
  return value;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

beforeEach(async () => {
  Object.assign(MOCK_DELAYS, { pickupMs: 0, turnaroundMs: 5, requirementMs: 0 });
  resetServerEnvForTests();
  resetSessionStoreForTests();
  resetMockOrdersForTests();
  resetEventBusForTests();
  resetWebhookInboxForTests();
  const res = await sessionRoute.POST(
    new Request(`${ORIGIN}/api/v1/session`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ employeeId: "100234", password: "pw" }),
    }),
    none,
  );
  cookie = (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
});

afterEach(() => {
  Object.assign(MOCK_DELAYS, DELAYS);
  resetMockOrdersForTests();
});

describe("BFF Orders reads", () => {
  it("GET /order-books?desk= and /order-books/{productId}", async () => {
    const list = await body(
      await booksRoute.GET(request("/order-books?desk=GLOBAL_STRUCTURED"), none),
      {
        path: "/order-books",
        method: "get",
        status: 200,
      },
    );
    const koWmt = list.data.find((b: { productId: string }) => b.productId === "ko-wmt");
    // Its basket was collected and answered: the phase comes from upstream `latestOrder`.
    expect(koWmt).toMatchObject({ phase: "COMPLETED", isOpen: false, mode: "BASKET" });
    expect(koWmt.bookedAmount).toBe(koWmt.myBookedAmount + koWmt.otherIcsAmount);

    const bad = await booksRoute.GET(request("/order-books?desk=NOPE"), none);
    expect(bad.status).toBe(400);

    const view = await body(
      await bookRoute.GET(request("/order-books/ko-wmt"), ctx({ productId: "ko-wmt" })),
      {
        path: "/order-books/{productId}",
        method: "get",
        status: 200,
      },
    );
    expect(view.unavailable).toEqual([]);
    expect(view.fx).toMatchObject({ usdThb: 36.5 });
    expect(view.bookings.every((b: { clientName: string }) => b.clientName.length > 0)).toBe(true);
  });

  it("GET readiness, client bookings, proposals, activities", async () => {
    await body(await readinessRoute.GET(request("/order-readiness?productId=ko-wmt"), none), {
      path: "/order-readiness",
      method: "get",
      status: 200,
    });
    const own = await body(
      await clientBookingsRoute.GET(
        request("/clients/110001/bookings"),
        ctx({ clientId: "110001" }),
      ),
      { path: "/clients/{clientId}/bookings", method: "get", status: 200 },
    );
    expect(own.data[0]).toHaveProperty("productName");
    await body(await proposalsRoute.GET(request("/proposals?clientId=110001"), none), {
      path: "/proposals",
      method: "get",
      status: 200,
    });
    expect((await proposalsRoute.GET(request("/proposals"), none)).status).toBe(400);
    await body(await activitiesRoute.GET(request("/order-activities"), none), {
      path: "/order-activities",
      method: "get",
      status: 200,
    });
  });

  it("GET /transactions: numbered pages; the fund tab mixes in offers", async () => {
    const stock = await body(
      await transactionsRoute.GET(request("/transactions?asset=STOCK&limit=10"), none),
      {
        path: "/transactions",
        method: "get",
        status: 200,
      },
    );
    expect(stock.data).toHaveLength(10);
    expect(stock.page.total).toBeGreaterThan(10);

    const funds = await body(
      await transactionsRoute.GET(request("/transactions?asset=MUTUAL_FUND&limit=100"), none),
      { path: "/transactions", method: "get", status: 200 },
    );
    expect(funds.data.some((r: { kind: string }) => r.kind === "PROPOSAL")).toBe(true);

    const offersOnly = await transactionsRoute.GET(
      request("/transactions?asset=MUTUAL_FUND&status=PROPOSED&limit=10"),
      none,
    );
    const offers = await offersOnly.json();
    expect(offers.data.every((r: { kind: string }) => r.kind === "PROPOSAL")).toBe(true);
  });

  it("GET /orders/records: one table, filtered, sorted and paged by the BFF", async () => {
    const all = await body(await recordsRoute.GET(request("/orders/records?limit=100"), none), {
      path: "/orders/records",
      method: "get",
      status: 200,
    });
    const kinds = new Set(all.data.map((r: { kind: string }) => r.kind));
    expect(kinds).toEqual(new Set(["TRADE", "BOOKING", "PROPOSAL"]));
    const ats = all.data.map((r: { at: string }) => r.at);
    expect(ats).toEqual([...ats].sort().reverse());

    const desk = await (
      await recordsRoute.GET(request("/orders/records?asset=FIXED_INCOME&limit=100"), none)
    ).json();
    expect(
      desk.data.every(
        (r: { kind: string; asset: string }) => r.kind !== "TRADE" && r.asset === "FIXED_INCOME",
      ),
    ).toBe(true);

    const done = await (
      await recordsRoute.GET(request("/orders/records?bucket=DONE&limit=100"), none)
    ).json();
    expect(done.data.length).toBeGreaterThan(0);
    expect(
      done.data.every((r: { kind: string; status?: string; bucket?: string }) =>
        r.kind === "TRADE" ? r.status === "MATCHED" : r.bucket === "DONE",
      ),
    ).toBe(true);

    const byClient = await (
      await recordsRoute.GET(request("/orders/records?sort=client&limit=100"), none)
    ).json();
    const names = byClient.data.map((r: { clientName: string }) => r.clientName);
    expect(names).toEqual([...names].sort((a: string, b: string) => a.localeCompare(b)));

    const page2 = await (
      await recordsRoute.GET(request("/orders/records?limit=10&offset=10"), none)
    ).json();
    expect(page2.data[0].id).toBe(all.data[10].id);

    expect((await recordsRoute.GET(request("/orders/records?status=MATCHED"), none)).status).toBe(
      400,
    );
  });
});

describe("BFF Orders writes", () => {
  async function readyOn(desk: string) {
    const list = await (await booksRoute.GET(request(`/order-books?desk=${desk}`), none)).json();
    const book = list.data.find((b: { isOpen: boolean }) => b.isOpen);
    const readiness = await (
      await readinessRoute.GET(request(`/order-readiness?productId=${book.productId}`), none)
    ).json();
    const client = readiness.data.find((r: { status: string }) => r.status === "READY");
    return { book, clientId: client.clientId as string };
  }

  async function evidence(clientId: string) {
    const form = new FormData();
    form.set("clientId", clientId);
    form.set("channel", "CHAT");
    form.set("file", new File(["chat export"], "chat.png", { type: "image/png" }));
    const res = await evidenceRoute.POST(
      request("/order-evidence", { method: "POST", body: form }),
      none,
    );
    const value = await body(res, { path: "/order-evidence", method: "post", status: 201 });
    return value.id as string;
  }

  it("books (QUOTA), and the back office's answer reaches the SSE bus", async () => {
    const events: BusEvent[] = [];
    eventBus().subscribe((e) => events.push(e));
    const { book, clientId } = await readyOn("FIXED_INCOME");
    const res = await bookingsRoute.POST(
      post("/bookings", {
        productId: book.productId,
        clientId,
        amount: book.minTicket,
        evidenceId: await evidence(clientId),
      }),
      none,
    );
    const created = await body(res, { path: "/bookings", method: "post", status: 201 });
    expect(created.order.status).toBe("SENT");
    expect(created.booking.cancellable).toBe(true);
    await settle();
    expect(events.map((e) => e.event.type)).toEqual(
      expect.arrayContaining(["booking.created", "order.status_changed", "order_book.updated"]),
    );

    const late = await cancelRoute.POST(
      request(`/bookings/${created.booking.id}/cancellation`, { method: "POST" }),
      ctx({ bookingId: created.booking.id }),
    );
    const problem = await body(late, {
      path: "/bookings/{bookingId}/cancellation",
      method: "post",
      status: 409,
    });
    expect(problem.code).toBe("BOOKING_NOT_CANCELLABLE");
  });

  it("passes business refusals through with their code", async () => {
    const { book, clientId } = await readyOn("FIXED_INCOME");
    const res = await bookingsRoute.POST(
      post("/bookings", {
        productId: book.productId,
        clientId,
        amount: 1,
        evidenceId: await evidence(clientId),
      }),
      none,
    );
    const problem = await body(res, { path: "/bookings", method: "post", status: 422 });
    expect(problem.code).toBe("BELOW_MIN_TICKET");

    const invalid = await bookingsRoute.POST(
      post("/bookings", { productId: book.productId, clientId, amount: -5 }),
      none,
    );
    expect(invalid.status).toBe(400);
  });

  it("the browser's Idempotency-Key makes a retried booking land once", async () => {
    Object.assign(MOCK_DELAYS, { pickupMs: 60_000 });
    const { book, clientId } = await readyOn("GLOBAL_BOND");
    const payload = {
      productId: book.productId,
      clientId,
      amount: book.minTicket,
      evidenceId: await evidence(clientId),
    };
    const send = () =>
      bookingsRoute.POST(
        request("/bookings", {
          method: "POST",
          body: JSON.stringify(payload),
          headers: { "idempotency-key": "retry-key-0001" },
        }),
        none,
      );
    const first = await (await send()).json();
    const second = await (await send()).json();
    expect(second.booking.id).toBe(first.booking.id);
    const mine = await (
      await clientBookingsRoute.GET(request(`/clients/${clientId}/bookings`), ctx({ clientId }))
    ).json();
    expect(mine.data.filter((b: { id: string }) => b.id === first.booking.id)).toHaveLength(1);
  });

  it("requirement requests and proposals", async () => {
    const rq = await requestsRoute.POST(
      post("/requirement-requests", { clientId: "110002", productId: "ko-wmt", keys: ["WEALTH"] }),
      none,
    );
    await body(rq, { path: "/requirement-requests", method: "post", status: 201 });
    const prp = await proposalsRoute.POST(
      post("/proposals", {
        productId: "fi-mqdc482b-0",
        clientIds: ["110001"],
        channels: ["APP", "LINE"],
      }),
      none,
    );
    const sent = await body(prp, { path: "/proposals", method: "post", status: 201 });
    expect(sent.data[0]).toMatchObject({ clientId: "110001", sentBy: "Thanakorn Wattana" });
  });

  it("writes are refused without the portal's Origin", async () => {
    const res = await bookingsRoute.POST(
      new Request(`${ORIGIN}/api/v1/bookings`, {
        method: "POST",
        headers: { cookie, origin: "https://evil.example", "content-type": "application/json" },
        body: "{}",
      }),
      none,
    );
    expect(res.status).toBe(403);
  });
});
