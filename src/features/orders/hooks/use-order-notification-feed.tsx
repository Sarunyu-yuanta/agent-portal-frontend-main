"use client";

/**
 * The header bell's order rows — the three moments the IC is waiting on someone
 * else and needs to be told the wait is over:
 *
 * 1. a client has finished the forms they were sent off to fill in,
 * 2. the back office has answered a submitted order,
 * 3. a book has filled up and been handed over.
 *
 * Nothing *in progress* raises a row. "ส่งคำขอแล้ว" and "กำลังดำเนินการ" are
 * states the IC put the system into themselves, and a bell that announces them
 * is a bell that announces the user's own clicks back at them.
 *
 * ─── Sharing the bell's axis ─────────────────────────────────────────────────
 * Both existing feeds place rows by *days until due* (`notification-zones`).
 * An order event has no due date — it has already happened — so it is placed at
 * the negative of its age: today's events sit at `0`, yesterday's at `-1`. That
 * is exactly what the shell's grouping reads ("วันนี้", "เมื่อวาน", "2 วันก่อน"),
 * so these rows interleave with KYC and reminder rows by recency instead of
 * being a third list stapled on the end.
 *
 * ─── Two sources ─────────────────────────────────────────────────────────────
 * Mock mode derives the three moments from the order store. http mode reads
 * them as events from `GET /order-activities` (`api/order-activities.api`),
 * refetched on SSE. One difference follows from that: a full basket is an
 * event there (the day it filled, kept after the back office collects it),
 * where the store can only see it as a standing state (today, until collected).
 */

import { useMemo } from "react";
import { ordersListHref } from "@/features/orders/lib/bookable-products";
import {
  CheckCircleIcon,
  IdentificationCardIcon,
  PaperPlaneTiltIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { useOrders } from "@/features/orders/store/orders-context";
import { useEndpoint } from "@/lib/api/endpoint";
import {
  orderActivitiesEndpoint,
  type OrderActivity,
} from "@/features/orders/api/order-activities.api";
import type { Dictionary } from "@/i18n/dictionaries/th";
import type { OrderBook, RequirementRequest } from "@/types/order";
import type { ZonedNotification } from "@/lib/notification-zones";
import { zoneForDays } from "@/lib/notification-zones";
import { formatOrderAmount, isBookFull } from "@/features/orders/lib/order-book";
import { useOrderBooks } from "./use-order-books";
import type { OrderSubmissionRef } from "@/features/orders/components/OrderSubmissionDetailModal";
import { useT } from "@/i18n/I18nProvider";

/** Whole days since `iso`, counted in calendar days rather than hours. */
function daysSince(iso: string): number {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return 0;
  const now = new Date();
  const start = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate());
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((today - start) / 86_400_000));
}

function iconFor(tone: "green" | "blue" | "red" | "yellow", glyph: React.ReactNode, label: string) {
  const fill = {
    green: "bg-[var(--fill-green-100)] text-[var(--fill-green-600)]",
    blue: "bg-[var(--fill-blue-100)] text-[var(--fill-blue-600)]",
    red: "bg-[var(--fill-red-100)] text-[var(--fill-red-600)]",
    yellow: "bg-[var(--fill-yellow-100)] text-[var(--fill-yellow-600)]",
  }[tone];
  return (
    <span
      role="img"
      aria-label={label}
      className={`flex size-6 shrink-0 items-center justify-center rounded-full ${fill}`}
    >
      {glyph}
    </span>
  );
}

type Feed = ReturnType<typeof newFeed>;

