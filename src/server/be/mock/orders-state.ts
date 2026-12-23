/**
 * Mock backend — Orders: the state and the rules behind it.
 *
 * A stand-in for the real order system, so the BFF and the screens can run the
 * whole flow before it exists: bookings, the back office taking orders up and
 * answering them, clients finishing their forms. Those last two happen on
 * timers here and are reported the way the real backend will report them — as
 * webhooks into the BFF (`webhookInbox().receive`, in-process), which the
 * browser then hears over SSE. They replace the three timers that used to live
 * in `orders-context.tsx`.
 *
 * Seeded from the same fictional fixtures the UI's mock mode uses, reshaped
 * into the Upstream contract (docs/api/openapi/upstream/components/orders.yaml).
 * Product terms and the readiness rules are read from the same catalogue and
 * functions the UI uses, so both modes agree on what a product is.
 */

import type { Up } from "@/server/contract";
import { signWebhook, webhookInbox, type WebhookEnvelope } from "@/server/events/webhook";
import { reportError } from "@/lib/report-error";
import { mockClients } from "@/mocks/mock-data";
import { getAccountIdentities } from "@/mocks/client-profiles";
import { getCallLogs } from "@/mocks/call-log-data";
import { MOCK_CURRENT_IC } from "@/mocks/session";
import {
  BACKOFFICE_ACTOR,
  ORDER_ACTOR,
  seedBookings,
  seedOfferedProposals,
  seedProposals,
  seedRequirementRequests,
  seedSubmissions,
} from "@/mocks/order-mock-data";
import { mockTransactions } from "@/mocks/transaction-mock-data";
import {
  bookableProductsForDesk,
  bookingModeForId,
  deskForId,
  findBookableProduct,
  type Desk as CatalogDesk,
} from "@/features/orders/lib/bookable-products";
import { minTicketFor, orderTargetFor } from "@/features/orders/lib/order-book";
import { clientReadiness } from "@/features/orders/lib/order-requirements";
import { proposalMinTier } from "@/features/orders/lib/proposal-eligibility";
import type { CallLogEntry } from "@/types/call-log";
import type { Client } from "@/types/client";
import type {
  OrderEvidence,
  RequirementItem,
  RequirementKey as AppRequirementKey,
  RequirementRequest as AppRequirementRequest,
} from "@/types/order";
import type { ClientTransaction, TransactionAsset as AppAsset } from "@/types/transaction";
import { MOCK_IC_ID } from "./auth";
import { flushMockDb, mockTable, resetMockTable } from "./db";

export type Booking = Up<"Booking">;
export type Order = Up<"Order"> & {
  /** Every IC's bookings in the order; `bookingIds` on the wire is only the reader's. */
  allBookingIds: string[];
};
export type RequirementRequest = Up<"RequirementRequest">;
export type Proposal = Up<"Proposal">;
export type Evidence = Up<"Evidence"> & { clientId: string };
export type Transaction = Up<"Transaction">;
export type OrderActivity = Up<"OrderActivity"> & { icId: string };
export type Desk = Up<"Desk">;
export type IcRef = Up<"IcRef">;

// ── Identities ──────────────────────────────────────────────────────────────

export const ME: IcRef = { icId: MOCK_IC_ID, name: MOCK_CURRENT_IC.name };
export const BACK_OFFICE: IcRef = { icId: "BO-000001", name: BACKOFFICE_ACTOR };

/** The other desks' ICs in the fixtures, by name — fictional ids. */
const OTHER_ICS: Record<string, string> = {
  "Nalinee Vorakit": "IC-000412",
  "Korn Panitchpakdi": "IC-000518",
};

function icByName(name: string): IcRef {
  if (name === ORDER_ACTOR) return ME;
  if (name === BACKOFFICE_ACTOR) return BACK_OFFICE;
  return { icId: OTHER_ICS[name] ?? "IC-000999", name };
}

// ── Enums ───────────────────────────────────────────────────────────────────

const DESK: Record<CatalogDesk, Desk> = {
  "Global Structured": "GLOBAL_STRUCTURED",
  "Thai Structured": "THAI_STRUCTURED",
  "Fixed Income": "FIXED_INCOME",
  "Global Bond": "GLOBAL_BOND",
};
export const CATALOG_DESK = Object.fromEntries(
  Object.entries(DESK).map(([k, v]) => [v, k]),
) as Record<Desk, CatalogDesk>;

