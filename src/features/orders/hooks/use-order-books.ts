"use client";

/**
 * The read side of the order store: the store's flat lists, joined with the
 * product catalogue and assembled into books.
 *
 * Kept apart from `contexts/orders-context` so that file stays a store — it
 * holds rows and mutates them, and knows nothing about products. Everything
 * that needs a product to make sense (the currency a booking is in, the target
 * it fills, the log that quotes both) is derived here.
 *
 * Both hooks return a {@link Resource}, so the pages that read them render
 * skeletons against `isLoading` and keep doing so once orders get an endpoint.
 */

import { useMemo } from "react";
import { useOrders } from "@/features/orders/store/orders-context";
import { assembleOrderBook, isBookClosed, isBookingOpen } from "@/features/orders/lib/order-book";
import { proposalsFor } from "@/features/orders/lib/order-proposals";
import { useT } from "@/i18n/I18nProvider";
import { clientReadiness } from "@/features/orders/lib/order-requirements";
import {
  bookingModeForId,
  findBookableProduct,
  type BookableProduct,
  type Desk,
} from "@/features/orders/lib/bookable-products";
import type { Client } from "@/types/client";
import type { ClientReadiness, OrderBook, ProposalLog, RequirementRequest } from "@/types/order";
import type { Resource } from "@/lib/api/resource";
import { useEndpoint } from "@/lib/api/endpoint";
import {
  API_DESK,
  type OrderBookCard,
  orderBookCardsEndpoint,
  orderBookViewEndpoint,
  orderReadinessEndpoint,
  productProposalsEndpoint,
  toOrderBook,
  toProposalLog,
  toReadinessMap,
} from "@/features/orders/api/order-book.api";

/**
 * One product's book, or `null` when the id resolves to no product.
 *
 * From the BFF in http mode (`GET /order-books/{productId}`), from the order
 * store otherwise — see `api/order-book.api`. Both are read unconditionally so
 * the hook order never changes; the one not in use is skipped or ignored.
 */
export function useOrderBook(productId: string): Resource<OrderBook | null> {
  const fromStore = useStoreOrderBook(productId);
  const remote = useEndpoint(orderBookViewEndpoint, [productId], {
    fallback: null,
    enabled: !orderBookViewEndpoint.isMock && productId !== "",
    live: true,
  });
  const t = useT();
  const data = useMemo(() => (remote.data ? toOrderBook(remote.data, t) : null), [remote.data, t]);
  if (orderBookViewEndpoint.isMock) return fromStore;
  return { ...remote, data };
}

function useStoreOrderBook(productId: string): Resource<OrderBook | null> {
  const { bookings, submissions, requirementRequests, isLoading, error, retry } = useOrders();
  const t = useT();

  const data = useMemo(() => {
    const product = findBookableProduct(productId);
    if (!product) return null;
    return assembleOrderBook(
      product,
      bookings.filter((b) => b.productId === productId),
      submissions.filter((s) => s.productId === productId),
      requirementRequests.filter((r) => r.productId === productId),
      t,
    );
  }, [productId, bookings, submissions, requirementRequests, t]);

  return { data, isLoading, error, isStale: false, retry };
}

/**
 * Every book with something on it, newest activity first.
 *
 * Products with no booking, no submission and no outstanding request are not
 * books yet — the catalogue is where an IC goes to find one of those. What this
 * lists is work in progress.
 *
 * A product id that no longer resolves is dropped rather than rendered as a
 * blank row: the seed data clones products under synthetic ids, and a book
 * pointing at one that has since been renamed is a bug in the fixture, not a
 * row the IC can act on.
 */
