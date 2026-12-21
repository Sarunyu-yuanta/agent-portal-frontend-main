/**
 * The rows Order Management's tables render, and how mock mode builds them.
 *
 * Each table has one row type here, built two ways: from the order store in mock
 * mode (the functions below — moved out of the components unchanged), or from a
 * page of `/orders/records` / `/transactions` in http mode (`api/records.api`).
 * `hooks/use-records` picks one. The tables render the row and never the book
 * behind it, which a server page does not have.
 */

import type { Dictionary } from "@/i18n/dictionaries/th";
import type { SortDir } from "@/types/table";
import type { Booking, OrderBook, ProposalLog } from "@/types/order";
import type {
  ClientTransaction,
  TransactionAsset,
  TransactionSide,
  TransactionStatus,
} from "@/types/transaction";
import type { BookingMode, Desk } from "./bookable-products";
import { dealStatus, type BookingStatusTag } from "./booking-status";
import {
  USD_THB,
  formatOrderAmount,
  headlineRound,
  ownBookings,
  submissionFor,
  type OrderStepFilter,
} from "./order-book";
import { hasOwnWorkAt, openOffersFor } from "./order-proposals";
import { offeredSymbol } from "./offered-products";
import { PROPOSAL_CHANNEL_META } from "@/features/orders/components/proposal-channels";

type MaskName = (name: string, isPrivate: boolean) => string;

// ── A booked desk's table (`OrderRecordsTable`) ──────────────────────────────

/** One line: a booking, or an offer nothing has been booked against yet. */
export type DeskRow = {
  id: string;
  at: string;
  productId: string;
  clientId: string;
  /** As shown — masked in privacy mode. */
  clientName: string;
  productName: string;
  /** `productType · fill`, the line under the product. */
  productLine: string;
  /** Formatted with its currency; `null` for an offer, which has committed nothing. */
  amount: string | null;
  /** A cancelled booking's amount is struck through. */
  struck: boolean;
  /** The Deal Status tag; `null` for an offer (`ProposalChip`). */
  deal: BookingStatusTag | null;
  bookingId?: string;
  offer?: ProposalLog;
  /** The order carrying the booking — what `?flash=` points at. */
  orderId: string | null;
  /** For sorting by amount across currencies (mock only; the server sorts its own). */
  amountThb?: number;
};

export type DeskQuery = {
  desk: Desk;
  mode: BookingMode;
  step: OrderStepFilter;
  /** Lower-cased and trimmed. */
  query: string;
  clientId?: string;
  productIds?: string[];
};

export type DeskSortKey = "at" | "client" | "product" | "amount";
export type DeskSort = { key: DeskSortKey; dir: SortDir };

/** `"75,000 / 100,000 (75%)"` in the desk's own words — a basket's round or a quota's use. */
export function fillText(
  mode: BookingMode,
  fill: { amount: number; target: number },
  t: Dictionary,
): string {
  const target = fill.target.toLocaleString("en-US");
  const pct = fill.target <= 0 ? 0 : Math.min(100, (fill.amount / fill.target) * 100);
  return mode === "quota"
    ? t.orders.records.quotaFill(fill.amount.toLocaleString("en-US"), target, Math.round(pct))
    : t.orders.records.basketFill(fill.amount.toLocaleString("en-US"), target, Math.round(pct));
}

/** The fill a book's line shows — see `headlineRound` for why a basket reads its round. */
function bookFill(book: OrderBook, mode: BookingMode) {
  if (mode === "quota") return { amount: book.quotaUsed, target: book.targetAmount };
  return { amount: headlineRound(book).amount, target: book.targetAmount };
}

/**
 * Mock mode: the desk's rows from the store's books — the panel's book filter
 * (desk, scope, step, search) and the table's rows, in one place.
 *
 * Search matches **a book**, then lists the IC's rows on it: a client's name
 * brings the other rows of the same book along. That is how this list has
 * always searched; the BFF matches row by row (decision log, orders.md).
 */
