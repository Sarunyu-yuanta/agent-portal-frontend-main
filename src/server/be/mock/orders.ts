/**
 * Mock backend — Orders (docs/api/openapi/upstream/paths/orders.yaml).
 * The state and the back-office stand-ins are in `orders-state.ts`.
 */

import type { Up } from "@/server/contract";
import type { UpstreamResponse } from "@/server/be/types";
import { mockClients } from "@/mocks/mock-data";
import { requireAccessToken } from "./auth";
import {
  otherIcsOut,
  ME,
  bookingOut,
  emit,
  findCall,
  money,
  myClient,
  nextId,
  orderBookOut,
  orderOf,
  orderOut,
  productTerms,
  productsOnDesk,
  readinessOf,
  scheduleRequirementCompletion,
  sendQuotaOrder,
  store,
  toCallLog,
  touchBook,
  upper,
  watchBasket,
  type Booking,
  type Desk,
  type Evidence,
  type ProductTerms,
  accountNoOf,
} from "./orders-state";
import { cursorPage, ok, problem, type MockContext, type MockRoutes } from "./router";

const DESKS: Desk[] = ["GLOBAL_STRUCTURED", "THAI_STRUCTURED", "FIXED_INCOME", "GLOBAL_BOND"];
const TIER_RANK = [
  "MEMBER",
  "BRONZE",
  "SILVER",
  "GOLD",
  "PLATINUM",
  "ELITE",
  "PRESTIGE",
  "SIGNATURE",
];
/** Evidence limits (Q-OR-05 is open; these are the mock's). */
const MAX_EVIDENCE_BYTES = 20 * 1024 * 1024;
const EVIDENCE_TYPES = /^(audio\/|image\/|application\/pdf$|message\/rfc822$|text\/plain$)/;

const str = (value: unknown) => (typeof value === "string" && value !== "" ? value : undefined);

function invalid(
  ctx: MockContext,
  field: string,
  code = "REQUIRED",
  message = `${field} is required`,
) {
  return problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
    errors: [{ field, code, message }],
  });
}

function requireProduct(ctx: MockContext, productId: string | undefined): ProductTerms {
  const terms = productId ? productTerms(productId) : undefined;
  if (!terms) throw problem(404, "PRODUCT_NOT_FOUND", "Product not found", ctx.requestId);
  return terms;
}

function requireMyClient(ctx: MockContext, clientId: string | undefined) {
  const client = clientId ? myClient(clientId) : undefined;
  if (!client) {
    throw problem(403, "CLIENT_NOT_IN_BOOK", "Client not in your book", ctx.requestId);
  }
  return client;
}

/**
 * Replays the stored answer for a repeated `Idempotency-Key`; 409 when the key
 * comes back with a different body (conventions §1).
 */
function idempotent(ctx: MockContext, run: () => UpstreamResponse): UpstreamResponse {
  if (!ctx.idempotencyKey) throw invalid(ctx, "Idempotency-Key");
  const key = `${ctx.method} ${ctx.path} ${ctx.idempotencyKey}`;
  const fingerprint =
    ctx.body instanceof FormData
      ? JSON.stringify(
          [...ctx.body.entries()].map(([k, v]) => [k, typeof v === "string" ? v : v.name]),
        )
      : JSON.stringify(ctx.body ?? null);
  const seen = store().idempotency.get(key);
  if (seen) {
    if (seen.fingerprint !== fingerprint) {
      throw problem(409, "IDEMPOTENCY_KEY_REUSED", "Idempotency key reused", ctx.requestId);
    }
    return { status: seen.status, body: seen.body };
  }
  const response = run();
  store().idempotency.set(key, { fingerprint, status: response.status, body: response.body });
  return response;
}

function myBookings(): Booking[] {
  return store().bookings.filter((b) => b.createdBy.icId === ME.icId);
}

const newestFirst = <T>(rows: T[], at: (row: T) => string) =>
  [...rows].sort((a, b) => at(b).localeCompare(at(a)));