/** The rows, the click targets beside them, and the one way a row is added. */
function newFeed() {
  // `onItemClick` hands back only the `NotificationItem`, which has nowhere
  // to carry a destination — so this is the side table the click reads. Same
  // arrangement the KYC feed uses.
  const targets = new Map<string, string>();
  // Rows that open a receipt over the page instead of navigating — an
  // answered order has one (`OrderSubmissionDetailModal`).
  const submissionTargets = new Map<string, OrderSubmissionRef>();
  const rows: ZonedNotification[] = [];

  const add = (
    id: string,
    daysAgo: number,
    href: string,
    item: Omit<ZonedNotification["item"], "id">,
    /** When it happened, if this is an event rather than a standing state. */
    atIso?: string,
  ) => {
    const daysLeft = -daysAgo;
    const zone = zoneForDays(daysLeft);
    // Past the bell's 15-day horizon an event stops being news. It is still
    // in the book's own log, which is where history belongs.
    if (!zone) return;
    const at = atIso ? new Date(atIso) : undefined;
    rows.push({
      zone,
      daysLeft,
      at: at && !Number.isNaN(at.getTime()) ? at : undefined,
      item: { ...item, id },
    });
    targets.set(id, href);
  };

  return {
    add,
    submissionTargets,
    result: () => ({
      orderNotificationRows: rows,
      orderNotificationTargets: targets,
      orderSubmissionTargets: submissionTargets,
    }),
  };
}

// The three rows, worded once for both sources.

function addRequirementCompleted(
  feed: Feed,
  t: Dictionary,
  r: { id: string; productId: string; clientName: string; keyCount: number; at: string },
) {
  const n = t.orders.notification;
  feed.add(
    r.id,
    daysSince(r.at),
    ordersListHref(r.productId),
    {
      title: r.clientName,
      // "ตรวจสอบได้" rather than "จองซื้อได้". What came back is the forms
      // that were asked for, and a client can still be blocked by something
      // no form covers — a risk rating below the product's. Promising the
      // booking here would be promising an outcome this row can't see.
      description: n.requirementCompleted(r.keyCount),
      time: "",
      icon: iconFor("green", <IdentificationCardIcon size={15} weight="fill" />, n.iconLabel),
    },
    r.at,
  );
}

function addOrderSettled(
  feed: Feed,
  t: Dictionary,
  o: {
    id: string;
    productId: string;
    productName: string;
    submissionId: string;
    ok: boolean;
    backendRef: string;
    at: string;
  },
) {
  const n = t.orders.notification;
  feed.submissionTargets.set(o.id, { productId: o.productId, submissionId: o.submissionId });
  feed.add(
    o.id,
    daysSince(o.at),
    ordersListHref(o.productId),
    {
      title: o.ok ? t.orders.submission.completed : t.orders.submission.rejected,
      description: `${o.productName} · ${o.backendRef}`,
      time: "",
      icon: o.ok
        ? iconFor("green", <CheckCircleIcon size={15} weight="fill" />, n.iconLabel)
        : iconFor("red", <WarningCircleIcon size={15} weight="fill" />, n.iconLabel),
    },
    o.at,
  );
}

function addBasketFull(
  feed: Feed,
  t: Dictionary,
  b: { id: string; productId: string; productName: string; amount: string; at?: string },
) {
  const n = t.orders.notification;
  feed.add(
    b.id,
    b.at ? daysSince(b.at) : 0,
    ordersListHref(b.productId),
    {
      title: n.bookFullTitle(b.productName),
      description: n.bookFull(b.amount),
      time: "",
      icon: iconFor("yellow", <PaperPlaneTiltIcon size={15} weight="fill" />, n.iconLabel),
    },
    b.at,
  );
}

export function useOrderNotificationFeed() {
  const t = useT();
  const fromStore = useStoreFeed(t);
  const { data } = useEndpoint(orderActivitiesEndpoint, [], {
    fallback: NO_ACTIVITIES,
    enabled: !orderActivitiesEndpoint.isMock,
    live: true,
  });
  const fromBff = useMemo(() => feedFromActivities(data.data, t), [data, t]);
  return orderActivitiesEndpoint.isMock ? fromStore : fromBff;
}

const NO_ACTIVITIES = { data: [] };