export function useOrderBooks(): Resource<OrderBook[]> {
  const { bookings, submissions, requirementRequests, isLoading, error, retry } = useOrders();
  const t = useT();

  const data = useMemo(() => {
    const ids = new Set([
      ...bookings.map((b) => b.productId),
      ...submissions.map((s) => s.productId),
      ...requirementRequests.map((r) => r.productId),
    ]);

    const books: OrderBook[] = [];
    for (const id of ids) {
      const product = findBookableProduct(id);
      if (!product) continue;
      books.push(
        assembleOrderBook(
          product,
          bookings.filter((b) => b.productId === id),
          submissions.filter((s) => s.productId === id),
          requirementRequests.filter((r) => r.productId === id),
          t,
        ),
      );
    }

    // By latest activity, which is the log's own first line — a book whose
    // newest event is today belongs above one that has been quiet for a week,
    // whatever state either is in.
    return books.sort((a, b) => (b.logs[0]?.at ?? "").localeCompare(a.logs[0]?.at ?? ""));
  }, [bookings, submissions, requirementRequests, t]);

  return { data, isLoading, error, isStale: false, retry };
}

/**
 * Books for a named set of products, whether or not anything has been booked
 * on them.
 *
 * The difference from {@link useOrderBooks}, which lists work in progress: a
 * shelf asks about *products*, and a product nobody has booked yet still has a
 * book — an empty one, at 0% of its target, open for business. Dropping those
 * would hide every untouched product from a list whose whole job is to show
 * what can still be bought.
 *
 * `productIds` has to be a stable array — the memo keys on it by identity.
 * Pass a module-level constant (`TRENDING_BOOKABLE_IDS`), not a fresh
 * `.map()` per render, or this reassembles every book on every keystroke
 * anywhere above it.
 */
export function useBooksByIds(productIds: readonly string[]): Map<string, OrderBook> {
  const { bookings, submissions, requirementRequests } = useOrders();
  const t = useT();
  return useMemo(() => {
    const byId = new Map<string, OrderBook>();
    for (const id of productIds) {
      const product = findBookableProduct(id);
      if (!product) continue;
      byId.set(
        id,
        assembleOrderBook(
          product,
          bookings.filter((b) => b.productId === id),
          submissions.filter((s) => s.productId === id),
          requirementRequests.filter((r) => r.productId === id),
          t,
        ),
      );
    }
    return byId;
  }, [productIds, bookings, submissions, requirementRequests, t]);
}

/**
 * The products gone from the catalogue. Same rule as `isBookClosed`:
 *
 * - basket: the back office has answered the product's order. One still
 *   processing stays listed (not bookable, see `isBookingOpen`).
 * - quota: the issue quota is used up. Orders sent along the way close nothing.
 *
 * Basket ids are read off the submissions directly rather than by assembling
 * every book: the catalogue only needs the ids, and it renders on pages that
 * never show a book. Quota needs the product's quota, so those few are assembled.
 */
export function useClosedProductIds(): Set<string> {
  const { bookings, submissions } = useOrders();
  const t = useT();
  // http mode: the cards say it — not open, and not merely waiting on the back office.
  const cards = useDeskCards();
  const fromCards = useMemo(
    () =>
      cards &&
      new Set(
        cards
          .filter((card) => !card.isOpen && !isProcessingCard(card))
          .map((card) => card.productId),
      ),
    [cards],
  );
  const fromStore = useMemo(() => {
    const closed = new Set(
      submissions
        .filter((s) => s.status !== "processing" && bookingModeForId(s.productId) === "basket")
        .map((s) => s.productId),
    );
    const quotaIds = new Set(
      bookings.map((b) => b.productId).filter((id) => bookingModeForId(id) === "quota"),
    );
    for (const id of quotaIds) {
      const product = findBookableProduct(id);
      if (!product) continue;
      const book = assembleOrderBook(
        product,
        bookings.filter((b) => b.productId === id),
        submissions.filter((s) => s.productId === id),
        [],
        t,
      );
      if (isBookClosed(book)) closed.add(id);
    }
    return closed;
  }, [bookings, submissions, t]);
  return fromCards ?? fromStore;
}

/** A basket whose order is with the back office — listed, not bookable. */
const isProcessingCard = (card: OrderBookCard) =>
  card.mode === "BASKET" && card.phase === "PROCESSING";

/**
 * The products whose order is with the back office right now — still listed in
 * the catalogue, not bookable, and tagged "กำลังดำเนินการสั่งซื้อ" on its card
 * so the IC can tell from the outside.
 */
