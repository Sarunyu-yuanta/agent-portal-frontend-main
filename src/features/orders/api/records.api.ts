/**
 * Order Management's lists, one page at a time, from the BFF:
 * `GET /orders/records` ("ทั้งหมด", the booked desks' tabs) and
 * `GET /transactions` (Stock / TFEX / Mutual Fund).
 *
 * **Mock mode is not served from here**, for the same reason as
 * `order-book.api`: those lists are derived from the order store, which the
 * booking form mutates in memory. `hooks/use-records` builds them from the store
 * whenever these endpoints are mock, and from here otherwise; both produce the
 * row types in `lib/record-rows`, so the tables render one shape.
 */

import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { apiFetch } from "@/lib/api/http";
import type { Dictionary } from "@/i18n/dictionaries/th";
import { PROPOSAL_CHANNEL_META } from "@/features/orders/components/proposal-channels";
import {
  TRADE_BUCKET,
  tradeSubtitle,
  type AllAsset,
  type AllRow,
  type StatusBucket,
} from "@/features/orders/lib/all-orders";
import { dealTagFor } from "@/features/orders/lib/booking-status";
import { formatOrderAmount, type BookingPhase } from "@/features/orders/lib/order-book";
import type { DeskRow, TxRow } from "@/features/orders/lib/record-rows";
import { STATUS_TAG } from "@/features/orders/lib/transaction-display";
import type { ProposalChannel, ProposalLog } from "@/types/order";
import type { ClientTransaction, TransactionAsset } from "@/types/transaction";

// ── Schemas (BFF contract) ───────────────────────────────────────────────────

const TRADE_ASSETS = ["STOCK", "TFEX", "MUTUAL_FUND"] as const;
const DESK_ASSETS = [
  "FIXED_INCOME",
  "THAI_STRUCTURED",
  "GLOBAL_STRUCTURED",
  "GLOBAL_BOND",
] as const;

const fillSchema = z.object({ amount: z.number(), target: z.number() });

const tradeRow = z.object({
  kind: z.literal("TRADE"),
  id: z.string(),
  at: z.string(),
  clientId: z.string(),
  clientName: z.string(),
  asset: z.enum(TRADE_ASSETS),
  symbol: z.string(),
  name: z.string(),
  side: z.enum(["BUY", "SELL", "SWITCH"]),
  quantity: z.number(),
  price: z.number(),
  amount: z.number(),
  currency: z.string(),
  channel: z.string(),
  status: z.enum(["MATCHED", "PARTIAL", "PENDING", "CANCELLED"]),
});

const bookingRow = z.object({
  kind: z.literal("BOOKING"),
  id: z.string(),
  at: z.string(),
  clientId: z.string(),
  clientName: z.string(),
  asset: z.enum(DESK_ASSETS),
  productId: z.string(),
  productName: z.string(),
  productType: z.string(),
  fill: fillSchema,
  mode: z.enum(["BASKET", "QUOTA"]),
  amount: z.number(),
  currency: z.string(),
  status: z.enum(["BOOKED", "CANCELLED"]),
  phase: z.enum(["PENDING", "PROCESSING", "COMPLETED", "CANCELLED"]),
  bucket: z.enum(["PROPOSED", "PROCESSING", "DONE", "CANCELLED"]),
  orderId: z.string().nullable(),
  orderStatus: z.enum(["SENT", "PROCESSING", "COMPLETED", "REJECTED"]).nullable(),
});

const proposalRow = z.object({
  kind: z.literal("PROPOSAL"),
  id: z.string(),
  at: z.string(),
  clientId: z.string(),
  clientName: z.string(),
  asset: z.enum([...TRADE_ASSETS, ...DESK_ASSETS]),
  productId: z.string(),
  symbol: z.string(),
  name: z.string(),
  channels: z.array(z.enum(["APP", "EMAIL", "LINE"])),
  productType: z.string().nullish(),
  fill: fillSchema.nullish(),
});

const pageSchema = z.object({ total: z.number().nullish() });

const recordPageSchema = z.object({
  data: z.array(z.discriminatedUnion("kind", [tradeRow, bookingRow, proposalRow])),
  page: pageSchema,
});

