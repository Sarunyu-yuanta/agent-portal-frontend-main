/**
 * One product's book, and the readiness of the IC's roster against it, read
 * from the BFF (`GET /order-books/{productId}`, `GET /order-readiness`).
 *
 * **Mock mode is not served from here.** A book in mock mode is derived from
 * the order store (`store/orders-context`), which the booking form mutates in
 * memory — a bundled snapshot would not see a booking placed a second ago. So
 * these endpoints' `mock` answers nothing, and `hooks/use-order-books` reads the
 * store whenever `endpoint.isMock` is true. In http mode the BFF is the store.
 *
 * What the BFF does not send, by design (contract `orders.md`, Q-OR-12): other
 * ICs' bookings. They arrive as one aggregate on the card, so a book built from
 * here lists this IC's bookings only, and the deal-wide figures
 * (`bookedAmount`, `dealBookedAmount`, `quotaUsed`, `confirmedAmount`, a
 * round's total) are taken
 * from the aggregate rather than summed.
 */

import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { apiFetch } from "@/lib/api/http";
import { callLogParts } from "@/features/clients/api/client-kyc.api";
import { ApiError } from "@/lib/api/errors";
import type { Dictionary } from "@/i18n/dictionaries/th";
import type { Desk } from "@/features/orders/lib/bookable-products";
import { assembleBook } from "@/features/orders/lib/order-book";
import { REQUIREMENT_CATALOG } from "@/features/orders/lib/order-requirements";
import type {
  Booking,
  ClientReadiness,
  OrderBook,
  OrderBookStatus,
  OrderEvidence,
  OrderSubmission,
  ProposalChannel,
  ProposalLog,
  RequirementDetail,
  RequirementItem,
  RequirementKey,
  RequirementRequest,
} from "@/types/order";

// ── Schemas (BFF contract, `docs/api/openapi/bff`) ───────────────────────────

const DESKS = ["GLOBAL_STRUCTURED", "THAI_STRUCTURED", "FIXED_INCOME", "GLOBAL_BOND"] as const;

const cardSchema = z.object({
  productId: z.string(),
  productName: z.string(),
  productType: z.string(),
  desk: z.enum(DESKS),
  mode: z.enum(["BASKET", "QUOTA"]),
  currency: z.string(),
  logos: z.array(z.string()),
  targetAmount: z.number(),
  minTicket: z.number(),
  bookedAmount: z.number(),
  myBookedAmount: z.number(),
  otherIcsAmount: z.number(),
  confirmedAmount: z.number(),
  quotaUsed: z.number().nullish(),
  quotaRemaining: z.number().nullish(),
  phase: z.enum(["COLLECTING", "READY", "PROCESSING", "COMPLETED", "REJECTED"]),
  isOpen: z.boolean(),
});

const checkKey = z.enum(["WEALTH", "ACKNOWLEDGE", "KYC", "RISK_PROFILE"]);

const checkSchema = z.object({
  key: checkKey,
  status: z.enum(["PASSED", "PENDING", "EXPIRED", "MISSING", "FAILED"]),
  value: z.string().nullable(),
  system: z.string(),
  selfService: z.boolean(),
  detail: z
    .object({
      code: z.enum([
        "DECLARATION_EXPIRED",
        "NO_KYC",
        "KYC_UNREADABLE",
        "KYC_EXPIRED_TODAY",
        "KYC_EXPIRED",
        "RISK_BELOW",
      ]),
      date: z.string().optional(),
      days: z.number().optional(),
      required: z.string().optional(),
    })
    .nullable(),
});

export const evidenceSchema = z.object({
  id: z.string(),
  channel: z.enum(["CALL", "EMAIL", "CHAT", "OTHER"]),
  source: z.enum(["FILE", "CALL_LOG"]),
  file: z.object({ name: z.string(), sizeBytes: z.number(), mediaType: z.string() }).optional(),
  callLog: z
    .object({
      callId: z.string(),
      startedAt: z.string(),
      durationSeconds: z.number(),
      direction: z.enum(["INBOUND", "OUTBOUND"]),
      summary: z.string(),
    })
    .optional(),
  note: z.string().nullish(),
  attachedAt: z.string(),
});

