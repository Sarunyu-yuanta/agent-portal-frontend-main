import "server-only";
import { randomUUID } from "node:crypto";
import type { Bff, Up } from "@/server/contract";
import { settle } from "./aggregate";
import { readAllPages } from "./clients";
import type { UpstreamCall } from "./handler";
import { toNumber } from "./money";
import { validationFailed } from "./problem";

/**
 * Orders — Upstream → BFF (docs/api/contracts/orders.md). The rules the
 * screens used to re-implement (a book's `phase`, a booking's `cancellable`
 * and `phase`, the status buckets) are derived here, once.
 */

type Desk = Up<"Desk">;
type Book = Up<"OrderBook">;
type Booking = Up<"Booking">;
type RecordAsset = Bff<"RecordAsset">;

export const DESKS: Desk[] = [
  "GLOBAL_STRUCTURED",
  "THAI_STRUCTURED",
  "FIXED_INCOME",
  "GLOBAL_BOND",
];
const TRADE_ASSETS = ["STOCK", "TFEX", "MUTUAL_FUND"] as const;
type TradeAsset = (typeof TRADE_ASSETS)[number];

/** Offered-but-never-booked products (funds) carry this prefix — see `offered-products.ts`. */
const FUND_PREFIX = "fund-";

// ── Shared lookups (one per request) ────────────────────────────────────────

export function lookups(upstream: UpstreamCall) {
  let names: Promise<Map<string, string>> | undefined;
  let books: Promise<Map<string, Book>> | undefined;
  return {
    /** Client id → display name, for the IC's whole book. */
    names: () =>
      (names ??= readAllPages<Up<"ClientSummary">>(upstream, "/clients").then(
        (rows) => new Map(rows.map((c) => [c.clientId, c.displayName])),
      )),
    /** Every book on every desk, by product id (4 calls instead of one per product). */
    books: () =>
      (books ??= Promise.all(
        DESKS.map((desk) =>
          upstream<Up<"OrderBookList">>({ method: "GET", path: "/order-books", query: { desk } }),
        ),
      ).then((lists) => new Map(lists.flatMap((l) => l.data).map((b) => [b.productId, b])))),
  };
}

/** The browser's `Idempotency-Key` if it sent a sane one, otherwise a fresh one. */
export function idempotencyKey(request: Request): string {
  const given = request.headers.get("idempotency-key");
  return given && /^[\w-]{8,128}$/.test(given) ? given : randomUUID();
}

// ── Derived rules ───────────────────────────────────────────────────────────

/** Basket rounds count what fills the book now; quota books are capped by `target`. */
export function bookPhase(book: Book): Bff<"OrderBookCard">["phase"] {
  const latest = book.latestOrder?.status;
  if (latest === "PROCESSING" || latest === "COMPLETED" || latest === "REJECTED") return latest;
  if (book.mode === "BASKET") {
    const filled = toNumber(book.myBooked) + toNumber(book.otherIcsBooked);
    return filled >= toNumber(book.target) ? "READY" : "COLLECTING";
  }
  return "COLLECTING";
}

/** BASKET — no order carries it yet; QUOTA — its order is still SENT. */
export function isCancellable(booking: Booking): boolean {
  if (booking.status !== "BOOKED") return false;
  return booking.order ? booking.order.status === "SENT" : true;
}

/**
 * Where a booking stands, in the chips' words. A SENT order is downstream
 * already — a quota order is sent the moment it is created — so it reads
 * PROCESSING; whether the IC may still pull it is `cancellable`.
 */
export function bookingPhase(booking: {
  status: Booking["status"];
  order?: { status: Up<"OrderStatus"> } | null;
}): Bff<"BookingPhase"> {
  if (booking.status === "CANCELLED") return "CANCELLED";
  switch (booking.order?.status) {
    case undefined:
      return "PENDING";
    case "SENT":
    case "PROCESSING":
      return "PROCESSING";
    case "COMPLETED":
      return "COMPLETED";
    case "REJECTED":
      return "CANCELLED";
  }
}

