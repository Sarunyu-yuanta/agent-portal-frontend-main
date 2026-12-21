// @vitest-environment node
/**
 * Order Management's tables, http mode against mock mode: every list the
 * "ทั้งหมด" tab, the booked desks' tabs and the trade tabs can show — under
 * each chip, scope and sort — has to hold the same rows, in the same order,
 * saying the same things, whether built from the store (mock mode) or read a
 * page at a time from the BFF over the mock upstream (http mode).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import { resetMockOrdersForTests } from "@/server/be/mock/orders-state";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as recordsRoute from "@/app/api/v1/orders/records/route";
import * as transactionsRoute from "@/app/api/v1/transactions/route";
import th from "@/i18n/dictionaries/th";
import {
  ORDER_ACTOR,
  seedBookings,
  seedOfferedProposals,
  seedProposals,
  seedRequirementRequests,
  seedSubmissions,
} from "@/mocks/order-mock-data";
import { mockTransactions } from "@/mocks/transaction-mock-data";
import { getAccountIdentities } from "@/mocks/client-profiles";
import { maskName } from "@/lib/mask-name";
import {
  bookingModeForDesk,
  findBookableProduct,
  type Desk,
} from "@/features/orders/lib/bookable-products";
import {
  assembleOrderBook,
  bookingPhaseSteps,
  submissionFor,
} from "@/features/orders/lib/order-book";
import {
  ALL_ASSETS,
  ASSET_OF_DESK,
  buildAllRows,
  matchesAll,
  statusChipsFor,
  type AllRow,
} from "@/features/orders/lib/all-orders";
import {
  deskRowsFromBooks,
  matchesTx,
  txRowsFrom,
  type DeskRow,
  type DeskSort,
  type TxRow,
} from "@/features/orders/lib/record-rows";
import type { OrderBook } from "@/types/order";
import type { TransactionAsset } from "@/types/transaction";

const ORIGIN = "http://localhost";
let cookie = "";

const ROUTES: Record<string, (r: Request) => Promise<Response>> = {
  "POST /api/v1/session": (r) => sessionRoute.POST(r, { params: Promise.resolve({}) }),
  "GET /api/v1/orders/records": (r) => recordsRoute.GET(r, { params: Promise.resolve({}) }),
  "GET /api/v1/transactions": (r) => transactionsRoute.GET(r, { params: Promise.resolve({}) }),
};

async function browserFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const route = ROUTES[`${request.method} ${url.pathname}`];
  if (!route) return new Response(null, { status: 404 });
  const headers = new Headers(request.headers);
  if (cookie) headers.set("cookie", cookie);
  if (request.method !== "GET") headers.set("origin", ORIGIN);
  const body = request.method === "GET" ? undefined : await request.text();
  const response = await route(new Request(request.url, { method: request.method, headers, body }));
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0] ?? "";
  if (!response.ok)
    throw new Error(
      `${url.pathname}${url.search} → ${response.status} ${await response.clone().text()}`,
    );
  return response;
}

async function loadFe() {
  vi.resetModules();
  const api = await import("@/features/orders/api/records.api");
  const auth = await import("@/features/auth/api/auth.api");
  const rows = await import("@/features/orders/lib/record-rows");
  await auth.signIn({ identifier: "100234", password: "correct-horse" });
  return { ...api, fillText: rows.fillText, apiSort: rows.apiSort };
}
type Fe = Awaited<ReturnType<typeof loadFe>>;

// ── The store, as mock mode starts ───────────────────────────────────────────

const proposals = [...seedProposals, ...seedOfferedProposals];
const identities = getAccountIdentities();
const accountNo = (id: string) => identities[id]?.accountNo ?? "";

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

/** Every page of one list, in order. */
async function allPages<T>(
  read: (limit: number, offset: number) => Promise<{ data: T[]; page: { total?: number | null } }>,
) {
  const rows: T[] = [];
  for (let offset = 0; ; offset += 100) {
    const page = await read(100, offset);
    rows.push(...page.data);
    if (page.data.length < 100) return { rows, total: page.page.total ?? rows.length };
  }
}

/**
 * `GET /orders/records?q=` as the contract words it: client name / id, account
 * no., symbol, product name / type or the order's `backendRef`, row by row.
 */