const REQ_KEY: Record<AppRequirementKey, Up<"RequirementKey">> = {
  wealth: "WEALTH",
  acknowledge: "ACKNOWLEDGE",
  kyc: "KYC",
  "risk-profile": "RISK_PROFILE",
};
const APP_REQ_KEY = Object.fromEntries(Object.entries(REQ_KEY).map(([k, v]) => [v, k])) as Record<
  Up<"RequirementKey">,
  AppRequirementKey
>;

const ASSET: Record<AppAsset, Up<"TransactionAsset">> = {
  stock: "STOCK",
  tfex: "TFEX",
  "mutual-fund": "MUTUAL_FUND",
};

export const upper = <T extends string>(value: string) =>
  value.toUpperCase().replace(/-/g, "_") as T;

// ── Money ───────────────────────────────────────────────────────────────────

export function money(amount: number, currency: string): Up<"Money"> {
  return { amount: amount.toFixed(2), currency };
}

const sum = (amounts: number[]) => amounts.reduce((total, n) => total + n, 0);
const amountOf = (b: Booking) => Number(b.amount.amount);

// ── Products ────────────────────────────────────────────────────────────────

export type ProductTerms = {
  id: string;
  name: string;
  type: string;
  desk: Desk;
  mode: Up<"BookingMode">;
  currency: string;
  logos: string[];
  target: number;
  minTicket: number;
  couponPct: number | null;
  minTier: Up<"MembershipTier"> | null;
};

export function productTerms(productId: string): ProductTerms | undefined {
  const product = findBookableProduct(productId);
  if (!product) return undefined;
  const coupon = Number.parseFloat(product.coupon ?? "");
  const minTier = proposalMinTier({ id: productId, minTier: undefined });
  return {
    id: product.id,
    name: product.underlying,
    type: product.productName,
    desk: DESK[deskForId(product.id)],
    mode: bookingModeForId(product.id) === "quota" ? "QUOTA" : "BASKET",
    currency: product.currency,
    logos: product.logos,
    target: orderTargetFor(product),
    minTicket: minTicketFor(product),
    couponPct: Number.isFinite(coupon) ? coupon : null,
    minTier: minTier ? upper<Up<"MembershipTier">>(minTier) : null,
  };
}

export function productsOnDesk(desk: Desk): ProductTerms[] {
  return bookableProductsForDesk(CATALOG_DESK[desk])
    .map((p) => productTerms(p.id))
    .filter((p): p is ProductTerms => p !== undefined);
}

// ── Clients ─────────────────────────────────────────────────────────────────

/** The signed-in IC's book. */
export function myClient(clientId: string): Client | undefined {
  return mockClients.find((c) => c.id === clientId);
}

export function accountNoOf(clientId: string): string {
  return getAccountIdentities()[clientId]?.accountNo ?? `${clientId}01`;
}

// ── Evidence and call logs ──────────────────────────────────────────────────

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** `"14 Jul 2026"` + `"10:30"` (Bangkok) → ISO. */
function callStartedAt(call: CallLogEntry): string {
  const [day, mon, year] = call.date.split(" ");
  const month = String(MONTHS.indexOf(mon ?? "") + 1).padStart(2, "0");
  const iso = `${year}-${month}-${String(day).padStart(2, "0")}T${call.time}:00+07:00`;
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? new Date(0).toISOString() : at.toISOString();
}

export function toCallLog(call: CallLogEntry): NonNullable<Up<"Evidence">["callLog"]> {
  return {
    callId: call.id,
    startedAt: callStartedAt(call),
    durationSeconds: (Number.parseInt(call.duration, 10) || 0) * 60,
    direction: call.direction === "inbound" ? "INBOUND" : "OUTBOUND",
    summary: call.summary,
  };
}

export function findCall(clientId: string, callId: string): CallLogEntry | undefined {
  return getCallLogs(clientId).find((c) => c.id === callId);
}

function seedEvidence(id: string, clientId: string, e: OrderEvidence): Evidence {
  return {
    evidenceId: `ev-${id}`,
    clientId,
    channel: upper(e.channel),
    source: e.source === "call-log" ? "CALL_LOG" : "FILE",
    ...(e.source === "file" && {
      file: { name: e.fileName ?? "", sizeBytes: e.fileSize ?? 0, mediaType: e.fileType ?? "" },
    }),
    ...(e.callLog && {
      callLog: toCallLog({ ...e.callLog, id: e.callLog.id } as CallLogEntry),
    }),
    note: e.note ?? null,
    attachedAt: e.attachedAt,
  };
}

