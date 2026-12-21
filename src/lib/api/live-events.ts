"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { env } from "@/config/env";

/**
 * Live updates from the BFF: `GET /events` (Server-Sent Events), fed by the
 * backend's webhooks. Each event only says WHAT changed; the screen refetches
 * the affected queries itself (docs/api/contracts/orders.md, "SSE →
 * invalidateQueries"). While the stream is down, endpoints read with
 * `live: true` fall back to polling (see `useEndpoint`).
 */

export type PortalEventType =
  | "booking.created"
  | "booking.cancelled"
  | "order.status_changed"
  | "requirement.completed"
  | "transaction.status_changed"
  | "order_book.updated"
  | "resync";

export type PortalEvent = {
  id: string;
  type: PortalEventType;
  occurredAt: string;
  productId?: string | null;
  clientId?: string | null;
  asset?: "STOCK" | "TFEX" | "MUTUAL_FUND" | null;
};

const EVENT_TYPES: readonly PortalEventType[] = [
  "booking.created",
  "booking.cancelled",
  "order.status_changed",
  "requirement.completed",
  "transaction.status_changed",
  "order_book.updated",
  "resync",
];

/** How long to wait before reopening a stream the browser gave up on (e.g. a 401/503). */
const REOPEN_AFTER_MS = 30_000;

/**
 * Query-key prefixes to refetch for one event — the PortalEvent table in the
 * BFF contract. Only endpoints that exist as `defineEndpoint` keys are listed.
 * `order-activities` is the bell: a basket filling, an order answered, a
 * client's forms coming back each add a row there.
 */
export function invalidationsFor(event: PortalEvent): readonly (readonly unknown[])[] {
  // Prefixes, so one entry covers every page and filter of that list.
  const book = event.productId ? [["order-book", event.productId]] : [["order-book"]];
  switch (event.type) {
    case "transaction.status_changed":
      return [["transactions"], ["transaction-page"], ["order-records"]];
    case "booking.created":
    case "booking.cancelled":
    case "order.status_changed":
    case "order_book.updated":
      // `order-book-cards`: whether a product still takes bookings (`isOpen`).
      return [...book, ["order-book-cards"], ["order-records"], ["order-activities"]];
    case "requirement.completed":
      return [
        ...book,
        event.productId ? ["order-readiness", event.productId] : ["order-readiness"],
        ["order-activities"],
      ];
    default:
      return [];
  }
}

function apply(client: QueryClient, event: PortalEvent) {
  // The stream could not be replayed from Last-Event-ID: refetch everything
  // on screen rather than guess what was missed.
  if (event.type === "resync") {
    void client.invalidateQueries({ type: "active" });
    return;
  }
  for (const queryKey of invalidationsFor(event)) void client.invalidateQueries({ queryKey });
}

// ── Connection state, shared with `useEndpoint` ─────────────────────────────

let connected = false;
const listeners = new Set<() => void>();

function setConnected(value: boolean) {
  if (connected === value) return;
  connected = value;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** `true` while the SSE stream is open. Always `false` in mock mode. */
export function useLiveEventsConnected(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => connected,
    () => false,
  );
}

/**
 * Opens the event stream for as long as the calling component is mounted.
 * Mount it once, under the signed-in layout. Does nothing in mock mode.
 */
export function useLiveEvents(): void {
  const client = useQueryClient();

  useEffect(() => {
    if (env.apiMode !== "http") return;
    const url = `${env.apiBaseUrl.replace(/\/$/, "")}/events`;
    let source: EventSource | undefined;
    let reopen: ReturnType<typeof setTimeout> | undefined;

    const onEvent = (message: MessageEvent<string>) => {
      try {
        apply(client, JSON.parse(message.data) as PortalEvent);
      } catch {
        // A malformed frame is skipped; the next resync or poll catches up.
      }
    };

    const open = () => {
      source = new EventSource(url, { withCredentials: true });
      source.onopen = () => setConnected(true);
      source.onerror = () => {
        setConnected(false);
        // CONNECTING: the browser is already retrying (it sends Last-Event-ID).
        // CLOSED: it gave up (a non-200 answer) — try again later ourselves.
        if (source?.readyState === EventSource.CLOSED) {
          source.close();
          reopen = setTimeout(open, REOPEN_AFTER_MS);
        }
      };
      for (const type of EVENT_TYPES) source.addEventListener(type, onEvent);
    };

    open();
    return () => {
      clearTimeout(reopen);
      source?.close();
      setConnected(false);
    };
  }, [client]);
}
