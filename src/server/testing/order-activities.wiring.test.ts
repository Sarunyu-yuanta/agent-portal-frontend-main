// @vitest-environment node
/**
 * The header bell's order rows, http mode against mock mode: built from
 * `GET /order-activities` (BFF over the mock upstream) they have to say what
 * the store-built rows say — same titles, lines, days, links and receipts —
 * for the seed, and then for what the back office does next.
 *
 * Row ids differ by design (an activity has its own), so rows are compared on
 * what the bell shows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import { MOCK_DELAYS, resetMockOrdersForTests } from "@/server/be/mock/orders-state";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as activitiesRoute from "@/app/api/v1/order-activities/route";
import th from "@/i18n/dictionaries/th";
import { seedBookings, seedRequirementRequests, seedSubmissions } from "@/mocks/order-mock-data";
import { findBookableProduct } from "@/features/orders/lib/bookable-products";
import { assembleOrderBook } from "@/features/orders/lib/order-book";
import type { OrderBook } from "@/types/order";

let cookie = "";
const none = { params: Promise.resolve({}) };

async function browserFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  if (cookie) headers.set("cookie", cookie);
  if (request.method !== "GET") headers.set("origin", "http://localhost");
  const forward = new Request(request.url, {
    method: request.method,
    headers,
    body: request.method === "GET" ? undefined : await request.text(),
  });
  let response: Response;
  if (url.pathname === "/api/v1/session" && request.method === "POST") {
    response = await sessionRoute.POST(forward, none);
  } else if (url.pathname === "/api/v1/order-activities" && request.method === "GET") {
    response = await activitiesRoute.GET(forward, none);
  } else {
    return new Response(null, { status: 404 });
  }
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0] ?? "";
  return response;
}

async function loadFe() {
  vi.resetModules();
  const feed = await import("@/features/orders/hooks/use-order-notification-feed");
  const api = await import("@/features/orders/api/order-activities.api");
  const auth = await import("@/features/auth/api/auth.api");
  await auth.signIn({ identifier: "100234", password: "correct-horse" });
  return { ...feed, ...api };
}

function storeBooks(): OrderBook[] {
  const ids = new Set([
    ...seedBookings.map((b) => b.productId),
    ...seedSubmissions.map((s) => s.productId),
    ...seedRequirementRequests.map((r) => r.productId),
  ]);
  return [...ids].flatMap((id) => {
    const product = findBookableProduct(id);
    if (!product) return [];
    return [
      assembleOrderBook(
        product,
        seedBookings.filter((b) => b.productId === id),
        seedSubmissions.filter((s) => s.productId === id),
        seedRequirementRequests.filter((r) => r.productId === id),
        th,
      ),
    ];
  });
}

type Feed = ReturnType<Awaited<ReturnType<typeof loadFe>>["feedFromStore"]>;

const iconClass = (row: Feed["orderNotificationRows"][number]) =>
  (row.item.icon as { props: { className: string } }).props.className;
/** The yellow paper-plane row: a basket that reached its target. */
const isBasketFull = (row: Feed["orderNotificationRows"][number]) =>
  iconClass(row).includes("fill-yellow");

/** What the bell shows per row, and where a click goes — sorted, ids left out. */
function shown(feed: Feed) {
  return feed.orderNotificationRows
    .map((row) => ({
      zone: row.zone,
      daysLeft: row.daysLeft,
      // A full basket is a standing state in the store (no time) and an event
      // in the activity list (the moment it filled); the day is what both show.
      at: isBasketFull(row) ? null : (row.at?.toISOString() ?? null),
      title: row.item.title,
      description: row.item.description,
      icon: iconClass(row),
      href: feed.orderNotificationTargets.get(row.item.id),
      receipt: feed.orderSubmissionTargets.get(row.item.id) ?? null,
    }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "http");
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "/api/v1");
  vi.stubGlobal("fetch", browserFetch);
  cookie = "";
  resetServerEnvForTests();
  resetSessionStoreForTests();
  resetMockOrdersForTests();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetMockOrdersForTests();
});

describe("The bell's order rows: BFF ↔ store", () => {
  it("rings for the same things on the seed", async () => {
    const fe = await loadFe();
    const fromStore = fe.feedFromStore(seedRequirementRequests, storeBooks(), th);
    const { data } = await fe.orderActivitiesEndpoint.fetch([]);
    const fromBff = fe.feedFromActivities(data, th);
    expect(shown(fromStore).length).toBeGreaterThan(0);
    expect(shown(fromBff)).toEqual(shown(fromStore));
  });

  it("adds the back office's answer once a full basket is collected and settled", async () => {
    // The seed's full baskets are picked up on their own (as the FE store does
    // on load); their timers have to be fake from the start.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    resetMockOrdersForTests();
    const fe = await loadFe();
    const before = fe.feedFromActivities((await fe.orderActivitiesEndpoint.fetch([])).data, th);
    const full = before.orderNotificationRows.filter(isBasketFull);
    expect(full.length).toBeGreaterThan(0);
    const fullHrefs = full.map((row) => before.orderNotificationTargets.get(row.item.id));

    await vi.advanceTimersByTimeAsync(MOCK_DELAYS.pickupMs + MOCK_DELAYS.turnaroundMs);
    const after = fe.feedFromActivities((await fe.orderActivitiesEndpoint.fetch([])).data, th);
    const added = after.orderNotificationRows.filter(
      (row) => !before.orderNotificationRows.some((b) => b.item.id === row.item.id),
    );
    // One answered order per collected basket, each opening its receipt.
    expect(added).toHaveLength(full.length);
    for (const row of added) {
      expect(row.item.title).toBe(th.orders.submission.completed);
      expect(row.zone).toBe("today");
      const receipt = after.orderSubmissionTargets.get(row.item.id);
      expect(receipt?.submissionId).toBeTruthy();
      expect(fullHrefs).toContain(after.orderNotificationTargets.get(row.item.id));
    }
    // A full basket is an event here: it stays in the list after collection.
    expect(after.orderNotificationRows.filter(isBasketFull)).toHaveLength(full.length);
  });
});