/** http mode: one row per activity, as the BFF lists them. */
export function feedFromActivities(activities: OrderActivity[], t: Dictionary) {
  const feed = newFeed();
  for (const a of activities) {
    const id = `order-act-${a.id}`;
    switch (a.type) {
      case "REQUIREMENT_COMPLETED":
        addRequirementCompleted(feed, t, {
          id,
          productId: a.productId,
          clientName: a.clientName ?? a.clientId ?? "",
          keyCount: a.requirementKeys.length,
          at: a.occurredAt,
        });
        break;
      case "ORDER_SETTLED":
        if (!a.order) break;
        addOrderSettled(feed, t, {
          id,
          productId: a.productId,
          productName: a.productName,
          submissionId: a.order.orderId,
          ok: a.order.status === "COMPLETED",
          backendRef: a.order.backendRef ?? "",
          at: a.occurredAt,
        });
        break;
      case "BASKET_FULL":
        addBasketFull(feed, t, {
          id,
          productId: a.productId,
          productName: a.productName,
          amount: a.amount !== null && a.currency ? formatOrderAmount(a.amount, a.currency) : "",
          at: a.occurredAt,
        });
        break;
    }
  }
  return feed.result();
}

/** Mock mode: the same three moments, read off the store. */
function useStoreFeed(t: Dictionary) {
  const { requirementRequests } = useOrders();
  const { data: books } = useOrderBooks();
  return useMemo(
    () => feedFromStore(requirementRequests, books, t),
    [requirementRequests, books, t],
  );
}

export function feedFromStore(
  requirementRequests: RequirementRequest[],
  books: OrderBook[],
  t: Dictionary,
) {
  const feed = newFeed();

  // ── 1. A client has finished what they were sent ─────────────────────────
  for (const request of requirementRequests) {
    if (request.status !== "completed" || !request.completedAt) continue;
    addRequirementCompleted(feed, t, {
      id: `order-req-${request.id}`,
      productId: request.productId,
      clientName: request.clientName,
      keyCount: request.keys.length,
      at: request.completedAt,
    });
  }

  for (const book of books) {
    // ── 2. The back office has answered ───────────────────────────────────
    for (const submission of book.submissions) {
      // Only an order the back office has answered rings. `sent` and
      // `processing` are both still in flight — and both carry no
      // `settledAt`, which is the same answer read off the record rather than
      // off a list of statuses a later member could fall out of.
      if (!submission.settledAt) continue;
      addOrderSettled(feed, t, {
        id: `order-sub-${submission.id}`,
        productId: book.productId,
        productName: book.productName,
        submissionId: submission.id,
        ok: submission.status === "completed",
        backendRef: submission.backendRef,
        at: submission.settledAt,
      });
    }

    // ── 3. The book is full and has been handed over ──────────────────────
    // Basket books only: a quota book has no basket to fill, and its
    // cleared-but-unsent orders are on its card instead.
    //
    // Still worth ringing even though the IC has nothing to press: a deal
    // reaching its notional is the thing they were working towards, and the
    // row is how they learn it landed without sitting on the page.
    // The same predicate the chips use, so the bell and the row cannot
    // disagree about whether a basket is full — `book.status` answers a
    // different question once a submission exists. See `isBookFull`.
    if (book.mode !== "basket" || !isBookFull(book) || book.submissions.length > 0) continue;
    // The id counts submissions rather than naming the amount: a book that
    // fills, is sent, and fills again is genuinely two announcements, while
    // one extra booking on an already-full book is not — an id carrying the
    // amount would re-ring on every one of those.
    //
    // No `at`: a standing state, not an event — it is true now, so it rings
    // today and keeps the "วันนี้" heading until it stops being true.
    addBasketFull(feed, t, {
      id: `order-ready-${book.productId}-r${book.submissions.length}`,
      productId: book.productId,
      productName: book.productName,
      amount: formatOrderAmount(book.bookedAmount, book.currency),
    });
  }

  return feed.result();
}