// ── Readiness ───────────────────────────────────────────────────────────────

function toCheck(item: RequirementItem): Up<"RequirementCheck"> {
  const d = item.detail;
  return {
    key: REQ_KEY[item.key],
    status: upper(item.status),
    value: item.value,
    system: item.system,
    selfService: item.selfService,
    detail: d
      ? {
          code: upper(d.code),
          ...("date" in d && { date: d.date }),
          ...("days" in d && { days: d.days }),
          ...("required" in d && { required: d.required }),
        }
      : null,
  };
}

// ── The store ───────────────────────────────────────────────────────────────

type Timer = ReturnType<typeof setTimeout>;

type Store = {
  bookings: Booking[];
  orders: Order[];
  requests: RequirementRequest[];
  proposals: Proposal[];
  evidence: Map<string, Evidence>;
  transactions: Transaction[];
  activities: OrderActivity[];
  /** Per product, bumped on every change — `OrderBook.version`. */
  bookVersions: Map<string, number>;
  idempotency: Map<string, { fingerprint: string; status: number; body: unknown }>;
  timers: Set<Timer>;
  seq: number;
  eventSeq: number;
};

/** How long the stand-in back office and clients take. Tests set them to 0. */
export const MOCK_DELAYS = {
  /** Back office taking an order up (quota: SENT → PROCESSING; basket: collecting a full basket). */
  pickupMs: 10_000,
  /** Back office answering an order it has taken up. */
  turnaroundMs: 12_000,
  /** A client finishing the forms a request sent them to. */
  requirementMs: 15_000,
};

function seedStore(): Store {
  const bookings: Booking[] = seedBookings.map((b) => ({
    bookingId: b.id,
    productId: b.productId,
    clientId: b.clientId,
    amount: money(b.amount, productTerms(b.productId)?.currency ?? "THB"),
    status: b.status === "cancelled" ? "CANCELLED" : "BOOKED",
    placedVia: b.placedVia === "app" ? "APP" : "IC",
    createdAt: b.createdAt,
    createdBy: icByName(b.createdBy),
    cancelledAt: b.status === "cancelled" ? b.createdAt : null,
    evidence: b.evidence ? seedEvidence(b.id, b.clientId, b.evidence) : null,
    checks: (b.checks ?? []).map(toCheck),
    version: b.status === "cancelled" ? 2 : 1,
    order: null,
    accountNo: accountNoOf(b.clientId),
  }));
  const byId = new Map(bookings.map((b) => [b.bookingId, b]));

  const orders: Order[] = seedSubmissions.map((s) => {
    const carried = s.bookingIds.map((id) => byId.get(id)).filter((b) => b !== undefined);
    const productId = s.productId;
    const mode = productTerms(productId)?.mode;
    return {
      orderId: s.id,
      productId,
      bookingIds: s.bookingIds,
      allBookingIds: s.bookingIds,
      amount: money(sum(carried.map(amountOf)), productTerms(productId)?.currency ?? "THB"),
      status: upper(s.status),
      backendRef: s.backendRef,
      submittedAt: s.submittedAt,
      // A basket is collected by the back office, a quota order is sent by the IC.
      submittedBy: mode === "BASKET" ? BACK_OFFICE : ME,
      settledAt: s.settledAt,
      rejectReason:
        s.status === "rejected"
          ? { code: "ISSUER_ALLOCATION_CUT", message: "Issuer reduced the allocation" }
          : null,
      version: s.status === "processing" || s.status === "sent" ? 1 : 2,
    };
  });

  const requests: RequirementRequest[] = seedRequirementRequests.map((r) => ({
    requestId: r.id,
    clientId: r.clientId,
    productId: r.productId,
    keys: r.keys.map((k) => REQ_KEY[k]) as Up<"SelfServiceKey">[],
    status: r.status === "completed" ? "COMPLETED" : "SENT",
    sentAt: r.sentAt,
    sentBy: ME,
    completedAt: r.completedAt,
  }));

  const proposals: Proposal[] = [...seedProposals, ...seedOfferedProposals].map((p) => ({
    proposalId: p.id,
    productId: p.productId,
    clientId: p.clientId,
    channels: p.channels.filter((c) => c !== "voice-ai").map((c) => upper(c)),
    sentAt: p.sentAt,
    sentBy: ME,
  }));

  const transactions: Transaction[] = (Object.values(mockTransactions) as ClientTransaction[][])
    .flat()
    .map((t) => ({
      transactionId: t.id,
      executedAt: t.at,
      clientId: t.clientId,
      accountNo: accountNoOf(t.clientId),
      asset: ASSET[t.asset],
      symbol: t.symbol,
      name: t.name,
      side: upper(t.side),
      quantity: String(t.quantity),
      price: String(t.price),
      amount: money(t.amount, t.currency),
      channel: t.channel,
      status: upper(t.status),
      version: 1,
    }));

  // What the bell would have collected before the page opened: settled orders
  // and the forms clients have finished.
  const settled: OrderActivity[] = orders
    .filter((o) => o.settledAt && (o.status === "COMPLETED" || o.status === "REJECTED"))
    .map((o) => ({
      id: `act-${o.orderId}`,
      icId: ME.icId,
      type: "ORDER_SETTLED" as const,
      occurredAt: o.settledAt!,
      productId: o.productId,
      clientId: null,
      requirementKeys: [],
      order: { orderId: o.orderId, status: o.status, backendRef: o.backendRef },
      amount: null,
    }));
  const completed: OrderActivity[] = requests
    .filter((r) => r.status === "COMPLETED" && r.completedAt)
    .map((r) => ({
      id: `act-${r.requestId}`,
      icId: ME.icId,
      type: "REQUIREMENT_COMPLETED" as const,
      occurredAt: r.completedAt!,
      productId: r.productId,
      clientId: r.clientId,
      requirementKeys: r.keys,
      order: null,
      amount: null,
    }));
  const activities = [...settled, ...completed].sort((a, b) =>
    b.occurredAt.localeCompare(a.occurredAt),
  );

  return {
    bookings,
    orders,
    requests,
    proposals,
    evidence: new Map(),
    transactions,
    activities,
    bookVersions: new Map(),
    idempotency: new Map(),
    timers: new Set(),
    seq: 0,
    eventSeq: 0,
  };
}