const BOOKING_BUCKET: Record<Bff<"BookingPhase">, Bff<"StatusBucket">> = {
  PENDING: "PROCESSING",
  PROCESSING: "PROCESSING",
  COMPLETED: "DONE",
  CANCELLED: "CANCELLED",
};
const TRADE_BUCKET: Record<Up<"TransactionStatus">, Bff<"StatusBucket">> = {
  PENDING: "PROCESSING",
  PARTIAL: "PROCESSING",
  MATCHED: "DONE",
  CANCELLED: "CANCELLED",
};

/** Whether an offer on this book is still open (not won, product not done). */
function bookStillOffers(book: Book): boolean {
  if (book.mode === "QUOTA") return book.status === "OPEN";
  const latest = book.latestOrder?.status;
  return latest !== "COMPLETED" && latest !== "REJECTED";
}

// ── Mapping ─────────────────────────────────────────────────────────────────

export function toCard(book: Book): Bff<"OrderBookCard"> {
  const my = toNumber(book.myBooked);
  const others = toNumber(book.otherIcsBooked);
  const target = toNumber(book.target);
  const quotaUsed = book.mode === "QUOTA" && book.quotaUsed ? toNumber(book.quotaUsed) : null;
  return {
    productId: book.productId,
    productName: book.productName,
    productType: book.productType,
    desk: book.desk,
    mode: book.mode,
    currency: book.currency,
    logos: book.logoUrls ?? [],
    targetAmount: target,
    minTicket: toNumber(book.minTicket),
    bookedAmount: my + others,
    myBookedAmount: my,
    otherIcsAmount: others,
    confirmedAmount: book.confirmed ? toNumber(book.confirmed) : 0,
    quotaUsed,
    quotaRemaining: quotaUsed === null ? null : Math.max(0, target - quotaUsed),
    phase: bookPhase(book),
    isOpen: book.status === "OPEN",
    closedReason: book.closedReason ?? null,
    couponPct: book.couponPct ?? null,
    minTier: book.minTier ?? null,
  };
}

function toEvidence(e: Up<"Evidence">): Bff<"Evidence"> {
  const { evidenceId, ...rest } = e;
  return { id: evidenceId, ...rest };
}

export function toBookingView(
  b: Booking,
  names: ReadonlyMap<string, string>,
  product?: Book,
): Bff<"BookingView"> {
  return {
    id: b.bookingId,
    productId: b.productId,
    ...(product && { productName: product.productName, currency: product.currency }),
    clientId: b.clientId,
    clientName: names.get(b.clientId) ?? b.clientId,
    amount: toNumber(b.amount),
    status: b.status,
    placedVia: b.placedVia,
    createdAt: b.createdAt,
    createdBy: b.createdBy.name,
    cancelledAt: b.cancelledAt ?? null,
    cancellable: isCancellable(b),
    evidence: b.evidence ? toEvidence(b.evidence) : null,
    checks: b.checks.map((c) => ({ ...c, value: c.value ?? null, detail: c.detail ?? null })),
    accountNo: b.accountNo,
  };
}

export function toOrderView(o: Up<"Order">): Bff<"OrderView"> {
  return {
    id: o.orderId,
    bookingIds: o.bookingIds,
    amount: toNumber(o.amount),
    status: o.status,
    backendRef: o.backendRef,
    submittedAt: o.submittedAt,
    submittedBy: o.submittedBy.name,
    settledAt: o.settledAt,
    rejectReason: o.rejectReason?.message ?? null,
  };
}

function toProposalView(
  p: Up<"Proposal">,
  names: ReadonlyMap<string, string>,
): Bff<"ProposalView"> {
  return {
    id: p.proposalId,
    productId: p.productId,
    clientId: p.clientId,
    clientName: names.get(p.clientId) ?? p.clientId,
    channels: p.channels,
    sentAt: p.sentAt,
    sentBy: p.sentBy.name,
  };
}

function toRequestView(
  r: Up<"RequirementRequest">,
  names: ReadonlyMap<string, string>,
): Bff<"RequirementRequestView"> {
  return {
    id: r.requestId,
    clientId: r.clientId,
    clientName: names.get(r.clientId) ?? r.clientId,
    productId: r.productId,
    keys: r.keys,
    status: r.status,
    sentAt: r.sentAt,
    sentBy: r.sentBy.name,
    completedAt: r.completedAt,
  };
}