export const bookingSchema = z.object({
  id: z.string(),
  productId: z.string(),
  clientId: z.string(),
  clientName: z.string(),
  amount: z.number(),
  status: z.enum(["BOOKED", "CANCELLED"]),
  placedVia: z.enum(["IC", "APP"]),
  createdAt: z.string(),
  createdBy: z.string(),
  evidence: evidenceSchema.nullish(),
  checks: z.array(checkSchema),
});

export const orderSchema = z.object({
  id: z.string(),
  bookingIds: z.array(z.string()),
  amount: z.number(),
  status: z.enum(["SENT", "PROCESSING", "COMPLETED", "REJECTED"]),
  backendRef: z.string(),
  submittedAt: z.string(),
  submittedBy: z.string(),
  settledAt: z.string().nullable(),
});

export const requestSchema = z.object({
  id: z.string(),
  clientId: z.string(),
  clientName: z.string(),
  productId: z.string(),
  keys: z.array(z.enum(["WEALTH", "ACKNOWLEDGE", "RISK_PROFILE"])),
  status: z.enum(["SENT", "COMPLETED"]),
  sentAt: z.string(),
  sentBy: z.string(),
  completedAt: z.string().nullable(),
});

const orderBookViewSchema = z.object({
  book: cardSchema,
  otherIcs: z.array(
    z.object({
      phase: z.enum(["PENDING", "PROCESSING", "COMPLETED", "CANCELLED"]),
      cancelled: z.boolean(),
      count: z.number(),
      amount: z.number(),
    }),
  ),
  bookings: z.array(bookingSchema),
  orders: z.array(orderSchema),
  requirementRequests: z.array(requestSchema),
});

const readinessListSchema = z.object({
  data: z.array(
    z.object({
      clientId: z.string(),
      status: z.enum(["READY", "IN_REVIEW", "BLOCKED"]),
      checks: z.array(checkSchema),
    }),
  ),
});

export const proposalSchema = z.object({
  id: z.string(),
  productId: z.string().optional(),
  clientId: z.string(),
  clientName: z.string(),
  channels: z.array(z.enum(["APP", "EMAIL", "LINE"])),
  sentAt: z.string(),
  sentBy: z.string(),
});

export const proposalListSchema = z.object({ data: z.array(proposalSchema) });

const cardListSchema = z.object({ data: z.array(cardSchema) });

export type OrderBookView = z.infer<typeof orderBookViewSchema>;
type ProposalList = z.infer<typeof proposalListSchema>;
type CardList = z.infer<typeof cardListSchema>;
export type OrderBookCard = z.infer<typeof cardSchema>;
type ReadinessList = z.infer<typeof readinessListSchema>;

// ── Endpoints ────────────────────────────────────────────────────────────────

