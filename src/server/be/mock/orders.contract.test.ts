// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { expectContract, expectSchema } from "@/server/testing/contract";
import { UpstreamError, type UpstreamRequest } from "@/server/be/types";
import { eventBus, resetEventBusForTests, type BusEvent } from "@/server/events/bus";
import { resetWebhookInboxForTests } from "@/server/events/webhook";
import { mockUpstream } from "./index";
import { MOCK_DELAYS, resetMockOrdersForTests } from "./orders-state";

const requestId = "test-request-0002";
const DELAYS = { ...MOCK_DELAYS };
let token = "";
let keySeq = 0;

type Call = Omit<UpstreamRequest, "requestId" | "accessToken">;
const call = (request: Call) => mockUpstream({ ...request, requestId, accessToken: token });
const write = (request: Call) => call({ ...request, idempotencyKey: `idem-${++keySeq}` });

async function failure(request: Call): Promise<UpstreamError> {
  try {
    await call(request);
  } catch (error) {
    if (error instanceof UpstreamError) return error;
    throw error;
  }
  throw new Error("expected the call to fail");
}

/** Lets the (zero-delay) back-office timers run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

type Book = { productId: string; status: string; minTicket: { amount: string }; currency: string };

async function openBook(desk: string): Promise<Book> {
  const res = await call({ method: "GET", path: "/order-books", query: { desk } });
  const book = (res.body as { data: Book[] }).data.find((b) => b.status === "OPEN");
  if (!book) throw new Error(`no open book on ${desk}`);
  return book;
}

async function readyClient(productId: string): Promise<string> {
  const res = await call({ method: "GET", path: "/order-readiness", query: { productId } });
  const ready = (res.body as { data: { clientId: string; status: string }[] }).data.find(
    (r) => r.status === "READY",
  );
  if (!ready) throw new Error(`no ready client for ${productId}`);
  return ready.clientId;
}

async function evidenceFor(clientId: string): Promise<string> {
  const form = new FormData();
  form.set("clientId", clientId);
  form.set("channel", "EMAIL");
  form.set("file", new File(["fictional e-mail"], "instruction.eml", { type: "message/rfc822" }));
  const res = await write({ method: "POST", path: "/order-evidence", body: form });
  expectContract("upstream", { path: "/v1/order-evidence", method: "post", status: 201 }, res.body);
  return (res.body as { evidenceId: string }).evidenceId;
}

beforeEach(async () => {
  Object.assign(MOCK_DELAYS, { pickupMs: 0, turnaroundMs: 5, requirementMs: 0 });
  resetMockOrdersForTests();
  resetEventBusForTests();
  resetWebhookInboxForTests();
  const res = await mockUpstream({
    method: "POST",
    path: "/auth/token",
    requestId,
    body: { employeeId: "100234", password: "correct-horse" },
  });
  token = (res.body as { accessToken: string }).accessToken;
});

afterEach(() => {
  Object.assign(MOCK_DELAYS, DELAYS);
  resetMockOrdersForTests();
});

describe("mock backend — Orders reads match the Upstream contract", () => {
  it("GET /v1/order-books per desk, and one book", async () => {
    for (const desk of ["GLOBAL_STRUCTURED", "THAI_STRUCTURED", "FIXED_INCOME", "GLOBAL_BOND"]) {
      const res = await call({ method: "GET", path: "/order-books", query: { desk } });
      expectContract("upstream", { path: "/v1/order-books", method: "get", status: 200 }, res.body);
      expect((res.body as { data: unknown[] }).data.length).toBeGreaterThan(0);
    }
    const one = await call({ method: "GET", path: "/order-books/ko-wmt" });
    expectContract(
      "upstream",
      { path: "/v1/order-books/{productId}", method: "get", status: 200 },
      one.body,
    );
    const detail = one.body as { bookings: { createdBy: { icId: string } }[]; orders: unknown[] };
    // Only the signed-in IC's bookings; other ICs are an aggregate.
    expect(detail.bookings.every((b) => b.createdBy.icId === "IC-000231")).toBe(true);
    expect(detail.orders).toHaveLength(1);

    const missing = await failure({ method: "GET", path: "/order-books/nope" });
    expect(missing.code).toBe("PRODUCT_NOT_FOUND");
  });

  it("GET bookings, readiness, requests, proposals, transactions, fx, activities", async () => {
    const reads: [Call, string][] = [
      [{ method: "GET", path: "/bookings", query: { limit: 5 } }, "/v1/bookings"],
      [
        { method: "GET", path: "/order-readiness", query: { productId: "ko-wmt" } },
        "/v1/order-readiness",
      ],
      [{ method: "GET", path: "/requirement-requests" }, "/v1/requirement-requests"],
      [{ method: "GET", path: "/proposals", query: { asset: "MUTUAL_FUND" } }, "/v1/proposals"],
      [
        { method: "GET", path: "/transactions", query: { asset: "STOCK", limit: 10 } },
        "/v1/transactions",
      ],
      [{ method: "GET", path: "/fx-rates", query: { pair: "USDTHB" } }, "/v1/fx-rates"],
      [{ method: "GET", path: "/order-activities" }, "/v1/order-activities"],
    ];
    for (const [request, path] of reads) {
      const res = await call(request);
      expectContract("upstream", { path, method: "get", status: 200 }, res.body);
    }
    const tx = await call({
      method: "GET",
      path: "/transactions",
      query: { asset: "TFEX", limit: 3 },
    });
    const page = tx.body as { data: unknown[]; page: { total: number } };
    expect(page.data).toHaveLength(3);
    expect(page.page.total).toBeGreaterThan(3);
  });
});

describe("mock backend — Orders writes and the back office", () => {
  it("QUOTA: a booking sends its order; the back office takes it up and answers by webhook", async () => {
    const events: BusEvent[] = [];
    eventBus().subscribe((e) => events.push(e));
    const book = await openBook("FIXED_INCOME");
    const clientId = await readyClient(book.productId);
    const evidenceId = await evidenceFor(clientId);

    const res = await write({
      method: "POST",
      path: "/bookings",
      body: {
        productId: book.productId,
        clientId,
        amount: { amount: book.minTicket.amount, currency: book.currency },
        evidenceId,
      },
    });
    expect(res.status).toBe(201);
    expectContract("upstream", { path: "/v1/bookings", method: "post", status: 201 }, res.body);
    const created = res.body as { booking: { bookingId: string }; order: { status: string } };
    expect(created.order.status).toBe("SENT");

    await settle();
    const types = events.map((e) => e.event.type);
    expect(types).toContain("booking.created");
    expect(types).toContain("order_book.updated");
    // PROCESSING, COMPLETED — on this book (the seed's full baskets settle too).
    const ofThisBook = events.filter(
      (e) => e.event.type === "order.status_changed" && e.event.productId === book.productId,
    );
    expect(ofThisBook).toHaveLength(2);

    // Too late to cancel once the back office has it.
    const late = await failure({
      method: "POST",
      path: `/bookings/${created.booking.bookingId}/cancellation`,
      idempotencyKey: "idem-cancel-late",
    });
    expect(late.code).toBe("BOOKING_NOT_CANCELLABLE");
    expectContract(
      "upstream",
      { path: "/v1/bookings/{bookingId}/cancellation", method: "post", status: 409 },
      late.problem,
    );

    const activities = await call({ method: "GET", path: "/order-activities" });
    expect((activities.body as { data: { type: string }[] }).data[0]?.type).toBe("ORDER_SETTLED");
  });

  it("QUOTA: a booking is cancellable while its order is still SENT", async () => {
    Object.assign(MOCK_DELAYS, { pickupMs: 60_000 });
    const book = await openBook("GLOBAL_BOND");
    const clientId = await readyClient(book.productId);
    const created = await write({
      method: "POST",
      path: "/bookings",
      body: {
        productId: book.productId,
        clientId,
        amount: { amount: book.minTicket.amount, currency: book.currency },
        evidenceId: await evidenceFor(clientId),
      },
    });
    const { bookingId } = (created.body as { booking: { bookingId: string } }).booking;
    const res = await write({ method: "POST", path: `/bookings/${bookingId}/cancellation` });
    expectContract(
      "upstream",
      { path: "/v1/bookings/{bookingId}/cancellation", method: "post", status: 200 },
      res.body,
    );
    expect((res.body as { status: string }).status).toBe("CANCELLED");
  });

  it("refuses what the rules refuse", async () => {
    const book = await openBook("FIXED_INCOME");
    const clientId = await readyClient(book.productId);
    const evidenceId = await evidenceFor(clientId);
    const body = (amount: string, extra: object = {}) => ({
      productId: book.productId,
      clientId,
      amount: { amount, currency: book.currency },
      evidenceId,
      ...extra,
    });

    const below = await failure({
      method: "POST",
      path: "/bookings",
      idempotencyKey: "k1",
      body: body("1.00"),
    });
    expect(below.code).toBe("BELOW_MIN_TICKET");
    expectContract(
      "upstream",
      { path: "/v1/bookings", method: "post", status: 422 },
      below.problem,
    );

    const noEvidence = await failure({
      method: "POST",
      path: "/bookings",
      idempotencyKey: "k2",
      body: body(book.minTicket.amount, { evidenceId: "ev-unknown" }),
    });
    expect(noEvidence.code).toBe("EVIDENCE_REQUIRED");

    const tooMuch = await failure({
      method: "POST",
      path: "/bookings",
      idempotencyKey: "k3",
      body: body("999999999999.00"),
    });
    expect(tooMuch.code).toBe("QUOTA_EXCEEDED");
    expectContract(
      "upstream",
      { path: "/v1/bookings", method: "post", status: 409 },
      tooMuch.problem,
    );

    const noKey = await failure({
      method: "POST",
      path: "/bookings",
      body: body(book.minTicket.amount),
    });
    expect(noKey.status).toBe(400);
  });

  it("replays a repeated Idempotency-Key and refuses it with another body", async () => {
    Object.assign(MOCK_DELAYS, { pickupMs: 60_000 });
    const book = await openBook("FIXED_INCOME");
    const clientId = await readyClient(book.productId);
    const evidenceId = await evidenceFor(clientId);
    const request: Call = {
      method: "POST",
      path: "/bookings",
      idempotencyKey: "same-key",
      body: {
        productId: book.productId,
        clientId,
        amount: { amount: book.minTicket.amount, currency: book.currency },
        evidenceId,
      },
    };
    const first = await call(request);
    const again = await call(request);
    expect(again.body).toEqual(first.body);

    const reused = await failure({
      ...request,
      body: { ...(request.body as object), clientId: "110002" },
    });
    expect(reused.code).toBe("IDEMPOTENCY_KEY_REUSED");
  });

  it("BASKET: filling the round has the back office collect it", async () => {
    const events: BusEvent[] = [];
    eventBus().subscribe((e) => events.push(e));
    const books = await call({
      method: "GET",
      path: "/order-books",
      query: { desk: "GLOBAL_STRUCTURED" },
    });
    type Card = Book & {
      target: { amount: string };
      myBooked: { amount: string };
      otherIcsBooked: { amount: string };
    };
    const card = (books.body as { data: Card[] }).data.find((b) => b.status === "OPEN")!;
    const clientId = await readyClient(card.productId);
    const left =
      Number(card.target.amount) -
      Number(card.myBooked.amount) -
      Number(card.otherIcsBooked.amount);
    const amount = Math.max(left, Number(card.minTicket.amount)).toFixed(2);

    const res = await write({
      method: "POST",
      path: "/bookings",
      body: {
        productId: card.productId,
        clientId,
        amount: { amount, currency: card.currency },
        evidenceId: await evidenceFor(clientId),
      },
    });
    expect((res.body as { order: unknown }).order).toBeNull();
    await settle();

    const after = await call({ method: "GET", path: `/order-books/${card.productId}` });
    const detail = after.body as {
      book: { status: string };
      orders: { submittedBy: { name: string }; status: string }[];
    };
    expect(detail.book.status).toBe("CLOSED");
    expect(detail.orders.at(-1)?.status).toBe("COMPLETED");
    expect(events.map((e) => e.event.type)).toContain("order.status_changed");

    const closed = await failure({
      method: "POST",
      path: "/bookings",
      idempotencyKey: "after-close",
      body: {
        productId: card.productId,
        clientId,
        amount: { amount, currency: card.currency },
        evidenceId: "x",
      },
    });
    expect(closed.code).toBe("PRODUCT_CLOSED");
  });

  it("a requirement request completes and is reported with the new readiness", async () => {
    const events: BusEvent[] = [];
    eventBus().subscribe((e) => events.push(e));
    const readiness = await call({
      method: "GET",
      path: "/order-readiness",
      query: { productId: "ko-wmt" },
    });
    const blocked = (
      readiness.body as {
        data: {
          clientId: string;
          checks: { key: string; status: string; selfService: boolean }[];
        }[];
      }
    ).data.find((r) => r.checks.some((c) => c.selfService && c.status === "MISSING"));
    expect(blocked).toBeDefined();
    const keys = blocked!.checks
      .filter((c) => c.selfService && c.status === "MISSING")
      .map((c) => c.key);

    const res = await write({
      method: "POST",
      path: "/requirement-requests",
      body: { clientId: blocked!.clientId, productId: "ko-wmt", keys },
    });
    expectContract(
      "upstream",
      { path: "/v1/requirement-requests", method: "post", status: 201 },
      res.body,
    );
    await settle();
    const completed = events.find((e) => e.event.type === "requirement.completed");
    expect(completed?.event).toMatchObject({ productId: "ko-wmt", clientId: blocked!.clientId });
  });

  it("proposals: written per client, refused below the product's minimum tier", async () => {
    const res = await write({
      method: "POST",
      path: "/proposals",
      body: {
        productId: "fi-mqdc482b-0",
        clientIds: ["110001", "110002"],
        channels: ["APP", "EMAIL"],
      },
    });
    expectContract("upstream", { path: "/v1/proposals", method: "post", status: 201 }, res.body);
    expect((res.body as { data: unknown[] }).data).toHaveLength(2);

    const clients = await mockUpstream({
      method: "GET",
      path: "/clients",
      requestId,
      accessToken: token,
      query: { limit: 200 },
    });
    const low = (
      clients.body as { data: { clientId: string; membershipTier: string }[] }
    ).data.find((c) => ["MEMBER", "BRONZE", "SILVER"].includes(c.membershipTier));
    if (low) {
      const refused = await failure({
        method: "POST",
        path: "/proposals",
        idempotencyKey: "tier",
        body: { productId: "ko-wmt", clientIds: [low.clientId], channels: ["APP"] },
      });
      expect(refused.code).toBe("CLIENT_TIER_NOT_ELIGIBLE");
    }
  });

  it("webhook payloads the mock sends match the webhook schemas", async () => {
    const book = await openBook("FIXED_INCOME");
    const clientId = await readyClient(book.productId);
    const res = await write({
      method: "POST",
      path: "/bookings",
      body: {
        productId: book.productId,
        clientId,
        amount: { amount: book.minTicket.amount, currency: book.currency },
        evidenceId: await evidenceFor(clientId),
      },
    });
    const { booking } = res.body as { booking: unknown };
    expectSchema("upstream", "Booking", booking);
  });
});