function toTransactionView(
  t: Up<"Transaction">,
  names: ReadonlyMap<string, string>,
): Bff<"TransactionView"> {
  return {
    id: t.transactionId,
    at: t.executedAt,
    clientId: t.clientId,
    clientName: names.get(t.clientId) ?? t.clientId,
    accountNo: t.accountNo,
    asset: t.asset,
    symbol: t.symbol,
    name: t.name,
    side: t.side,
    quantity: Number(t.quantity),
    price: Number(t.price),
    amount: toNumber(t.amount),
    currency: t.amount.currency,
    channel: t.channel,
    status: t.status,
  };
}

/**
 * An offer as a row. Fund names come from Catalog (`/v1/funds`), which is not
 * wired yet — until then the symbol stands in for the name.
 */
/** The line under a product's name — see `BookFill` in the BFF contract. */
export function bookFill(book: Book): Bff<"BookFill"> {
  const target = toNumber(book.target);
  if (book.mode === "QUOTA")
    return { amount: book.quotaUsed ? toNumber(book.quotaUsed) : 0, target };
  const open = toNumber(book.myBooked) + toNumber(book.otherIcsBooked);
  // Nothing open and a round already sent: the figure is that round's.
  const sent = book.latestOrder?.amount;
  return { amount: open > 0 || !sent ? open : toNumber(sent), target };
}

/** Other ICs' bookings, counted per phase (Q-OR-12). */
export function toOtherIcs(groups: Up<"OtherIcsGroup">[]): Bff<"OtherIcsGroup">[] {
  const out = new Map<string, Bff<"OtherIcsGroup">>();
  for (const g of groups) {
    const phase = bookingPhase({
      status: g.bookingStatus,
      order: g.orderStatus ? { status: g.orderStatus } : null,
    });
    const cancelled = g.bookingStatus === "CANCELLED";
    const key = `${phase}:${cancelled}`;
    const row = out.get(key) ?? { phase, cancelled, count: 0, amount: 0 };
    row.count += g.count;
    row.amount += toNumber(g.amount);
    out.set(key, row);
  }
  return [...out.values()];
}

function toProposalRow(
  p: Up<"Proposal">,
  names: ReadonlyMap<string, string>,
  book: Book | undefined,
  fundNames: ReadonlyMap<string, string> = new Map(),
): Bff<"TransactionProposalRow"> {
  const fund = p.productId.startsWith(FUND_PREFIX);
  const symbol = fund ? p.productId.slice(FUND_PREFIX.length) : (book?.productName ?? p.productId);
  return {
    kind: "PROPOSAL",
    id: p.proposalId,
    at: p.sentAt,
    clientId: p.clientId,
    clientName: names.get(p.clientId) ?? p.clientId,
    asset: fund ? "MUTUAL_FUND" : (book?.desk ?? "GLOBAL_STRUCTURED"),
    productId: p.productId,
    symbol,
    // A fund's name comes off a trade in it until `/v1/funds` is wired (Catalog);
    // the symbol stands in for one nobody has traded.
    name: fund ? (fundNames.get(symbol) ?? symbol) : (book?.productName ?? p.productId),
    channels: p.channels,
    productType: book ? book.productType : null,
    fill: book ? bookFill(book) : null,
  };
}

// ── Reads ───────────────────────────────────────────────────────────────────

export async function listOrderBooks(upstream: UpstreamCall, desk: string | null) {
  if (!desk || !DESKS.includes(desk as Desk)) {
    throw validationFailed("desk", "INVALID", `desk must be one of ${DESKS.join(", ")}`);
  }
  const list = await upstream<Up<"OrderBookList">>({
    method: "GET",
    path: "/order-books",
    query: { desk },
  });
  return { data: list.data.map(toCard) } satisfies Bff<"OrderBookCardList">;
}