function stopTimers(s: Store) {
  for (const timer of s.timers) clearTimeout(timer);
  s.timers.clear();
}

/** Kept in the Mock DB (db.ts); timers are live handles, so they are not written. */
export const store = mockTable("orders", seedStore, {
  transient: ["timers"],
  afterSeed: () => collectSeededBaskets(),
  afterLoad: (s) => {
    s.timers = new Set();
    resumeBackOffice(s);
  },
  beforeReset: stopTimers,
});

/**
 * Baskets the seed has already filled, with no order yet: the back office
 * collects them after the usual wait, and the bell says so meanwhile — what the
 * FE's own store does for the same seed when the app loads.
 */
function collectSeededBaskets() {
  for (const terms of basketsWithoutOrder()) watchBasket(terms);
}

/** Products with bookings and no order yet (only full BASKET ones are acted on). */
function basketsWithoutOrder(): ProductTerms[] {
  const s = store();
  return [...new Set(s.bookings.map((b) => b.productId))]
    .filter((productId) => !s.orders.some((o) => o.productId === productId))
    .map(productTerms)
    .filter((terms): terms is ProductTerms => terms !== undefined);
}

/**
 * After a restart (the Mock DB read back from its files): the work the back
 * office and clients had not finished starts again — full baskets, orders made
 * since the seed (`nextId`, so `-m`) still SENT or PROCESSING, and requests
 * still SENT. Seeded orders stay as the seed has them, as on a fresh start.
 */
function resumeBackOffice(s: Store) {
  // The "basket full" activity is already in the store: only the collection restarts.
  for (const terms of basketsWithoutOrder()) {
    if (terms.mode === "BASKET" && bookFigures(terms).all >= terms.target)
      scheduleCollection(terms);
  }
  for (const order of s.orders) {
    if (!order.orderId.startsWith("sub-m")) continue;
    if (order.status === "SENT") schedulePickup(order);
    else if (order.status === "PROCESSING") scheduleAnswer(order);
  }
  for (const request of s.requests) {
    if (request.requestId.startsWith("rq-m") && request.status === "SENT") {
      scheduleRequirementCompletion(request);
    }
  }
}

/** Tests only: back to the seed, with no timers pending. */
export function resetMockOrdersForTests() {
  resetMockTable("orders");
}

export function nextId(prefix: string): string {
  return `${prefix}-m${String(++store().seq).padStart(4, "0")}`;
}