// ── Handlers ────────────────────────────────────────────────────────────────

function createBooking(ctx: MockContext): UpstreamResponse {
  const body = (ctx.body ?? {}) as Partial<Up<"CreateBookingRequest">>;
  for (const field of ["productId", "clientId", "amount", "evidenceId"] as const) {
    if (!body[field]) throw invalid(ctx, field);
  }
  const terms = requireProduct(ctx, body.productId);
  const client = requireMyClient(ctx, body.clientId);
  const amount = Number(body.amount!.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw invalid(ctx, "amount", "INVALID", "amount must be a positive decimal");
  }
  if (body.amount!.currency !== terms.currency) {
    throw invalid(ctx, "amount.currency", "INVALID", `currency must be ${terms.currency}`);
  }

  const before = orderBookOut(terms);
  if (before.status === "CLOSED") {
    throw problem(409, "PRODUCT_CLOSED", "Product closed", ctx.requestId);
  }
  if (amount < terms.minTicket) {
    throw problem(422, "BELOW_MIN_TICKET", "Below minimum ticket", ctx.requestId, {
      detail: `The minimum is ${terms.minTicket} ${terms.currency}.`,
    });
  }
  if (terms.mode === "QUOTA") {
    const left = terms.target - Number(before.quotaUsed?.amount ?? 0);
    if (amount > left) {
      throw problem(409, "QUOTA_EXCEEDED", "Quota exceeded", ctx.requestId, {
        detail: `${left} ${terms.currency} of quota is left.`,
      });
    }
  }
  const evidence = store().evidence.get(body.evidenceId!);
  if (!evidence || evidence.clientId !== client.id) {
    throw problem(422, "EVIDENCE_REQUIRED", "Evidence required", ctx.requestId);
  }
  const readiness = readinessOf(client, terms.id);
  if (readiness.status !== "READY") {
    throw problem(422, "CLIENT_NOT_READY", "Client not ready", ctx.requestId, {
      errors: readiness.checks
        .filter((c) => c.status !== "PASSED")
        .map((c) => ({ field: c.key, code: c.status, message: `${c.key} is ${c.status}` })),
    });
  }
  const cashThb = client.aum * (client.cashIdlePct / 100);
  const cash = terms.currency === "THB" ? cashThb : cashThb / 36.5;
  if (amount > cash) {
    throw problem(422, "INSUFFICIENT_CASH", "Insufficient cash", ctx.requestId);
  }

  const { clientId: _owner, ...evidenceOut } = evidence;
  const booking: Booking = {
    bookingId: nextId("bk"),
    productId: terms.id,
    clientId: client.id,
    amount: money(amount, terms.currency),
    status: "BOOKED",
    placedVia: "IC",
    createdAt: new Date().toISOString(),
    createdBy: ME,
    cancelledAt: null,
    evidence: evidenceOut,
    checks: readiness.checks,
    version: 1,
    order: null,
    accountNo: accountNoOf(client.id),
  };
  store().bookings.push(booking);
  const order = terms.mode === "QUOTA" ? sendQuotaOrder(booking, terms) : null;

  emit(
    "booking.created",
    ME.icId,
    { type: "BOOKING", id: booking.bookingId, version: 1 },
    bookingOut(booking),
  );
  touchBook(terms);
  watchBasket(terms);
  return ok({ booking: bookingOut(booking), order: order ? orderOut(order, ME.icId) : null }, 201);
}

function cancelBooking(ctx: MockContext): UpstreamResponse {
  const booking = myBookings().find((b) => b.bookingId === ctx.params.bookingId);
  if (!booking) throw problem(404, "NOT_FOUND", "Booking not found", ctx.requestId);
  const order = orderOf(booking);
  const cancellable = booking.status === "BOOKED" && (order ? order.status === "SENT" : true);
  if (!cancellable) {
    throw problem(
      409,
      "BOOKING_NOT_CANCELLABLE",
      "Booking can no longer be cancelled",
      ctx.requestId,
    );
  }
  booking.status = "CANCELLED";
  booking.cancelledAt = new Date().toISOString();
  booking.version += 1;
  emit(
    "booking.cancelled",
    ME.icId,
    { type: "BOOKING", id: booking.bookingId, version: booking.version },
    bookingOut(booking),
  );
  const terms = productTerms(booking.productId);
  if (terms) touchBook(terms);
  return ok(bookingOut(booking));
}