export async function getOrderBookView(
  upstream: UpstreamCall,
  productId: string,
): Promise<Bff<"OrderBookView">> {
  const look = lookups(upstream);
  // The page cannot exist without the book itself; the rest may fail alone.
  const [detail, side] = await Promise.all([
    upstream<Up<"OrderBookDetail">>({
      method: "GET",
      path: `/order-books/${encodeURIComponent(productId)}`,
    }),
    settle({
      names: look.names(),
      proposals: upstream<Up<"ProposalList">>({
        method: "GET",
        path: "/proposals",
        query: { productId },
      }),
      requirementRequests: upstream<Up<"RequirementRequestList">>({
        method: "GET",
        path: "/requirement-requests",
        query: { productId },
      }),
      fx: upstream<Up<"FxRate">>({ method: "GET", path: "/fx-rates", query: { pair: "USDTHB" } }),
    }),
  ]);
  const names = side.values.names ?? new Map<string, string>();
  const fx = side.values.fx;
  return {
    book: toCard(detail.book),
    bookings: detail.bookings.map((b) => toBookingView(b, names)),
    orders: detail.orders.map(toOrderView),
    otherIcs: toOtherIcs(detail.otherIcs ?? []),
    proposals: (side.values.proposals?.data ?? []).map((p) => toProposalView(p, names)),
    requirementRequests: (side.values.requirementRequests?.data ?? []).map((r) =>
      toRequestView(r, names),
    ),
    fx: detail.book.currency === "USD" && fx ? { usdThb: Number(fx.rate), asOf: fx.asOf } : null,
    // FX only matters on a USD book; a THB book never lists it.
    unavailable: side.unavailable.filter((u) => u !== "fx" || detail.book.currency === "USD"),
  };
}

export async function listOrderReadiness(upstream: UpstreamCall, productId: string | null) {
  if (!productId) throw validationFailed("productId", "REQUIRED", "productId is required");
  const look = lookups(upstream);
  const [list, names] = await Promise.all([
    upstream<Up<"ReadinessList">>({
      method: "GET",
      path: "/order-readiness",
      query: { productId },
    }),
    look.names(),
  ]);
  return {
    data: list.data.map((r) => ({
      clientId: r.clientId,
      clientName: names.get(r.clientId) ?? r.clientId,
      status: r.status,
      checks: r.checks.map((c) => ({ ...c, value: c.value ?? null, detail: c.detail ?? null })),
    })),
  } satisfies Bff<"ReadinessViewList">;
}

export async function listClientBookings(upstream: UpstreamCall, clientId: string) {
  const look = lookups(upstream);
  const [rows, names, books] = await Promise.all([
    readAllPages<Booking>(upstream, "/bookings", { clientId }),
    look.names(),
    look.books(),
  ]);
  return {
    data: rows.map((b) => toBookingView(b, names, books.get(b.productId))),
  } satisfies Bff<"BookingViewList">;
}

export async function listProposalViews(upstream: UpstreamCall, query: URLSearchParams) {
  const productId = query.get("productId");
  const clientId = query.get("clientId");
  const desk = query.get("desk");
  if (!productId && !clientId && !desk) {
    throw validationFailed("productId", "REQUIRED", "give productId, clientId or desk");
  }
  const [list, names] = await Promise.all([
    upstream<Up<"ProposalList">>({
      method: "GET",
      path: "/proposals",
      query: {
        ...(productId && { productId }),
        ...(clientId && { clientId }),
        ...(desk && { desk }),
      },
    }),
    lookups(upstream).names(),
  ]);
  return { data: list.data.map((p) => toProposalView(p, names)) } satisfies Bff<"ProposalViewList">;
}

export async function listOrderActivityViews(upstream: UpstreamCall) {
  const look = lookups(upstream);
  const since = new Date(Date.now() - 30 * 24 * 3_600_000).toISOString();
  const [list, names, books] = await Promise.all([
    upstream<Up<"OrderActivityList">>({
      method: "GET",
      path: "/order-activities",
      query: { since },
    }),
    look.names(),
    look.books(),
  ]);
  return {
    data: list.data.map((a) => ({
      id: a.id,
      type: a.type,
      occurredAt: a.occurredAt,
      productId: a.productId,
      productName: books.get(a.productId)?.productName ?? a.productId,
      clientId: a.clientId,
      clientName: a.clientId ? (names.get(a.clientId) ?? a.clientId) : null,
      requirementKeys: a.requirementKeys,
      order: a.order,
      amount: a.amount ? toNumber(a.amount) : null,
      currency: a.amount?.currency ?? null,
    })),
  } satisfies Bff<"OrderActivityViewList">;
}