export function later(fn: () => void, ms: number) {
  const s = store();
  const timer = setTimeout(() => {
    s.timers.delete(timer);
    fn();
    // Work done on a timer is a change too: write it like a request's.
    flushMockDb();
  }, ms);
  timer.unref?.();
  s.timers.add(timer);
}

// ── Derived reads ───────────────────────────────────────────────────────────

export function orderOf(booking: Booking): Order | undefined {
  return store().orders.find((o) => o.allBookingIds.includes(booking.bookingId));
}

/** A booking as the reader sees it: with the order that carries it. */
export function bookingOut(booking: Booking): Booking {
  const order = orderOf(booking);
  return {
    ...booking,
    order: order
      ? {
          orderId: order.orderId,
          status: order.status,
          backendRef: order.backendRef,
          amount: order.amount,
        }
      : null,
  };
}

/** An order as one IC sees it: only their own bookings listed. */
export function orderOut(order: Order, icId: string): Up<"Order"> {
  const { allBookingIds, ...rest } = order;
  const mine = new Set(
    store()
      .bookings.filter((b) => b.createdBy.icId === icId)
      .map((b) => b.bookingId),
  );
  return { ...rest, bookingIds: allBookingIds.filter((id) => mine.has(id)) };
}

/** Whether a booking counts toward the book now (see `OrderBook` in the contract). */
function countsNow(booking: Booking, mode: Up<"BookingMode">): boolean {
  if (booking.status !== "BOOKED") return false;
  const order = orderOf(booking);
  return mode === "BASKET" ? !order : order?.status !== "REJECTED";
}

export function bookFigures(terms: ProductTerms) {
  const s = store();
  const live = s.bookings.filter((b) => b.productId === terms.id);
  const counting = live.filter((b) => countsNow(b, terms.mode));
  const mine = sum(counting.filter((b) => b.createdBy.icId === ME.icId).map(amountOf));
  const all = sum(counting.map(amountOf));
  const quotaUsed = terms.mode === "QUOTA" ? all : null;
  const hasOrder = s.orders.some((o) => o.productId === terms.id);
  const open = terms.mode === "QUOTA" ? terms.target - all >= terms.minTicket : !hasOrder;
  const confirmed = sum(live.filter((b) => orderOf(b)?.status === "COMPLETED").map(amountOf));
  return { mine, others: all - mine, all, quotaUsed, open, confirmed };
}

export function bookVersion(productId: string): number {
  return store().bookVersions.get(productId) ?? 1;
}

/** Every other IC's bookings on a book, counted per booking × order status (Q-OR-12). */
export function otherIcsOut(terms: ProductTerms): Up<"OtherIcsGroup">[] {
  const groups = new Map<string, Up<"OtherIcsGroup">>();
  for (const b of store().bookings) {
    if (b.productId !== terms.id || b.createdBy.icId === ME.icId) continue;
    const orderStatus = orderOf(b)?.status ?? null;
    const key = `${b.status}:${orderStatus}`;
    const group = groups.get(key) ?? {
      bookingStatus: b.status,
      orderStatus,
      count: 0,
      amount: money(0, terms.currency),
    };
    group.count += 1;
    group.amount = money(Number(group.amount.amount) + amountOf(b), terms.currency);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** One book as the signed-in IC sees it (every mock token belongs to {@link ME}). */
export function orderBookOut(terms: ProductTerms): Up<"OrderBook"> {
  const f = bookFigures(terms);
  const latest = store()
    .orders.filter((o) => o.productId === terms.id)
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))[0];
  return {
    productId: terms.id,
    productName: terms.name,
    productType: terms.type,
    desk: terms.desk,
    mode: terms.mode,
    currency: terms.currency,
    logoUrls: terms.logos,
    target: money(terms.target, terms.currency),
    minTicket: money(terms.minTicket, terms.currency),
    myBooked: money(f.mine, terms.currency),
    otherIcsBooked: money(f.others, terms.currency),
    ...(f.quotaUsed !== null && { quotaUsed: money(f.quotaUsed, terms.currency) }),
    confirmed: money(f.confirmed, terms.currency),
    status: f.open ? "OPEN" : "CLOSED",
    closedReason: null,
    version: bookVersion(terms.id),
    asOf: new Date().toISOString(),
    couponPct: terms.couponPct,
    minTier: terms.minTier,
    latestOrder: latest
      ? {
          orderId: latest.orderId,
          status: latest.status,
          backendRef: latest.backendRef,
          amount: latest.amount,
        }
      : null,
  };
}