function uploadEvidence(ctx: MockContext): UpstreamResponse {
  if (!(ctx.body instanceof FormData)) {
    throw invalid(ctx, "body", "INVALID", "multipart/form-data expected");
  }
  const form = ctx.body;
  const clientId = str(form.get("clientId"));
  const channel = str(form.get("channel"));
  const callId = str(form.get("callId"));
  const note = str(form.get("note"));
  const file = form.get("file");
  if (!clientId) throw invalid(ctx, "clientId");
  requireMyClient(ctx, clientId);
  if (!channel || !["CALL", "EMAIL", "CHAT", "OTHER"].includes(channel)) {
    throw invalid(ctx, "channel");
  }
  const hasFile = file instanceof File;
  if (hasFile === Boolean(callId)) {
    throw invalid(ctx, "file", "ONE_OF", "send exactly one of file or callId");
  }
  if (note && note.length > 1000)
    throw invalid(ctx, "note", "TOO_LONG", "note is at most 1000 characters");

  const base = {
    evidenceId: nextId("ev"),
    clientId,
    channel: channel as Up<"EvidenceChannel">,
    note: note ?? null,
    attachedAt: new Date().toISOString(),
  };
  let evidence: Evidence;
  if (hasFile) {
    if (file.size > MAX_EVIDENCE_BYTES) {
      throw problem(413, "FILE_TOO_LARGE", "File too large", ctx.requestId);
    }
    if (!EVIDENCE_TYPES.test(file.type)) {
      throw problem(415, "FILE_TYPE_NOT_ALLOWED", "File type not allowed", ctx.requestId);
    }
    evidence = {
      ...base,
      source: "FILE",
      file: { name: file.name, sizeBytes: file.size, mediaType: file.type },
    };
  } else {
    if (channel !== "CALL")
      throw invalid(ctx, "callId", "INVALID", "callId is for the CALL channel");
    const call = findCall(clientId, callId!);
    if (!call) throw invalid(ctx, "callId", "NOT_FOUND", "no such call for this client");
    evidence = { ...base, source: "CALL_LOG", callLog: toCallLog(call) };
  }
  store().evidence.set(evidence.evidenceId, evidence);
  const { clientId: _owner, ...out } = evidence;
  return ok(out, 201);
}

function createRequirementRequest(ctx: MockContext): UpstreamResponse {
  const body = (ctx.body ?? {}) as Partial<Up<"CreateRequirementRequest">>;
  if (!body.productId) throw invalid(ctx, "productId");
  if (!body.keys?.length) throw invalid(ctx, "keys");
  if (body.keys.some((k) => !["WEALTH", "ACKNOWLEDGE", "RISK_PROFILE"].includes(k))) {
    throw invalid(
      ctx,
      "keys",
      "INVALID",
      "only WEALTH, ACKNOWLEDGE and RISK_PROFILE can be requested",
    );
  }
  requireProduct(ctx, body.productId);
  const client = requireMyClient(ctx, body.clientId);
  const request: Up<"RequirementRequest"> = {
    requestId: nextId("rq"),
    clientId: client.id,
    productId: body.productId,
    keys: [...new Set(body.keys)],
    status: "SENT",
    sentAt: new Date().toISOString(),
    sentBy: ME,
    completedAt: null,
  };
  store().requests.push(request);
  scheduleRequirementCompletion(request);
  return ok(request, 201);
}