// ── Paged lists (transactions, records) ─────────────────────────────────────

/** Every trade of one asset (filters the backend can apply are passed down). */
/** Fund names by symbol, read off every fund trade (see `toProposalRow`). */
async function fundNamesOf(upstream: UpstreamCall): Promise<Map<string, string>> {
  const trades = await allTrades(upstream, "MUTUAL_FUND", {});
  return new Map(trades.map((t) => [t.symbol, t.name]));
}

async function allTrades(
  upstream: UpstreamCall,
  asset: TradeAsset,
  filters: Record<string, string>,
): Promise<Up<"Transaction">[]> {
  const rows: Up<"Transaction">[] = [];
  for (let offset = 0; ; offset += 200) {
    const page = await upstream<Up<"TransactionPage">>({
      method: "GET",
      path: "/transactions",
      query: { asset, limit: 200, offset, ...filters },
    });
    rows.push(...page.data);
    if (page.data.length < 200 || rows.length >= (page.page.total ?? 0)) return rows;
  }
}

function pageParams(query: URLSearchParams, allowed: number[]) {
  const limit = Number(query.get("limit") ?? 10);
  const offset = Number(query.get("offset") ?? 0);
  if (!allowed.includes(limit)) {
    throw validationFailed("limit", "INVALID", `limit must be one of ${allowed.join(", ")}`);
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw validationFailed("offset", "OUT_OF_RANGE", "offset must be ≥ 0");
  }
  return { limit, offset };
}

const contains = (needle: string | undefined, ...hay: (string | undefined)[]) =>
  !needle || hay.some((h) => h?.toLowerCase().includes(needle));

export async function listTransactions(
  upstream: UpstreamCall,
  query: URLSearchParams,
): Promise<Bff<"TransactionViewPage">> {
  const asset = query.get("asset");
  if (!asset || !TRADE_ASSETS.includes(asset as TradeAsset)) {
    throw validationFailed("asset", "INVALID", "asset must be STOCK, TFEX or MUTUAL_FUND");
  }
  const { limit, offset } = pageParams(query, [10, 25, 50, 100]);
  const status = query.get("status");
  const side = query.get("side");
  const channel = query.get("channel");
  const clientId = query.get("clientId");
  const q = query.get("q")?.toLowerCase() || undefined;

  const look = lookups(upstream);
  // Offers are rows only on the fund tab, and only when no trade-only filter is set.
  const withOffers =
    asset === "MUTUAL_FUND" && !side && !channel && (!status || status === "PROPOSED");
  const tradesWanted = status !== "PROPOSED";
  const filters = {
    ...(clientId && { clientId }),
    ...(status && status !== "PROPOSED" && { status }),
    ...(side && { side }),
    ...(channel && { channel }),
  };
  const [trades, proposals, names, fundNames] = await Promise.all([
    tradesWanted ? allTrades(upstream, asset as TradeAsset, filters) : Promise.resolve([]),
    withOffers
      ? upstream<Up<"ProposalList">>({
          method: "GET",
          path: "/proposals",
          query: { asset: "MUTUAL_FUND", ...(clientId && { clientId }) },
        }).then((l) => l.data)
      : Promise.resolve([]),
    look.names(),
    withOffers ? fundNamesOf(upstream) : Promise.resolve(new Map<string, string>()),
  ]);

  const rows: Bff<"TransactionRow">[] = [
    ...trades.map((t) => ({ kind: "TRADE" as const, ...toTransactionView(t, names) })),
    ...proposals.map((p) => toProposalRow(p, names, undefined, fundNames)),
  ]
    .filter((r) =>
      contains(q, r.clientName, r.clientId, "accountNo" in r ? r.accountNo : "", r.symbol, r.name),
    )
    .sort((a, b) => b.at.localeCompare(a.at));

  return {
    data: rows.slice(offset, offset + limit),
    page: { nextCursor: null, total: rows.length },
  };
}