/** The FE-shaped requests `clientReadiness` reads (only this client and product). */
function appRequests(clientId: string, productId: string): AppRequirementRequest[] {
  return store()
    .requests.filter((r) => r.clientId === clientId && r.productId === productId)
    .map((r) => ({
      id: r.requestId,
      clientId: r.clientId,
      clientName: "",
      productId: r.productId,
      keys: r.keys.map((k) => APP_REQ_KEY[k]),
      sentAt: r.sentAt,
      sentBy: r.sentBy.name,
      status: r.status === "COMPLETED" ? "completed" : "sent",
      completedAt: r.completedAt,
    }));
}

export function readinessOf(client: Client, productId: string): Up<"ClientReadiness"> {
  const product = findBookableProduct(productId)!;
  const r = clientReadiness(client, product, appRequests(client.id, productId));
  return {
    clientId: client.id,
    productId,
    status: upper(r.status),
    checks: r.items.map(toCheck),
    asOf: new Date().toISOString(),
  };
}

// ── Changes, and how they are reported ──────────────────────────────────────

/**
 * Sends one webhook to the BFF, as the backend would. With `MOCK_BE_WEBHOOK_URL`
 * set it is a signed HTTP POST (the real path, `POST /api/v1/webhooks/backend`);
 * otherwise it goes straight into the BFF's inbox in this process.
 */
export function emit(
  type: string,
  icId: string | null,
  resource: Up<"EventResource">,
  data: Record<string, unknown>,
) {
  const envelope: WebhookEnvelope = {
    eventId: `evt_mock_${String(++store().eventSeq).padStart(6, "0")}`,
    type,
    occurredAt: new Date().toISOString(),
    icId,
    resource,
    data,
  };
  if (!postWebhook(envelope)) webhookInbox().receive(envelope);
}

/** Signed POST to `MOCK_BE_WEBHOOK_URL`; false when not configured (deliver in process instead). */
function postWebhook(envelope: WebhookEnvelope): boolean {
  const url = process.env.MOCK_BE_WEBHOOK_URL?.trim();
  if (!url) return false;
  const secret =
    process.env.MOCK_BE_WEBHOOK_SECRET?.trim() ||
    process.env.WEBHOOK_SECRETS?.split(",")[0]?.trim();
  if (!secret) {
    reportError("[mock-be] MOCK_BE_WEBHOOK_URL set without a secret", new Error("no secret"));
    return false;
  }
  const raw = JSON.stringify(envelope);
  const signature = signWebhook(secret, raw, Math.floor(Date.now() / 1000));
  void fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Webhook-Signature": signature },
    body: raw,
  })
    .then((response) => {
      if (!response.ok) throw new Error(`webhook answered ${response.status}`);
    })
    .catch((error: unknown) => reportError("[mock-be] webhook delivery failed", error));
  return true;
}

export function touchBook(terms: ProductTerms) {
  const s = store();
  const version = bookVersion(terms.id) + 1;
  s.bookVersions.set(terms.id, version);
  const f = bookFigures(terms);
  emit(
    "order_book.updated",
    null,
    { type: "ORDER_BOOK", id: terms.id, version },
    {
      productId: terms.id,
      status: f.open ? "OPEN" : "CLOSED",
      closedReason: null,
      target: money(terms.target, terms.currency),
      quotaUsed: f.quotaUsed === null ? null : money(f.quotaUsed, terms.currency),
      allIcsBooked: money(f.all, terms.currency),
    },
  );
}

function recordActivity(activity: Omit<OrderActivity, "id">) {
  store().activities.unshift({ ...activity, id: nextId("act") });
}

function setOrderStatus(order: Order, status: Up<"OrderStatus">) {
  order.status = status;
  order.version += 1;
  if (status === "COMPLETED" || status === "REJECTED") {
    order.settledAt = new Date().toISOString();
    recordActivity({
      icId: ME.icId,
      type: "ORDER_SETTLED",
      occurredAt: order.settledAt,
      productId: order.productId,
      clientId: null,
      requirementKeys: [],
      order: { orderId: order.orderId, status, backendRef: order.backendRef },
      amount: null,
    });
  }
  emit(
    "order.status_changed",
    ME.icId,
    { type: "ORDER", id: order.orderId, version: order.version },
    orderOut(order, ME.icId),
  );
  const terms = productTerms(order.productId);
  if (terms) touchBook(terms);
}