function createProposals(ctx: MockContext): UpstreamResponse {
  const body = (ctx.body ?? {}) as Partial<Up<"CreateProposalRequest">>;
  if (!body.productId) throw invalid(ctx, "productId");
  if (!body.clientIds?.length) throw invalid(ctx, "clientIds");
  if (!body.channels?.length) throw invalid(ctx, "channels");
  const fund = body.productId.startsWith("fund-");
  const terms = fund ? undefined : requireProduct(ctx, body.productId);
  const clients = body.clientIds.map((id) => requireMyClient(ctx, id));
  if (terms?.minTier) {
    const floor = TIER_RANK.indexOf(terms.minTier);
    const below = clients.filter((c) => TIER_RANK.indexOf(upper(c.membershipTier)) < floor);
    if (below.length) {
      throw problem(422, "CLIENT_TIER_NOT_ELIGIBLE", "Client tier not eligible", ctx.requestId, {
        errors: below.map((c) => ({
          field: "clientIds",
          code: "BELOW_MIN_TIER",
          message: `${c.id} is below ${terms.minTier}`,
        })),
      });
    }
  }
  const sentAt = new Date().toISOString();
  const rows: Up<"Proposal">[] = clients.map((c) => ({
    proposalId: nextId("prp"),
    productId: body.productId!,
    clientId: c.id,
    channels: [...new Set(body.channels)],
    sentAt,
    sentBy: ME,
  }));
  store().proposals.push(...rows);
  return ok({ data: rows }, 201);
}

function listTransactions(ctx: MockContext): UpstreamResponse {
  const q = ctx.query ?? {};
  const asset = str(q.asset);
  if (!asset || !["STOCK", "TFEX", "MUTUAL_FUND"].includes(asset)) throw invalid(ctx, "asset");
  const limit = q.limit === undefined ? 50 : Number(q.limit);
  const offset = q.offset === undefined ? 0 : Number(q.offset);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw invalid(ctx, "limit", "OUT_OF_RANGE", "limit must be between 1 and 200");
  }
  if (!Number.isInteger(offset) || offset < 0)
    throw invalid(ctx, "offset", "OUT_OF_RANGE", "offset must be ≥ 0");
  const mine = new Set(mockClients.map((c) => c.id));
  const text = str(q.q)?.toLowerCase();
  const rows = newestFirst(
    store().transactions.filter(
      (t) =>
        t.asset === asset &&
        mine.has(t.clientId) &&
        (!q.clientId || t.clientId === q.clientId) &&
        (!q.status || t.status === q.status) &&
        (!q.side || t.side === q.side) &&
        (!q.channel || t.channel === q.channel) &&
        (!text ||
          [t.clientId, t.accountNo, t.symbol, t.name].some((v) => v.toLowerCase().includes(text))),
    ),
    (t) => t.executedAt,
  );
  return ok({
    data: rows.slice(offset, offset + limit),
    page: { nextCursor: null, total: rows.length },
  });
}

// ── Routes ──────────────────────────────────────────────────────────────────