const RECORD_ASSETS: RecordAsset[] = ["STOCK", "TFEX", "MUTUAL_FUND", ...DESKS];
const BUCKETS: Bff<"StatusBucket">[] = ["PROPOSED", "PROCESSING", "DONE", "CANCELLED"];
const SORTS = ["-at", "at", "client", "-client", "product", "-product", "amount", "-amount"];

type RecordRow = Bff<"OrderRecordRow">;

const sortsByAmount = (sort: string) => sort.replace(/^-/, "") === "amount";

function rowStatus(row: RecordRow): string {
  if (row.kind === "TRADE") return row.status;
  if (row.kind === "BOOKING") return row.phase;
  return "PROPOSED";
}
function rowBucket(row: RecordRow): Bff<"StatusBucket"> {
  if (row.kind === "TRADE") return TRADE_BUCKET[row.status];
  if (row.kind === "BOOKING") return row.bucket;
  return "PROPOSED";
}
const rowProduct = (row: RecordRow) => (row.kind === "BOOKING" ? row.productName : row.symbol);

function compare(sort: string, usdThb: number) {
  // In THB, so a USD row and a THB row compare as money. An offer has
  // committed nothing and sorts as zero.
  const rowAmount = (row: RecordRow) =>
    row.kind === "PROPOSAL" ? 0 : row.amount * (row.currency === "USD" ? usdThb : 1);
  const desc = sort.startsWith("-");
  const key = sort.replace(/^-/, "");
  const value = (r: RecordRow): string | number =>
    key === "at"
      ? r.at
      : key === "client"
        ? r.clientName
        : key === "product"
          ? rowProduct(r)
          : rowAmount(r);
  return (a: RecordRow, b: RecordRow) => {
    const x = value(a);
    const y = value(b);
    const order =
      typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    // Ties fall back to newest first, so pages are stable.
    return (desc ? -order : order) || b.at.localeCompare(a.at);
  };
}

/**
 * Every record in one table. Reads each source whole, then filters, sorts and
 * slices here: `q` matches client names, which only the BFF has joined in, and
 * the sorts span sources. Fine at one IC's volume; a combined upstream query is
 * the way out if it is not (decision log, orders.md).
 */