const transactionPageSchema = z.object({
  data: z.array(z.discriminatedUnion("kind", [tradeRow, proposalRow])),
  page: pageSchema,
});

export type RecordPage = z.infer<typeof recordPageSchema>;
export type TransactionPage = z.infer<typeof transactionPageSchema>;
type TradeRecord = z.infer<typeof tradeRow>;
type BookingRecord = z.infer<typeof bookingRow>;
type ProposalRecord = z.infer<typeof proposalRow>;

const EMPTY = { data: [], page: { total: 0 } };

// ── Endpoints ────────────────────────────────────────────────────────────────

type Arg = string | null;

/** Args: asset, clientId, productId (comma list), bucket, status, side, q, sort, limit, offset. */
export const orderRecordsEndpoint = defineEndpoint("order-records", {
  // Served by the order store in mock mode — see the module note.
  mock: (..._args: [Arg, Arg, Arg, Arg, Arg, Arg, Arg, string, number, number]): RecordPage =>
    EMPTY,
  http: (signal, asset, clientId, productId, bucket, status, side, q, sort, limit, offset) =>
    apiFetch("/orders/records", {
      query: { asset, clientId, productId, bucket, status, side, q, sort, limit, offset },
      schema: recordPageSchema,
      signal,
    }),
});

/** Args: asset, clientId, status, side, channel, q, limit, offset. */
export const transactionPageEndpoint = defineEndpoint("transaction-page", {
  mock: (..._args: [string, Arg, Arg, Arg, Arg, Arg, number, number]): TransactionPage => EMPTY,
  http: (signal, asset, clientId, status, side, channel, q, limit, offset) =>
    apiFetch("/transactions", {
      query: { asset, clientId, status, side, channel, q, limit, offset },
      schema: transactionPageSchema,
      signal,
    }),
});

// ── Query words, app → API ───────────────────────────────────────────────────

export const API_ASSET: Record<AllAsset, string> = {
  stock: "STOCK",
  tfex: "TFEX",
  "mutual-fund": "MUTUAL_FUND",
  "fixed-income": "FIXED_INCOME",
  "thai-structured": "THAI_STRUCTURED",
  structured: "GLOBAL_STRUCTURED",
  "global-bond": "GLOBAL_BOND",
};

/** A chip id (`offered`, a booking phase, a trade status, a bucket) as the API's word. */
export function apiStatus(id: string): string {
  return id === "offered" || id === "proposed" ? "PROPOSED" : id.toUpperCase();
}

// ── Mapping, API → app rows ──────────────────────────────────────────────────

const APP_ASSET: Record<(typeof TRADE_ASSETS)[number] | (typeof DESK_ASSETS)[number], AllAsset> = {
  STOCK: "stock",
  TFEX: "tfex",
  MUTUAL_FUND: "mutual-fund",
  FIXED_INCOME: "fixed-income",
  THAI_STRUCTURED: "thai-structured",
  GLOBAL_STRUCTURED: "structured",
  GLOBAL_BOND: "global-bond",
};

const lower = <T extends string>(value: T) => value.toLowerCase() as Lowercase<T>;

export function toClientTransaction(r: TradeRecord): ClientTransaction {
  return {
    id: r.id,
    at: r.at,
    clientId: r.clientId,
    clientName: r.clientName,
    asset: APP_ASSET[r.asset] as TransactionAsset,
    symbol: r.symbol,
    name: r.name,
    side: lower(r.side),
    quantity: r.quantity,
    price: r.price,
    amount: r.amount,
    currency: r.currency,
    channel: r.channel,
    status: lower(r.status),
  };
}

/** The offer as the app records one; `sentBy` is the signed-in IC — the BFF lists only theirs. */
function toProposalLog(r: ProposalRecord, sentBy: string): ProposalLog {
  return {
    id: r.id,
    productId: r.productId,
    clientId: r.clientId,
    clientName: r.clientName,
    sentAt: r.at,
    sentBy,
    channels: r.channels.map((c) => lower(c) as ProposalChannel),
  };
}

const channelLabels = (r: ProposalRecord) =>
  r.channels.map((c) => PROPOSAL_CHANNEL_META[lower(c) as ProposalChannel].label);