export function deskRowsFromBooks(
  input: {
    books: OrderBook[];
    proposals: ProposalLog[];
    icName: string;
    isPrivate: boolean;
    maskName: MaskName;
    accountNo: (clientId: string) => string;
    t: Dictionary;
  },
  q: DeskQuery,
  sort: DeskSort,
): { rows: DeskRow[]; empty: boolean; submissionIds: Set<string> } {
  const { books, proposals, icName, isPrivate, maskName, accountNo, t } = input;
  const ofDesk = books.filter(
    (book) =>
      book.desk === q.desk &&
      (!q.productIds || q.productIds.includes(book.productId)) &&
      hasOwnWorkAt(book, icName, q.step, proposals, q.clientId),
  );
  const matching = !q.query
    ? ofDesk
    : ofDesk.filter((book) =>
        [
          ...ownBookings(book, icName).flatMap((b) => [
            b.clientId,
            maskName(b.clientName, isPrivate),
            accountNo(b.clientId),
          ]),
          book.productName,
          book.productType,
          // The basket desks' search has always taken the desk's own name too.
          ...(q.mode === "basket" ? [book.desk] : []),
          ...book.submissions.map((s) => s.backendRef),
        ].some((text) => text.toLowerCase().includes(q.query)),
      );

  const rows: DeskRow[] = [];
  for (const book of matching) {
    const productLine = `${book.productType} · ${fillText(q.mode, bookFill(book, q.mode), t)}`;
    const common = {
      productId: book.productId,
      productName: book.productName,
      productLine,
    };
    // `offered` is not a booking phase and `ownBookings` cannot filter by it —
    // at that step no booking qualifies, and only the offers below do.
    if (q.step !== "offered") {
      for (const booking of ownBookings(book, icName, q.step)) {
        rows.push(bookingRow(booking, book, common, isPrivate, maskName, t));
      }
    }
    // Offers with nothing behind them yet — only under "ทั้งหมด" and "ส่ง
    // Proposal แล้ว": every other chip names a phase a booking is at.
    if (q.step === null || q.step === "offered") {
      for (const offer of openOffersFor(proposals, book, icName)) {
        rows.push({
          ...common,
          id: offer.id,
          at: offer.sentAt,
          clientId: offer.clientId,
          clientName: maskName(offer.clientName, isPrivate),
          amount: null,
          struck: false,
          deal: null,
          offer,
          orderId: null,
          amountThb: 0,
        });
      }
    }
  }
  rows.sort((a, b) => b.at.localeCompare(a.at));

  const scoped = q.clientId ? rows.filter((r) => r.clientId === q.clientId) : rows;
  return {
    rows: sortDeskRows(scoped, sort),
    empty: matching.length === 0,
    submissionIds: new Set(matching.flatMap((b) => b.submissions.map((s) => s.id))),
  };
}

function bookingRow(
  booking: Booking,
  book: OrderBook,
  common: Pick<DeskRow, "productId" | "productName" | "productLine">,
  isPrivate: boolean,
  maskName: MaskName,
  t: Dictionary,
): DeskRow {
  return {
    ...common,
    id: booking.id,
    at: booking.createdAt,
    clientId: booking.clientId,
    clientName: maskName(booking.clientName, isPrivate),
    amount: formatOrderAmount(booking.amount, book.currency),
    struck: booking.status === "cancelled",
    deal: dealStatus(booking, book, t),
    bookingId: booking.id,
    orderId: submissionFor(booking, book)?.id ?? null,
    amountThb: booking.amount * (book.currency === "USD" ? USD_THB : 1),
  };
}

/**
 * Amounts compare as money, not as digits: a row in USD beside one in THB
 * would otherwise sort by the numeral. An offer has no amount and sorts as zero.
 */