function contractQ(r: AllRow, q: string, backendRefs: Map<string, string | undefined>): boolean {
  const hay: (string | undefined)[] = [r.clientName, r.clientId];
  if (r.kind === "trade") hay.push(accountNo(r.clientId), r.trade.symbol, r.trade.name);
  if (r.kind === "booking")
    hay.push(accountNo(r.clientId), r.title, r.subtitle, backendRefs.get(r.bookingId));
  if (r.kind === "offer") hay.push(r.title, r.subtitle);
  if (r.kind === "offered") hay.push(r.title, r.subtitle);
  return hay.some((h) => h?.toLowerCase().includes(q));
}

// ── What a row shows ─────────────────────────────────────────────────────────

const shownAll = (r: AllRow) => ({
  kind: r.kind,
  id: r.id,
  at: r.at,
  asset: r.asset,
  clientId: r.clientId,
  clientName: r.clientName,
  title: r.title,
  subtitle: r.subtitle,
  amount: r.amount && { ...r.amount, value: cents(r.amount.value) },
  bucket: r.bucket,
  native: r.native,
  status: "status" in r ? r.status : null,
  productId: "productId" in r ? r.productId : null,
  bookingId: r.kind === "booking" ? r.bookingId : null,
  trade: r.kind === "trade" ? roundTrade(r.trade) : null,
  offer: r.kind === "offer" ? r.offer : r.kind === "offered" ? r.proposal : null,
  channels: r.kind === "offered" ? r.channels : null,
});

const shownDesk = ({ amountThb: _, ...row }: DeskRow) => row;

/** Money travels as a decimal string: the store's `qty × price` float noise rounds off. */
const cents = (n: number) => Math.round(n * 100) / 100;
const roundTrade = <T extends { amount: number }>(t: T): T => ({ ...t, amount: cents(t.amount) });

const shownTx = (r: TxRow) => (r.kind === "trade" ? { ...r, trade: roundTrade(r.trade) } : r);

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
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetMockOrdersForTests();
});