export const orderRoutes: MockRoutes = {
  "GET /order-books": (ctx) => {
    requireAccessToken(ctx);
    const desk = str(ctx.query?.desk) as Desk | undefined;
    if (!desk || !DESKS.includes(desk)) throw invalid(ctx, "desk");
    const status = str(ctx.query?.status);
    const data = productsOnDesk(desk)
      .map((terms) => orderBookOut(terms))
      .filter((book) => !status || book.status === status);
    return ok({ data });
  },

  "GET /order-books/{productId}": (ctx) => {
    requireAccessToken(ctx);
    const terms = requireProduct(ctx, ctx.params.productId);
    const bookings = myBookings().filter((b) => b.productId === terms.id);
    const ids = new Set(bookings.map((b) => b.bookingId));
    const orders = store()
      .orders.filter((o) => o.productId === terms.id && o.allBookingIds.some((id) => ids.has(id)))
      .map((o) => orderOut(o, ME.icId));
    return ok({
      book: orderBookOut(terms),
      bookings: bookings.map(bookingOut),
      orders,
      otherIcs: otherIcsOut(terms),
    });
  },

  "GET /bookings": (ctx) => {
    requireAccessToken(ctx);
    const q = ctx.query ?? {};
    const text = str(q.q)?.toLowerCase();
    const rows = newestFirst(
      myBookings().filter(
        (b) =>
          (!q.clientId || b.clientId === q.clientId) &&
          (!q.productId || b.productId === q.productId) &&
          (!q.status || b.status === q.status) &&
          (!q.desk || productTerms(b.productId)?.desk === q.desk) &&
          (!text ||
            [b.clientId, b.accountNo, b.productId, productTerms(b.productId)?.name ?? ""].some(
              (v) => v.toLowerCase().includes(text),
            )),
      ),
      (b) => b.createdAt,
    );
    return ok(cursorPage(rows.map(bookingOut), q, ctx.requestId));
  },

  "POST /bookings": (ctx) => {
    requireAccessToken(ctx);
    return idempotent(ctx, () => createBooking(ctx));
  },

  "POST /bookings/{bookingId}/cancellation": (ctx) => {
    requireAccessToken(ctx);
    return idempotent(ctx, () => cancelBooking(ctx));
  },

  "GET /order-readiness": (ctx) => {
    requireAccessToken(ctx);
    const terms = requireProduct(ctx, str(ctx.query?.productId));
    const clientId = str(ctx.query?.clientId);
    const clients = clientId ? [requireMyClient(ctx, clientId)] : mockClients;
    return ok({ data: clients.map((c) => readinessOf(c, terms.id)) });
  },

  "GET /requirement-requests": (ctx) => {
    requireAccessToken(ctx);
    const q = ctx.query ?? {};
    const data = newestFirst(
      store().requests.filter(
        (r) =>
          r.sentBy.icId === ME.icId &&
          (!q.productId || r.productId === q.productId) &&
          (!q.clientId || r.clientId === q.clientId),
      ),
      (r) => r.sentAt,
    );
    return ok({ data });
  },

  "POST /requirement-requests": (ctx) => {
    requireAccessToken(ctx);
    return idempotent(ctx, () => createRequirementRequest(ctx));
  },

  "POST /order-evidence": (ctx) => {
    requireAccessToken(ctx);
    return idempotent(ctx, () => uploadEvidence(ctx));
  },

  "GET /proposals": (ctx) => {
    requireAccessToken(ctx);
    const q = ctx.query ?? {};
    const data = newestFirst(
      store().proposals.filter(
        (p) =>
          p.sentBy.icId === ME.icId &&
          (!q.productId || p.productId === q.productId) &&
          (!q.clientId || p.clientId === q.clientId) &&
          (!q.asset || (q.asset === "MUTUAL_FUND") === p.productId.startsWith("fund-")) &&
          (!q.desk || productTerms(p.productId)?.desk === q.desk),
      ),
      (p) => p.sentAt,
    );
    return ok({ data });
  },

  "POST /proposals": (ctx) => {
    requireAccessToken(ctx);
    return idempotent(ctx, () => createProposals(ctx));
  },

  "GET /transactions": (ctx) => {
    requireAccessToken(ctx);
    return listTransactions(ctx);
  },

  "GET /fx-rates": (ctx) => {
    requireAccessToken(ctx);
    if (ctx.query?.pair !== "USDTHB")
      throw invalid(ctx, "pair", "INVALID", "only USDTHB is offered");
    const midnight = new Date();
    midnight.setUTCHours(0, 0, 0, 0);
    return ok({ pair: "USDTHB", rate: "36.5000", asOf: midnight.toISOString() });
  },

  "GET /order-activities": (ctx) => {
    requireAccessToken(ctx);
    const since = str(ctx.query?.since);
    const limit = ctx.query?.limit === undefined ? 100 : Number(ctx.query.limit);
    const data = newestFirst(
      store().activities.filter((a) => a.icId === ME.icId && (!since || a.occurredAt >= since)),
      (a) => a.occurredAt,
    )
      .slice(0, limit)
      .map(({ icId: _icId, ...activity }) => activity);
    return ok({ data });
  },
};