/** `null` when the id is no product (404 `PRODUCT_NOT_FOUND`), as the store hook answers. */
export const orderBookViewEndpoint = defineEndpoint("order-book", {
  // Served by the order store in mock mode — see the module note.
  mock: (_productId: string): OrderBookView | null => null,
  http: async (signal, productId: string) => {
    try {
      return await apiFetch(`/order-books/${encodeURIComponent(productId)}`, {
        schema: orderBookViewSchema,
        signal,
      });
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  },
});

export const orderReadinessEndpoint = defineEndpoint("order-readiness", {
  mock: (_productId: string): ReadinessList => ({ data: [] }),
  http: (signal, productId: string) =>
    apiFetch("/order-readiness", { query: { productId }, schema: readinessListSchema, signal }),
});

/** A desk's books, as cards — what can still be booked (`isOpen`). Arg: the API's desk word. */
export const orderBookCardsEndpoint = defineEndpoint("order-book-cards", {
  mock: (_desk: string): CardList => ({ data: [] }),
  http: (signal, desk: string) =>
    apiFetch("/order-books", { query: { desk }, schema: cardListSchema, signal }),
});

/** Every offer sent on one product (the log keeps re-pitches as rows of their own). */
export const productProposalsEndpoint = defineEndpoint("proposals", {
  // Served by the order store in mock mode — see the module note.
  mock: (_productId: string): ProposalList => ({ data: [] }),
  http: (signal, productId: string) =>
    apiFetch("/proposals", { query: { productId }, schema: proposalListSchema, signal }),
});

function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

// ── Mapping ──────────────────────────────────────────────────────────────────

const DESK_LABEL: Record<(typeof DESKS)[number], Desk> = {
  GLOBAL_STRUCTURED: "Global Structured",
  THAI_STRUCTURED: "Thai Structured",
  FIXED_INCOME: "Fixed Income",
  GLOBAL_BOND: "Global Bond",
};

const REQ_KEY: Record<z.infer<typeof checkKey>, RequirementKey> = {
  WEALTH: "wealth",
  ACKNOWLEDGE: "acknowledge",
  KYC: "kyc",
  RISK_PROFILE: "risk-profile",
};

const lower = <T extends string>(value: T) => value.toLowerCase() as Lowercase<T>;
const kebab = (value: string) => value.toLowerCase().replaceAll("_", "-");

function toDetail(d: z.infer<typeof checkSchema>["detail"]): RequirementDetail | null {
  if (!d) return null;
  switch (d.code) {
    case "DECLARATION_EXPIRED":
      return { code: "declaration-expired" };
    case "NO_KYC":
      return { code: "no-kyc" };
    case "KYC_UNREADABLE":
      return { code: "kyc-unreadable", date: d.date ?? "" };
    case "KYC_EXPIRED_TODAY":
      return { code: "kyc-expired-today", date: d.date ?? "" };
    case "KYC_EXPIRED":
      return { code: "kyc-expired", days: d.days ?? 0, date: d.date ?? "" };
    case "RISK_BELOW":
      return { code: "risk-below", required: d.required ?? "" };
  }
}

export function toRequirementItem(c: z.infer<typeof checkSchema>): RequirementItem {
  const key = REQ_KEY[c.key];
  return {
    key,
    // The label is this app's wording, not the API's — read off the catalogue.
    label: REQUIREMENT_CATALOG[key].label,
    value: c.value,
    system: c.system,
    status: lower(c.status),
    selfService: c.selfService,
    detail: toDetail(c.detail),
  };
}

function toEvidence(e: z.infer<typeof evidenceSchema>): OrderEvidence {
  return {
    channel: lower(e.channel),
    source: e.source === "CALL_LOG" ? "call-log" : "file",
    ...(e.file && {
      fileName: e.file.name,
      fileSize: e.file.sizeBytes,
      fileType: e.file.mediaType,
    }),
    ...(e.callLog && {
      callLog: {
        id: e.callLog.callId,
        ...callLogParts(e.callLog.startedAt),
        duration: `${Math.round(e.callLog.durationSeconds / 60)} min`,
        direction: lower(e.callLog.direction),
        summary: e.callLog.summary,
      },
    }),
    ...(e.note && { note: e.note }),
    attachedAt: e.attachedAt,
  };
}

export function toBooking(b: z.infer<typeof bookingSchema>): Booking {
  return {
    id: b.id,
    productId: b.productId,
    clientId: b.clientId,
    clientName: b.clientName,
    amount: b.amount,
    createdAt: b.createdAt,
    createdBy: b.createdBy,
    status: lower(b.status),
    ...(b.evidence && { evidence: toEvidence(b.evidence) }),
    placedVia: lower(b.placedVia),
    // No snapshot is no checks, not an empty list: `checksAtBooking` stands in
    // for a booking that predates them, and `[]` would show none at all.
    ...(b.checks.length > 0 && { checks: b.checks.map(toRequirementItem) }),
  };
}

export function toSubmission(o: z.infer<typeof orderSchema>, productId: string): OrderSubmission {
  return {
    id: o.id,
    productId,
    bookingIds: o.bookingIds,
    submittedAt: o.submittedAt,
    submittedBy: o.submittedBy,
    status: lower(o.status),
    backendRef: o.backendRef,
    settledAt: o.settledAt,
    amount: o.amount,
  };
}

export function toRequest(r: z.infer<typeof requestSchema>): RequirementRequest {
  return {
    id: r.id,
    clientId: r.clientId,
    clientName: r.clientName,
    productId: r.productId,
    keys: r.keys.map((k) => REQ_KEY[k]),
    sentAt: r.sentAt,
    sentBy: r.sentBy,
    status: lower(r.status),
    completedAt: r.completedAt,
  };
}

/** `fallbackProductId`: the list was asked for by product, and a row may leave it off. */
export function toProposalLog(
  p: z.infer<typeof proposalSchema>,
  fallbackProductId = "",
): ProposalLog {
  return {
    id: p.id,
    productId: p.productId ?? fallbackProductId,
    clientId: p.clientId,
    clientName: p.clientName,
    sentAt: p.sentAt,
    sentBy: p.sentBy,
    channels: p.channels.map((c) => lower(c) as ProposalChannel),
  };
}

/** The API's desk word for each desk — the arg of {@link orderBookCardsEndpoint}. */
export const API_DESK: Record<Desk, (typeof DESKS)[number]> = {
  "Global Structured": "GLOBAL_STRUCTURED",
  "Thai Structured": "THAI_STRUCTURED",
  "Fixed Income": "FIXED_INCOME",
  "Global Bond": "GLOBAL_BOND",
};

/**
 * The BFF's view as the app's {@link OrderBook}.
 *
 * Assembled the same way as in mock mode (`assembleBook`), from this IC's
 * bookings, then the deal-wide figures are replaced with the card's aggregate:
 * summed off this IC's bookings alone they would describe a smaller deal.
 */
export function toOrderBook(view: OrderBookView, t: Dictionary): OrderBook {
  const card = view.book;
  const mode = lower(card.mode);
  const submissions = view.orders.map((o) => toSubmission(o, card.productId));
  const book = assembleBook(
    {
      id: card.productId,
      name: card.productName,
      type: card.productType,
      desk: DESK_LABEL[card.desk],
      mode,
      logos: card.logos,
      currency: card.currency,
      targetAmount: card.targetAmount,
      minTicket: card.minTicket,
    },
    view.bookings.map(toBooking),
    submissions,
    view.requirementRequests.map(toRequest),
    t,
  );

  const latest = book.submissions[0];
  const quotaUsed = card.quotaUsed ?? book.quotaUsed;
  return {
    ...book,
    // Basket: the open round, every IC's. Quota books send each booking as it
    // is placed, so their open round is what this IC has not sent — none.
    bookedAmount: mode === "basket" ? card.bookedAmount : book.bookedAmount,
    // A basket is booked once: before its order the deal is the open round,
    // after it the round that order carried.
    dealBookedAmount:
      mode === "quota"
        ? quotaUsed
        : card.bookedAmount > 0 || !latest
          ? card.bookedAmount
          : (latest.amount ?? 0),
    quotaUsed,
    quotaRemaining: card.quotaRemaining ?? Math.max(0, card.targetAmount - quotaUsed),
    confirmedAmount: card.confirmedAmount,
    status: lower(card.phase) as OrderBookStatus,
    otherIcs: view.otherIcs.map((g) => ({ ...g, phase: lower(g.phase) })),
  };
}

/** Readiness per client, as `clientReadiness` answers it in mock mode. */
export function toReadinessMap(list: ReadinessList): Map<string, ClientReadiness> {
  const byClient = new Map<string, ClientReadiness>();
  for (const row of list.data) {
    const items = row.checks.map(toRequirementItem);
    byClient.set(row.clientId, {
      clientId: row.clientId,
      status: kebab(row.status) as ClientReadiness["status"],
      items,
      outstanding: items.filter((i) => i.status !== "passed"),
    });
  }
  return byClient;
}