function sortDeskRows(rows: DeskRow[], sort: DeskSort): DeskRow[] {
  if (sort.dir === "none") return rows;
  const value = (r: DeskRow): string | number =>
    sort.key === "client"
      ? r.clientName
      : sort.key === "product"
        ? r.productName
        : sort.key === "amount"
          ? (r.amountThb ?? 0)
          : r.at;
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const av = value(a);
    const bv = value(b);
    return sign * (av < bv ? -1 : av > bv ? 1 : 0);
  });
}

/** The same sort, as `/orders/records` spells it. */
export function apiSort(sort: DeskSort): string {
  if (sort.dir === "none") return "-at";
  return `${sort.dir === "desc" ? "-" : ""}${sort.key}`;
}

// ── A trade tab's table (`TransactionsPanel`) ────────────────────────────────

/** One line of the table — a client's trade, or a Proposal the IC sent. */
export type TxRow =
  | { kind: "trade"; id: string; at: string; trade: ClientTransaction }
  | {
      kind: "proposal";
      id: string;
      at: string;
      proposal: ProposalLog;
      symbol: string;
      name: string;
      /** The channels it went down, as labels — what ช่องทาง shows and matches. */
      channels: string[];
    };

/** The chip row: a trade's status, or "proposed" for a Proposal sent. */
export type TxStatusFilter = TransactionStatus | "proposed";

export type TxCriteria = {
  status: TxStatusFilter | null;
  side: TransactionSide | null;
  channel: string | null;
  /** Lower-cased and trimmed. */
  query: string;
};

/** Mock mode: trades and this asset's Proposals, newest first. */
export function txRowsFrom(
  trades: ClientTransaction[],
  proposals: ProposalLog[],
  asset: TransactionAsset,
  clientId?: string,
): TxRow[] {
  // A Proposal names only its symbol; the product's name comes off any
  // trade in it, and is left blank for one nobody has traded.
  const nameOf = new Map(trades.map((t) => [t.symbol, t.name]));
  const offers: TxRow[] = proposals.flatMap((p) => {
    const symbol = offeredSymbol(asset, p.productId);
    if (!symbol) return [];
    return [
      {
        kind: "proposal" as const,
        id: p.id,
        at: p.sentAt,
        proposal: p,
        symbol,
        name: nameOf.get(symbol) ?? "",
        channels: p.channels.map((c) => PROPOSAL_CHANNEL_META[c].label),
      },
    ];
  });
  const traded: TxRow[] = trades.map((t) => ({
    kind: "trade" as const,
    id: t.id,
    at: t.at,
    trade: t,
  }));
  const all = [...offers, ...traded];
  const theirs = clientId
    ? all.filter((r) => (r.kind === "trade" ? r.trade.clientId : r.proposal.clientId) === clientId)
    : all;
  return theirs.sort((a, b) => b.at.localeCompare(a.at));
}

export function matchesTx(
  row: TxRow,
  c: TxCriteria,
  isPrivate: boolean,
  maskName: MaskName,
): boolean {
  if (row.kind === "trade") {
    const t = row.trade;
    if (c.status === "proposed") return false;
    if (c.status && t.status !== c.status) return false;
    if (c.side && t.side !== c.side) return false;
    if (c.channel && t.channel !== c.channel) return false;
    if (!c.query) return true;
    return [t.symbol, t.name, t.clientId, maskName(t.clientName, isPrivate)].some((text) =>
      text.toLowerCase().includes(c.query),
    );
  }
  // A Proposal has no side and no fill: any trade-only filter rules it out.
  if (c.status && c.status !== "proposed") return false;
  if (c.side) return false;
  if (c.channel && !row.channels.includes(c.channel)) return false;
  if (!c.query) return true;
  const p = row.proposal;
  return [row.symbol, row.name, p.clientId, maskName(p.clientName, isPrivate)].some((text) =>
    text.toLowerCase().includes(c.query),
  );
}