/** Whether any booking the order carries is still booked — a fully cancelled order stops. */
function stillLive(order: Order): boolean {
  return order.allBookingIds.some(
    (id) => store().bookings.find((b) => b.bookingId === id)?.status === "BOOKED",
  );
}

function backendRef(): string {
  return `ORD-${new Date().getFullYear()}-${String(900_000 + ++store().seq).padStart(6, "0")}`;
}

/** The back office answering an order it has taken up. */
function scheduleAnswer(order: Order) {
  later(() => {
    if (!stillLive(order)) return;
    setOrderStatus(order, "COMPLETED");
  }, MOCK_DELAYS.turnaroundMs);
}

/** QUOTA: the order goes out with the booking, SENT; the back office takes it up later. */
export function sendQuotaOrder(booking: Booking, terms: ProductTerms): Order {
  const order: Order = {
    orderId: nextId("sub"),
    productId: terms.id,
    bookingIds: [booking.bookingId],
    allBookingIds: [booking.bookingId],
    amount: booking.amount,
    status: "SENT",
    backendRef: backendRef(),
    submittedAt: new Date().toISOString(),
    submittedBy: booking.createdBy,
    settledAt: null,
    rejectReason: null,
    version: 1,
  };
  store().orders.push(order);
  schedulePickup(order);
  return order;
}

/** QUOTA: the back office taking a SENT order up, then answering it. */
function schedulePickup(order: Order) {
  later(() => {
    if (!stillLive(order)) return;
    setOrderStatus(order, "PROCESSING");
    scheduleAnswer(order);
  }, MOCK_DELAYS.pickupMs);
}

/** BASKET: once the open round reaches the target, the back office collects it. */
export function watchBasket(terms: ProductTerms) {
  if (terms.mode !== "BASKET") return;
  const figures = bookFigures(terms);
  if (figures.all < terms.target) return;
  recordActivity({
    icId: ME.icId,
    type: "BASKET_FULL",
    occurredAt: new Date().toISOString(),
    productId: terms.id,
    clientId: null,
    requirementKeys: [],
    order: null,
    amount: money(figures.all, terms.currency),
  });
  scheduleCollection(terms);
}

/** BASKET: the back office collecting a full basket after the usual wait. */
function scheduleCollection(terms: ProductTerms) {
  later(() => {
    const s = store();
    // Re-checked: a cancellation inside the wait can take the basket back under.
    const open = s.bookings.filter((b) => b.productId === terms.id && countsNow(b, "BASKET"));
    if (sum(open.map(amountOf)) < terms.target) return;
    if (s.orders.some((o) => o.productId === terms.id)) return;
    const order: Order = {
      orderId: nextId("sub"),
      productId: terms.id,
      bookingIds: open.map((b) => b.bookingId),
      allBookingIds: open.map((b) => b.bookingId),
      amount: money(sum(open.map(amountOf)), terms.currency),
      status: "PROCESSING",
      backendRef: backendRef(),
      submittedAt: new Date().toISOString(),
      submittedBy: BACK_OFFICE,
      settledAt: null,
      rejectReason: null,
      version: 1,
    };
    s.orders.push(order);
    emit(
      "order.status_changed",
      ME.icId,
      { type: "ORDER", id: order.orderId, version: order.version },
      orderOut(order, ME.icId),
    );
    touchBook(terms);
    scheduleAnswer(order);
  }, MOCK_DELAYS.pickupMs);
}

/** A client finishing what a request sent them to do. */
export function scheduleRequirementCompletion(request: RequirementRequest) {
  later(() => {
    request.status = "COMPLETED";
    request.completedAt = new Date().toISOString();
    const client = myClient(request.clientId);
    if (!client) return;
    const readiness = readinessOf(client, request.productId);
    recordActivity({
      icId: ME.icId,
      type: "REQUIREMENT_COMPLETED",
      occurredAt: request.completedAt,
      productId: request.productId,
      clientId: request.clientId,
      requirementKeys: request.keys,
      order: null,
      amount: null,
    });
    emit(
      "requirement.completed",
      ME.icId,
      { type: "REQUIREMENT_REQUEST", id: request.requestId, version: 2 },
      { request, readiness },
    );
  }, MOCK_DELAYS.requirementMs);
}