export async function listOrderRecords(
  upstream: UpstreamCall,
  query: URLSearchParams,
): Promise<Bff<"OrderRecordPage">> {
  const asset = query.get("asset") as RecordAsset | null;
  if (asset && !RECORD_ASSETS.includes(asset)) {
    throw validationFailed("asset", "INVALID", `asset must be one of ${RECORD_ASSETS.join(", ")}`);
  }
  const status = query.get("status");
  if (status && !asset) throw validationFailed("status", "REQUIRES_ASSET", "status needs asset");
  const buckets = (query.get("bucket") ?? "").split(",").filter(Boolean);
  for (const b of buckets) {
    if (!BUCKETS.includes(b as Bff<"StatusBucket">))
      throw validationFailed("bucket", "INVALID", `unknown bucket ${b}`);
  }
  const sort = query.get("sort") ?? "-at";
  if (!SORTS.includes(sort))
    throw validationFailed("sort", "INVALID", `sort must be one of ${SORTS.join(", ")}`);
  const { limit, offset } = pageParams(query, [10, 12, 25, 50, 100]);
  const side = query.get("side");
  const clientId = query.get("clientId");
  const productIds = (query.get("productId") ?? "").split(",").filter(Boolean);
  const q = query.get("q")?.toLowerCase() || undefined;

  const tradeAssets = TRADE_ASSETS.filter((a) => !asset || a === asset);
  const deskAsset = asset && DESKS.includes(asset as Desk) ? (asset as Desk) : null;
  const wantBookings = !side && (!asset || deskAsset !== null);
  const wantProposals = !side && (!asset || deskAsset !== null || asset === "MUTUAL_FUND");

  const look = lookups(upstream);
  const clientFilter: Record<string, string> = clientId ? { clientId } : {};
  const [tradeLists, bookings, proposals, names, books, fx, fundNames] = await Promise.all([
    Promise.all(
      (deskAsset ? [] : tradeAssets).map((a) =>
        allTrades(upstream, a, { ...clientFilter, ...(side && { side }) }),
      ),
    ),
    wantBookings
      ? readAllPages<Booking>(upstream, "/bookings", {
          ...clientFilter,
          ...(deskAsset && { desk: deskAsset }),
        })
      : Promise.resolve([]),
    wantProposals
      ? upstream<Up<"ProposalList">>({
          method: "GET",
          path: "/proposals",
          query: {
            ...clientFilter,
            ...(deskAsset && { desk: deskAsset }),
            ...(asset === "MUTUAL_FUND" && { asset: "MUTUAL_FUND" }),
          },
        }).then((l) => l.data)
      : Promise.resolve([]),
    look.names(),
    look.books(),
    sortsByAmount(sort)
      ? upstream<Up<"FxRate">>({ method: "GET", path: "/fx-rates", query: { pair: "USDTHB" } })
      : Promise.resolve(null),
    wantProposals && (!asset || asset === "MUTUAL_FUND")
      ? fundNamesOf(upstream)
      : Promise.resolve(new Map<string, string>()),
  ]);

  const rows: RecordRow[] = [];
  for (const t of tradeLists.flat()) rows.push({ kind: "TRADE", ...toTransactionView(t, names) });

  const bookedPairs = new Set<string>();
  for (const b of bookings) {
    const book = books.get(b.productId);
    if (!book) continue;
    bookedPairs.add(`${b.productId}:${b.clientId}`);
    const phase = bookingPhase(b);
    rows.push({
      kind: "BOOKING",
      id: b.bookingId,
      at: b.createdAt,
      clientId: b.clientId,
      clientName: names.get(b.clientId) ?? b.clientId,
      accountNo: b.accountNo,
      asset: book.desk,
      productId: b.productId,
      productName: book.productName,
      productType: book.productType,
      fill: bookFill(book),
      couponPct: book.couponPct ?? null,
      mode: book.mode,
      amount: toNumber(b.amount),
      currency: book.currency,
      status: b.status,
      phase,
      bucket: BOOKING_BUCKET[phase],
      orderId: b.order?.orderId ?? null,
      orderStatus: b.order?.status ?? null,
      backendRef: b.order?.backendRef ?? null,
      placedVia: b.placedVia,
      cancellable: isCancellable(b),
    });
  }

  // Open offers: newest per client and product, not booked since, product still offering.
  const seenOffer = new Set<string>();
  for (const p of [...proposals].sort((a, b) => b.sentAt.localeCompare(a.sentAt))) {
    const pair = `${p.productId}:${p.clientId}`;
    if (seenOffer.has(pair)) continue;
    const fund = p.productId.startsWith(FUND_PREFIX);
    const book = books.get(p.productId);
    if (!fund) {
      if (!book || bookedPairs.has(pair) || !bookStillOffers(book)) continue;
    } else {
      // Fund offers are rows on the fund tab and in "ทั้งหมด" only.
      if (asset && asset !== "MUTUAL_FUND") continue;
    }
    if (!fund && asset === "MUTUAL_FUND") continue;
    seenOffer.add(pair);
    rows.push(toProposalRow(p, names, book, fundNames));
  }

  const filtered = rows.filter(
    (r) =>
      (!status || rowStatus(r) === status) &&
      (buckets.length === 0 || buckets.includes(rowBucket(r))) &&
      (productIds.length === 0 || (r.kind !== "TRADE" && productIds.includes(r.productId))) &&
      contains(
        q,
        r.clientName,
        r.clientId,
        r.kind === "PROPOSAL" ? undefined : r.accountNo,
        r.kind === "BOOKING" ? r.productName : r.symbol,
        r.kind === "BOOKING" ? undefined : r.name,
        r.kind === "TRADE" ? undefined : (r.productType ?? undefined),
        r.kind === "BOOKING" ? (r.backendRef ?? undefined) : undefined,
      ),
  );
  filtered.sort(compare(sort, fx ? Number(fx.rate) : 1));
  return {
    data: filtered.slice(offset, offset + limit),
    page: { nextCursor: null, total: filtered.length },
  };
}