/** A fund's name, or `""` where the BFF only had the symbol to give (nobody has traded it). */
const fundName = (r: ProposalRecord) => (r.name === r.symbol ? "" : r.name);

/** The Deal Status tag — `dealStatus`, read off the row instead of the book. */
const dealTag = (r: BookingRecord, t: Dictionary) =>
  dealTagFor(lower(r.status), r.orderStatus ? lower(r.orderStatus) : null, t);

/** "ทั้งหมด" rows. */
export function toAllRecordRow(
  r: RecordPage["data"][number],
  icName: string,
  t: Dictionary,
): AllRow {
  const base = { id: r.id, at: r.at, clientId: r.clientId, clientName: r.clientName };
  switch (r.kind) {
    case "TRADE": {
      const trade = toClientTransaction(r);
      return {
        ...base,
        kind: "trade",
        asset: trade.asset,
        title: trade.symbol,
        subtitle: tradeSubtitle(trade, t),
        amount: { value: trade.amount, currency: trade.currency },
        bucket: TRADE_BUCKET[trade.status],
        native: trade.status,
        trade,
        status: {
          text: t.orders.tradeStatus[trade.status],
          variant: STATUS_TAG[trade.status].variant,
        },
      };
    }
    case "BOOKING":
      return {
        ...base,
        kind: "booking",
        asset: APP_ASSET[r.asset],
        title: r.productName,
        subtitle: r.productType,
        amount: { value: r.amount, currency: r.currency },
        bucket: lower(r.bucket) as StatusBucket,
        native: lower(r.phase) as BookingPhase,
        productId: r.productId,
        bookingId: r.id,
        status: dealTag(r, t),
      };
    case "PROPOSAL": {
      const offer = toProposalLog(r, icName);
      if (r.asset === "MUTUAL_FUND") {
        const channels = channelLabels(r);
        return {
          ...base,
          kind: "offered",
          asset: "mutual-fund",
          title: r.symbol,
          subtitle: fundName(r) || t.orders.list.sentVia(channels.join(", ")),
          amount: null,
          bucket: "proposed",
          native: "offered",
          proposal: offer,
          channels,
        };
      }
      return {
        ...base,
        kind: "offer",
        asset: APP_ASSET[r.asset],
        title: r.name,
        subtitle: r.productType ?? "",
        amount: null,
        bucket: "proposed",
        native: "offered",
        productId: r.productId,
        offer,
      };
    }
  }
}

/** A booked desk's rows (`OrderRecordsTable`). */
export function toDeskRow(
  r: RecordPage["data"][number],
  icName: string,
  isPrivate: boolean,
  maskName: (name: string, isPrivate: boolean) => string,
  fillText: (fill: { amount: number; target: number }) => string,
  t: Dictionary,
): DeskRow | null {
  if (r.kind === "TRADE") return null;
  const base = {
    id: r.id,
    at: r.at,
    productId: r.productId,
    clientId: r.clientId,
    clientName: maskName(r.clientName, isPrivate),
  };
  if (r.kind === "BOOKING") {
    return {
      ...base,
      productName: r.productName,
      productLine: `${r.productType} · ${fillText(r.fill)}`,
      amount: formatOrderAmount(r.amount, r.currency),
      struck: r.status === "CANCELLED",
      deal: dealTag(r, t),
      bookingId: r.id,
      orderId: r.orderId,
    };
  }
  return {
    ...base,
    productName: r.name,
    productLine: `${r.productType ?? ""} · ${r.fill ? fillText(r.fill) : ""}`,
    amount: null,
    struck: false,
    deal: null,
    offer: toProposalLog(r, icName),
    orderId: null,
  };
}

/** A Stock / TFEX / Mutual Fund tab's rows. */
export function toTxRow(r: TransactionPage["data"][number], icName: string): TxRow {
  if (r.kind === "TRADE") {
    const trade = toClientTransaction(r);
    return { kind: "trade", id: trade.id, at: trade.at, trade };
  }
  return {
    kind: "proposal",
    id: r.id,
    at: r.at,
    proposal: toProposalLog(r, icName),
    symbol: r.symbol,
    name: fundName(r),
    channels: channelLabels(r),
  };
}