export function useProcessingProductIds(): Set<string> {
  const { submissions } = useOrders();
  const cards = useDeskCards();
  const fromCards = useMemo(
    () => cards && new Set(cards.filter(isProcessingCard).map((card) => card.productId)),
    [cards],
  );
  const fromStore = useMemo(
    () =>
      new Set(
        submissions
          // A quota product sends orders all the time and stays bookable
          // throughout, so "an order is out" says nothing about it.
          .filter((s) => s.status === "processing" && bookingModeForId(s.productId) === "basket")
          .map((s) => s.productId),
      ),
    [submissions],
  );
  return fromCards ?? fromStore;
}

/**
 * `items` without the closed products, cut to `limit` afterwards — so a fixed
 * shelf of `limit` cards stays full, the next product in line moving up into
 * the gap a closed one left.
 */
export function useOpenProducts<T>(items: T[], idOf: (item: T) => string, limit?: number): T[] {
  const closed = useClosedProductIds();
  return useMemo(() => {
    const open = items.filter((item) => !closed.has(idOf(item)));
    return limit === undefined ? open : open.slice(0, limit);
    // `idOf` is an inline accessor at every call site; it never changes what it reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, closed, limit]);
}

/** This client's requirement requests for this product — the readiness input. */
export function useRequestsFor(clientId: string, productId: string): RequirementRequest[] {
  const { requirementRequests } = useOrders();
  return useMemo(
    () => requirementRequests.filter((r) => r.clientId === clientId && r.productId === productId),
    [requirementRequests, clientId, productId],
  );
}

/**
 * One client's checklist against one product, live against the request store.
 *
 * The store is what makes this a hook rather than a call to
 * {@link clientReadiness}: a request that has come back changes the answer, and
 * the panel showing it has to re-render when it does. In http mode the BFF
 * answers it (`GET /order-readiness`), for the whole roster at once.
 */
export function useClientReadiness(client: Client, product: BookableProduct): ClientReadiness {
  const requests = useRequestsFor(client.id, product.id);
  const fromStore = useMemo(
    () => clientReadiness(client, product, requests),
    [client, product, requests],
  );
  const remote = useRemoteReadiness(product.id);
  if (orderReadinessEndpoint.isMock) return fromStore;
  return remote.get(client.id) ?? unknownReadiness(client.id);
}

/** Before the BFF answers: nothing to show, and nothing bookable on a guess. */
function unknownReadiness(clientId: string): ClientReadiness {
  return { clientId, status: "blocked", items: [], outstanding: [] };
}

/**
 * Readiness for a whole roster in one pass — what the customer list reads to
 * say who can be booked before anyone is picked.
 *
 * One hook over the list rather than one per row: a row cannot call a hook
 * conditionally, and a component per client just to hold one would remount the
 * lot on every keystroke in the search box.
 */
export function useRosterReadiness(
  clients: Client[],
  product: BookableProduct,
): Map<string, ClientReadiness> {
  const { requirementRequests } = useOrders();
  const fromStore = useMemo(() => {
    const byClient = new Map<string, ClientReadiness>();
    for (const client of clients) {
      const requests = requirementRequests.filter(
        (r) => r.clientId === client.id && r.productId === product.id,
      );
      byClient.set(client.id, clientReadiness(client, product, requests));
    }
    return byClient;
  }, [clients, product, requirementRequests]);
  const remote = useRemoteReadiness(product.id);
  return orderReadinessEndpoint.isMock ? fromStore : remote;
}

/**
 * The BFF's readiness for every client of this IC against one product. Until it
 * answers the map is empty, which every reader treats as "not known yet" — no
 * client reads as bookable on a guess.
 */
function useRemoteReadiness(productId: string): Map<string, ClientReadiness> {
  const { data } = useEndpoint(orderReadinessEndpoint, [productId], {
    fallback: EMPTY_READINESS,
    enabled: !orderReadinessEndpoint.isMock && productId !== "",
    live: true,
  });
  return useMemo(() => toReadinessMap(data), [data]);
}

const EMPTY_READINESS = { data: [] };

/**
 * {@link useClientReadiness} for a form that may not have both yet — the
 * booking form, before a lead step has picked a product or the IC a client.
 * `null` until it has.
 */
export function useFormReadiness(
  client: Client | null,
  product: BookableProduct | null,
): ClientReadiness | null {
  const requests = useRequestsFor(client?.id ?? "", product?.id ?? "");
  const fromStore = useMemo(
    () => (client && product ? clientReadiness(client, product, requests) : null),
    [client, product, requests],
  );
  const remote = useRemoteReadiness(product?.id ?? "");
  if (!client || !product) return null;
  if (orderReadinessEndpoint.isMock) return fromStore;
  return remote.get(client.id) ?? unknownReadiness(client.id);
}

/**
 * Every offer sent on one product, newest first — the store's log in mock mode,
 * `GET /proposals?productId=` in http mode.
 */
export function useProductProposals(productId: string): ProposalLog[] {
  const { proposals } = useOrders();
  const fromStore = useMemo(() => proposalsFor(proposals, productId), [proposals, productId]);
  const { data } = useEndpoint(productProposalsEndpoint, [productId], {
    fallback: EMPTY_PROPOSALS,
    enabled: !productProposalsEndpoint.isMock && productId !== "",
  });
  const remote = useMemo(
    () =>
      proposalsFor(
        data.data.map((p) => toProposalLog(p, productId)),
        productId,
      ),
    [data, productId],
  );
  return productProposalsEndpoint.isMock ? fromStore : remote;
}

const EMPTY_PROPOSALS = { data: [] };

const DESKS: Desk[] = ["Global Structured", "Thai Structured", "Fixed Income", "Global Bond"];

/**
 * Every bookable product's card, from `GET /order-books?desk=` for each of the
 * four desks — http mode only (`null` in mock mode, where the store and the
 * catalogue answer instead).
 */
function useDeskCards(): OrderBookCard[] | null {
  const enabled = !orderBookCardsEndpoint.isMock;
  const options = { fallback: EMPTY_CARDS, enabled, live: true } as const;
  const gs = useEndpoint(orderBookCardsEndpoint, [API_DESK[DESKS[0]!]], options).data;
  const ts = useEndpoint(orderBookCardsEndpoint, [API_DESK[DESKS[1]!]], options).data;
  const fi = useEndpoint(orderBookCardsEndpoint, [API_DESK[DESKS[2]!]], options).data;
  const gb = useEndpoint(orderBookCardsEndpoint, [API_DESK[DESKS[3]!]], options).data;
  const cards = useMemo(() => [gs, ts, fi, gb].flatMap((list) => list.data), [gs, ts, fi, gb]);
  return enabled ? cards : null;
}

/**
 * Products that take no more bookings (`isBookingOpen` false): a basket whose
 * order has gone, a bond whose quota is used up. In http mode, the cards say so
 * (`isOpen`).
 */
export function useUnbookableIds(): Set<string> {
  const { data: books } = useOrderBooks();
  const cards = useDeskCards();
  return useMemo(
    () =>
      cards
        ? new Set(cards.filter((card) => !card.isOpen).map((card) => card.productId))
        : new Set(books.filter((b) => !isBookingOpen(b)).map((b) => b.productId)),
    [books, cards],
  );
}

/**
 * Each product's minimum ticket as the picker writes it ("200,000 USD") — from
 * the cards in http mode (`minTicket`, the BFF's figure). `null` in mock mode:
 * there the catalogue's `minInvestment` is the figure the store books against,
 * written the same way.
 */
export function useMinTicketLabels(): Map<string, string> | null {
  const cards = useDeskCards();
  return useMemo(
    () =>
      cards &&
      new Map(
        cards.map((card) => [
          card.productId,
          `${card.minTicket.toLocaleString("en-US")} ${card.currency}`,
        ]),
      ),
    [cards],
  );
}

const EMPTY_CARDS = { data: [] };