// ── Writes ──────────────────────────────────────────────────────────────────

const decimal = (amount: number) => amount.toFixed(2);

export async function createBooking(
  upstream: UpstreamCall,
  body: Partial<Bff<"CreateBooking">>,
  key: string,
): Promise<Bff<"CreateBookingResult">> {
  for (const field of ["productId", "clientId", "evidenceId"] as const) {
    if (typeof body[field] !== "string" || !body[field]) {
      throw validationFailed(field, "REQUIRED", `${field} is required`);
    }
  }
  if (typeof body.amount !== "number" || !(body.amount > 0)) {
    throw validationFailed("amount", "INVALID", "amount must be a number above 0");
  }
  // The amount is in the book's currency; the backend wants it as Money.
  const detail = await upstream<Up<"OrderBookDetail">>({
    method: "GET",
    path: `/order-books/${encodeURIComponent(body.productId!)}`,
  });
  const look = lookups(upstream);
  const [created, names] = await Promise.all([
    upstream<Up<"CreateBookingResponse">>({
      method: "POST",
      path: "/bookings",
      idempotencyKey: key,
      body: {
        productId: body.productId,
        clientId: body.clientId,
        amount: { amount: decimal(body.amount), currency: detail.book.currency },
        evidenceId: body.evidenceId,
      },
    }),
    look.names(),
  ]);
  return {
    booking: toBookingView(created.booking, names),
    order: created.order ? toOrderView(created.order) : null,
  };
}

export async function cancelBooking(upstream: UpstreamCall, bookingId: string, key: string) {
  const [booking, names] = await Promise.all([
    upstream<Booking>({
      method: "POST",
      path: `/bookings/${encodeURIComponent(bookingId)}/cancellation`,
      idempotencyKey: key,
    }),
    lookups(upstream).names(),
  ]);
  return toBookingView(booking, names);
}

/** Multipart in, multipart out: the file is streamed through, never kept. */
export async function uploadOrderEvidence(
  upstream: UpstreamCall,
  request: Request,
  key: string,
): Promise<Bff<"Evidence">> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch (_error) {
    throw validationFailed("body", "INVALID", "multipart/form-data expected");
  }
  const evidence = await upstream<Up<"Evidence">>({
    method: "POST",
    path: "/order-evidence",
    idempotencyKey: key,
    body: form,
  });
  return toEvidence(evidence);
}

export async function createRequirementRequest(
  upstream: UpstreamCall,
  body: Partial<Bff<"CreateRequirementRequest">>,
  key: string,
) {
  if (!body.clientId) throw validationFailed("clientId", "REQUIRED", "clientId is required");
  if (!body.productId) throw validationFailed("productId", "REQUIRED", "productId is required");
  if (!Array.isArray(body.keys) || body.keys.length === 0) {
    throw validationFailed("keys", "REQUIRED", "keys is required");
  }
  const [request, names] = await Promise.all([
    upstream<Up<"RequirementRequest">>({
      method: "POST",
      path: "/requirement-requests",
      idempotencyKey: key,
      body: { clientId: body.clientId, productId: body.productId, keys: body.keys },
    }),
    lookups(upstream).names(),
  ]);
  return toRequestView(request, names);
}

export async function createProposals(
  upstream: UpstreamCall,
  body: Partial<Bff<"CreateProposals">>,
  key: string,
): Promise<Bff<"ProposalViewList">> {
  if (!body.productId) throw validationFailed("productId", "REQUIRED", "productId is required");
  if (!Array.isArray(body.clientIds) || body.clientIds.length === 0) {
    throw validationFailed("clientIds", "REQUIRED", "clientIds is required");
  }
  if (!Array.isArray(body.channels) || body.channels.length === 0) {
    throw validationFailed("channels", "REQUIRED", "channels is required");
  }
  const [list, names] = await Promise.all([
    upstream<Up<"ProposalList">>({
      method: "POST",
      path: "/proposals",
      idempotencyKey: key,
      body: { productId: body.productId, clientIds: body.clientIds, channels: body.channels },
    }),
    lookups(upstream).names(),
  ]);
  return { data: list.data.map((p) => toProposalView(p, names)) };
}