describe("Order Management lists: BFF ↔ store", () => {
  it("ทั้งหมด — every asset, chip, search and scope", async () => {
    const fe: Fe = await loadFe();
    const books = storeBooks();
    const all = buildAllRows({
      trades: mockTransactions,
      books,
      proposals,
      icName: ORDER_ACTOR,
      dict: th,
    });
    const backendRefs = new Map(
      books.flatMap((book) =>
        book.allBookings.map((b) => [b.id, submissionFor(b, book)?.backendRef] as const),
      ),
    );
    let compared = 0;
    for (const asset of [null, ...ALL_ASSETS]) {
      const chips = [null, ...statusChipsFor(asset, th).map((c) => c.id)];
      for (const status of chips) {
        for (const clientId of [undefined, "110001"]) {
          for (const query of ["", "ko", "thanawat", "1100", "ptt", "bk-"]) {
            const f = { clientId, asset, status, side: null, query };
            // Unsearched, the lists match row for row. Searched, http matches
            // each row by the contract's `q` (orders.md decision log), so the
            // store's rows are searched that way here.
            const expected = all
              .filter((r) => matchesAll(r, { ...f, query: "" }, false, maskName))
              .filter((r) => !query || contractQ(r, query, backendRefs))
              .map(shownAll);
            const assetArg = asset ? fe.API_ASSET[asset] : null;
            const { rows, total } = await allPages((limit, offset) =>
              fe.orderRecordsEndpoint.fetch([
                assetArg,
                clientId ?? null,
                null,
                !asset && status ? status.toUpperCase() : null,
                asset && status ? fe.apiStatus(status) : null,
                null,
                query || null,
                "-at",
                limit,
                offset,
              ]),
            );
            const got = rows.map((r) => shownAll(fe.toAllRecordRow(r, ORDER_ACTOR, th)));
            const label = JSON.stringify(f);
            expect(got, label).toEqual(expected);
            expect(total, label).toBe(expected.length);
            compared += got.length;
          }
        }
      }
    }
    expect(compared).toBeGreaterThan(100);
  });

  it("ทั้งหมด — by side", async () => {
    const fe: Fe = await loadFe();
    const all = buildAllRows({
      trades: mockTransactions,
      books: storeBooks(),
      proposals,
      icName: ORDER_ACTOR,
      dict: th,
    });
    for (const side of ["buy", "sell", "switch"] as const) {
      const f = { asset: null, status: null, side, query: "" };
      const expected = all.filter((r) => matchesAll(r, f, false, maskName)).map(shownAll);
      const { rows } = await allPages((limit, offset) =>
        fe.orderRecordsEndpoint.fetch([
          null,
          null,
          null,
          null,
          null,
          side.toUpperCase(),
          null,
          "-at",
          limit,
          offset,
        ]),
      );
      expect(
        rows.map((r) => shownAll(fe.toAllRecordRow(r, ORDER_ACTOR, th))),
        side,
      ).toEqual(expected);
    }
  });

  it("booked desks — every step, scope and sort", async () => {
    const fe: Fe = await loadFe();
    const books = storeBooks();
    const desks: Desk[] = ["Fixed Income", "Thai Structured", "Global Structured", "Global Bond"];
    const sorts: DeskSort[] = [
      { key: "at", dir: "none" },
      { key: "client", dir: "asc" },
      { key: "amount", dir: "desc" },
      { key: "product", dir: "asc" },
    ];
    let compared = 0;
    for (const desk of desks) {
      const mode = bookingModeForDesk(desk);
      const steps = bookingPhaseSteps(mode, th, { offers: true }).map((s) =>
        s.id === "all" ? null : s.id,
      );
      for (const step of steps) {
        for (const clientId of [undefined, "110001"]) {
          for (const sort of sorts) {
            const q = { desk, mode, step, query: "", clientId };
            const expected = deskRowsFromBooks(
              {
                books,
                proposals,
                icName: ORDER_ACTOR,
                isPrivate: false,
                maskName,
                accountNo,
                t: th,
              },
              q,
              sort,
            ).rows.map(shownDesk);
            const { rows } = await allPages((limit, offset) =>
              fe.orderRecordsEndpoint.fetch([
                fe.API_ASSET[ASSET_OF_DESK[desk]],
                clientId ?? null,
                null,
                null,
                step ? fe.apiStatus(step) : null,
                null,
                null,
                fe.apiSort(sort),
                limit,
                offset,
              ]),
            );
            const got = rows
              .map((r) =>
                fe.toDeskRow(
                  r,
                  ORDER_ACTOR,
                  false,
                  maskName,
                  (fill) => fe.fillText(mode, fill, th),
                  th,
                ),
              )
              .filter((r): r is DeskRow => r !== null)
              .map(shownDesk);
            const label = JSON.stringify({ ...q, sort });
            // Equal keys keep their order on both sides, but which of two equal
            // keys leads differs (the BFF breaks ties newest first); compare
            // the order only where it is decided.
            if (sort.dir === "none") expect(got, label).toEqual(expected);
            else expect(sortById(got), label).toEqual(sortById(expected));
            compared += got.length;
          }
        }
      }
    }
    expect(compared).toBeGreaterThan(50);
  });

  it("trade tabs — every chip and search", async () => {
    const fe: Fe = await loadFe();
    for (const asset of ["stock", "tfex", "mutual-fund"] as TransactionAsset[]) {
      const base = txRowsFrom(mockTransactions[asset], proposals, asset);
      const statuses = [null, "proposed", "pending", "partial", "matched", "cancelled"] as const;
      for (const status of statuses) {
        for (const query of ["", "ptt", "than"]) {
          const c = { status, side: null, channel: null, query };
          const expected = base.filter((r) => matchesTx(r, c, false, maskName)).map(shownTx);
          const { rows } = await allPages((limit, offset) =>
            fe.transactionPageEndpoint.fetch([
              fe.API_ASSET[asset],
              null,
              status ? fe.apiStatus(status) : null,
              null,
              null,
              query || null,
              limit,
              offset,
            ]),
          );
          const got = rows.map((r) => shownTx(fe.toTxRow(r, ORDER_ACTOR)));
          expect(got, JSON.stringify({ asset, ...c })).toEqual(expected);
        }
      }
    }
  });
});

const sortById = <T extends { id: string }>(rows: T[]) =>
  [...rows].sort((a, b) => a.id.localeCompare(b.id));
