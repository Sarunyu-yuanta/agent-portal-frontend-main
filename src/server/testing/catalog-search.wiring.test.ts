// @vitest-environment node
/**
 * Catalog search and rankings, http mode against mock mode: through the BFF
 * routes and the mock backend, the search overlay and the Recommended tab have
 * to come out the way the catalogue fixtures read them.
 *
 * The exceptions are the ones agreed for http mode (contracts/product-catalog.md,
 * decision log): a search lists the hits whose name starts with the term first
 * and browsing (no term) lists by name — the fixture keeps the index's order;
 * a one-character term browses (the backend needs two); a Global FCN hit's
 * title is its basket and its subtitle the product kind (the fixture has them
 * the other way round). A ranking row's subtitle carries no figures ("YTM …",
 * "Coupon …"), its target is a `ProductRef`, and a FILL group's rows are the
 * open books ranked by the amount booked in THB — the BFF's ranking, not the
 * browser's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import { expectContract } from "@/server/testing/contract";
import { mockUpstream } from "@/server/be/mock";
import type { UpstreamCall } from "@/server/bff/handler";
import { listProductRankings } from "@/server/bff/catalog";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as searchRoute from "@/app/api/v1/catalog/product-search/route";
import * as rankingsRoute from "@/app/api/v1/catalog/product-rankings/route";
import * as structuredRoute from "@/app/api/v1/catalog/structured-products/[productId]/route";
import * as fixedIncomeRoute from "@/app/api/v1/catalog/fixed-income-bonds/[bondId]/route";
import {
  PRODUCT_SEARCH_INDEX,
  matchesProductQuery,
  type ProductSearchItem,
} from "@/features/catalog/lib/product-search-index";
import {
  PRODUCT_TRENDING_GROUPS,
  productTrendingUpdatedAt,
  type TrendingGroup,
  type TrendingItem,
} from "@/features/catalog/product-trending/lib/product-trending-data";
import th from "@/i18n/dictionaries/th";
import { orderBookOut, productTerms } from "@/server/be/mock/orders-state";
import { fixedIncomeBookableId } from "@/features/catalog/fixed-income/lib/fixed-income-data";
import {
  GLOBAL_BOND_ISSUERS,
  globalBondBookableId,
} from "@/features/catalog/global-bond/lib/global-bond-data";

let cookie = "";
const none = { params: Promise.resolve({}) };
let bodies: { path: string; body: unknown }[] = [];

type Route = {
  GET: (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
};
const ROUTES: [RegExp, Route, string?][] = [
  [/^\/api\/v1\/catalog\/product-search$/, searchRoute as Route],
  [/^\/api\/v1\/catalog\/product-rankings$/, rankingsRoute as Route],
  [/^\/api\/v1\/catalog\/structured-products\/([^/]+)$/, structuredRoute as Route, "productId"],
  [/^\/api\/v1\/catalog\/fixed-income-bonds\/([^/]+)$/, fixedIncomeRoute as Route, "bondId"],
];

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
  let response: Response | undefined;
  if (url.pathname === "/api/v1/session" && request.method === "POST") {
    response = await sessionRoute.POST(forward, none);
  } else {
    for (const [re, route, param] of ROUTES) {
      const m = re.exec(url.pathname);
      if (!m) continue;
      const params = param ? { [param]: decodeURIComponent(m[1]!) } : {};
      response = await route.GET(forward, { params: Promise.resolve(params) });
      break;
    }
  }
  if (!response) return new Response(null, { status: 404 });
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0] ?? "";
  if (url.pathname.startsWith("/api/v1/catalog") && response.ok) {
    bodies.push({ path: url.pathname, body: await response.clone().json() });
  }
  return response;
}

async function loadFe() {
  vi.resetModules();
  const api = await import("@/features/catalog/api/search.api");
  const auth = await import("@/features/auth/api/auth.api");
  await auth.signIn({ identifier: "100234", password: "correct-horse" });
  return api;
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "http");
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "/api/v1");
  vi.stubGlobal("fetch", browserFetch);
  cookie = "";
  bodies = [];
  resetServerEnvForTests();
  resetSessionStoreForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

// ── Search ───────────────────────────────────────────────────────────────────

type Hit = { title: string; subtitle: string; categoryLabel: string };
const hit = ({ title, subtitle, categoryLabel }: ProductSearchItem): Hit => ({
  title,
  subtitle,
  categoryLabel,
});

/** A fixture hit as the contract words it: a Global FCN's basket is its title. */
function contractHit(item: ProductSearchItem): Hit {
  if (item.kind !== "structured") return hit(item);
  return {
    title: item.product.underlying,
    subtitle: item.product.productName,
    categoryLabel: item.categoryLabel,
  };
}

/**
 * Whether a hit's book has closed — and not merely gone to the back office.
 * Mock mode drops those (`useOpenProducts`); so does the backend.
 */
function isClosed(item: ProductSearchItem): boolean {
  const id =
    item.kind === "structured"
      ? item.product.id
      : item.kind === "thai-structured"
        ? item.product.productId
        : item.kind === "fixed-income"
          ? fixedIncomeBookableId(item.bond)
          : item.kind === "global-bond"
            ? globalBondBookableId(item.bond)
            : item.key;
  const terms = productTerms(id);
  if (!terms) return false;
  const book = orderBookOut(terms);
  return book.status === "CLOSED" && book.latestOrder?.status !== "PROCESSING";
}

const OPEN_INDEX = PRODUCT_SEARCH_INDEX.filter((item) => !isClosed(item));

/** What mock mode lists for a term within a chip. */
function mockHits(query: string, chip: string | null): ProductSearchItem[] {
  const q = query.trim();
  return OPEN_INDEX.filter(
    (item) => (!chip || item.kind === chip) && (!q || matchesProductQuery(item, q)),
  ).slice(0, 20);
}

/** What http mode should list: the same matches, in the contract's order, capped at 20. */
function expectedHits(query: string, chip: string | null): Hit[] {
  const q = query.trim().length >= 2 ? query.trim() : "";
  const rows = OPEN_INDEX.filter(
    (item) => (!chip || item.kind === chip) && (!q || matchesProductQuery(item, q)),
  ).map(contractHit);
  const starts = (h: Hit) => h.title.toLowerCase().startsWith(q.toLowerCase());
  const ordered = q
    ? [...rows.filter(starts), ...rows.filter((h) => !starts(h))]
    : [...rows].sort((a, b) => a.title.localeCompare(b.title, "en"));
  return ordered.slice(0, 20);
}

const TERMS = ["wmt", "nvda", "ko", "aapl", "msft", "chips", "cpall", "us", "bank"];
const CHIPS = [null, "structured", "thai-structured", "fixed-income", "global-bond"];

describe("Search: BFF ↔ catalogue fixture", () => {
  it("answers in the BFF contract's shape", async () => {
    const fe = await loadFe();
    await fe.productSearchEndpoint.fetch(["wmt", null]);
    expectContract(
      "bff",
      { path: "/catalog/product-search", method: "get", status: 200 },
      bodies[0]!.body,
    );
  });

  it("finds what mock mode finds, in the contract's order", async () => {
    const fe = await loadFe();
    for (const chip of CHIPS) {
      for (const term of TERMS) {
        const got = (await fe.productSearchEndpoint.fetch([term, chip])).map(hit);
        expect(got, `${term} in ${chip ?? "all"}`).toEqual(expectedHits(term, chip));
        // Same products as mock mode, whenever mock mode's 20 are all of them.
        const mock = mockHits(term, chip).map(contractHit);
        if (mock.length < 20)
          expect(sorted(got), `${term} in ${chip ?? "all"}`).toEqual(sorted(mock));
      }
    }
  });

  it("browses a chip by name with no term — and with a one-character one", async () => {
    const fe = await loadFe();
    for (const chip of CHIPS) {
      const got = (await fe.productSearchEndpoint.fetch(["", chip])).map(hit);
      expect(got).toEqual(expectedHits("", chip));
      expect((await fe.productSearchEndpoint.fetch(["k", chip])).map(hit)).toEqual(got);
    }
  });

  it("asks nothing for a chip search does not cover", async () => {
    const fe = await loadFe();
    expect(await fe.productSearchEndpoint.fetch(["ko", "stock"])).toEqual([]);
    expect(mockHits("ko", "stock")).toEqual([]);
    expect(bodies).toEqual([]);
  });

  it("opens each kind of hit where mock mode does", async () => {
    const fe = await loadFe();
    const picked: Record<string, string> = {};
    const handlers = {
      structured: (p: { id: string }) => void (picked.structured = p.id),
      thaiStructured: (p: { productId: string }) => void (picked.thai = p.productId),
      fixedIncome: (b: { id: string }) => void (picked.fixedIncome = b.id),
      globalBondIssuer: (id: string) => void (picked.issuer = id),
      allGlobalBonds: () => void (picked.allGlobalBonds = "yes"),
      fund: (id: string) => void (picked.fund = id),
      stock: (symbol: string) => void (picked.stock = symbol),
    };
    for (const [chip, key, mockId] of [
      [
        "structured",
        "structured",
        (i: ProductSearchItem) => i.kind === "structured" && i.product.id,
      ],
      [
        "thai-structured",
        "thai",
        (i: ProductSearchItem) => i.kind === "thai-structured" && i.product.productId,
      ],
      [
        "fixed-income",
        "fixedIncome",
        (i: ProductSearchItem) => i.kind === "fixed-income" && i.bond.id,
      ],
    ] as const) {
      const [first] = await fe.productSearchEndpoint.fetch(["", chip]);
      if (first?.kind !== "ref") throw new Error("expected a backend hit");
      expect(await fe.openProductRef(first.ref, first.category, "th", handlers)).toBe(true);
      const fixture = PRODUCT_SEARCH_INDEX.find(
        (i) => contractHit(i).title === first.title && i.kind === chip,
      );
      expect(picked[key]).toBe(fixture && mockId(fixture));
    }
    const bonds = await fe.productSearchEndpoint.fetch(["", "global-bond"]);
    for (const b of bonds) {
      if (b.kind !== "ref") throw new Error("expected a backend hit");
      await fe.openProductRef(b.ref, b.category, "th", handlers);
    }
    expect(picked.issuer ?? picked.allGlobalBonds).toBeDefined();
  });
});

const sorted = (hits: Hit[]) =>
  [...hits].sort((a, b) =>
    `${a.categoryLabel}|${a.title}|${a.subtitle}`.localeCompare(
      `${b.categoryLabel}|${b.title}|${b.subtitle}`,
    ),
  );

// ── Rankings ─────────────────────────────────────────────────────────────────

/** The figures a row shows, minus its target and subtitle (see the header). */
const figures = (i: TrendingItem) => ({
  title: i.title,
  salesThb: i.salesThb,
  orders: i.orders,
  changePct: i.changePct,
  trend: i.trend,
  highlight: i.highlight,
  cioView: i.cioView,
});

/** The contract's plain-text subtitle for a fixture row. */
function contractSubtitle(i: TrendingItem): string {
  const t = i.target;
  switch (t.kind) {
    case "fixed-income":
      return t.bond.companyName;
    case "thai-structured":
      return `${t.product.theme} · ${t.product.product}`;
    case "structured":
      return t.product.productName;
    case "global-bond":
      return GLOBAL_BOND_ISSUERS[t.issuerId]?.title ?? i.title;
    default:
      return i.subtitle;
  }
}

async function bookStatus(productId: string): Promise<string | undefined> {
  const token = await mockUpstream({
    method: "POST",
    path: "/auth/token",
    body: { employeeId: "100234", password: "correct-horse" },
    requestId: "test",
  });
  const { accessToken } = token.body as { accessToken: string };
  try {
    const res = await mockUpstream({
      method: "GET",
      path: `/order-books/${productId}`,
      accessToken,
      requestId: "test",
    });
    return (res.body as { book: { status: string } }).book.status;
  } catch {
    return undefined;
  }
}

describe("Rankings: BFF ↔ catalogue fixture", () => {
  it("answers in the BFF contract's shape", async () => {
    const fe = await loadFe();
    await fe.productTrendingGroupsEndpoint.fetch([]);
    expectContract(
      "bff",
      { path: "/catalog/product-rankings", method: "get", status: 200 },
      bodies[0]!.body,
    );
    expect((bodies[0]!.body as { unavailable: string[] }).unavailable).toEqual([]);
  });

  it("lists the same groups, and the sales groups row for row", async () => {
    const fe = await loadFe();
    const groups: TrendingGroup[] = await fe.productTrendingGroupsEndpoint.fetch([]);
    expect(groups.map(({ id, title, measure }) => ({ id, title, measure }))).toEqual(
      PRODUCT_TRENDING_GROUPS.map(({ id, title, measure }) => ({ id, title, measure })),
    );
    for (const group of groups) {
      expect(productTrendingUpdatedAt(th, group.asOf)).toBe(productTrendingUpdatedAt(th));
      const fixture = PRODUCT_TRENDING_GROUPS.find((g) => g.id === group.id)!;
      if (group.measure !== "sales") continue;
      expect(group.items.map(figures)).toEqual(fixture.items.map(figures));
      expect(group.items.map((i) => i.subtitle)).toEqual(fixture.items.map(contractSubtitle));
      for (const item of group.items) expect(item.fill).toBeNull();
    }
  });

  it("ranks a fill group's open books by the amount booked, in THB", async () => {
    const fe = await loadFe();
    const groups: TrendingGroup[] = await fe.productTrendingGroupsEndpoint.fetch([]);
    for (const group of groups.filter((g) => g.measure === "fill")) {
      const fixture = PRODUCT_TRENDING_GROUPS.find((g) => g.id === group.id)!;
      const byTitle = new Map(fixture.items.map((i) => [i.title, i]));
      expect(group.items.map((i) => i.rank)).toEqual(group.items.map((_, i) => i + 1));
      const thb = group.items.map((i) =>
        i.fill ? i.fill.taken * (i.fill.currency === "USD" ? 36.5 : 1) : -1,
      );
      expect(thb).toEqual([...thb].sort((a, b) => b - a));
      for (const item of group.items) {
        const row = byTitle.get(item.title);
        expect(row, item.title).toBeDefined();
        expect(item.subtitle).toBe(contractSubtitle(row!));
        expect(item.bookableId).toBe(row!.bookableId);
        expect(figures(item)).toEqual(figures({ ...row!, rank: item.rank }));
        if (item.fill) {
          expect(item.fill.pct).toBeCloseTo((item.fill.taken / item.fill.target) * 100, 2);
          expect(await bookStatus(item.bookableId!)).toBe("OPEN");
        }
      }
      // Every row left out is one whose book has stopped taking bookings.
      const kept = new Set(group.items.map((i) => i.title));
      for (const row of fixture.items.filter((i) => !kept.has(i.title))) {
        expect(await bookStatus(row.bookableId!), row.title).toBe("CLOSED");
      }
    }
  });

  it("keeps the backend's order, without fill, when the books cannot be read", async () => {
    const token = await mockUpstream({
      method: "POST",
      path: "/auth/token",
      body: { employeeId: "100234", password: "correct-horse" },
      requestId: "test",
    });
    const { accessToken } = token.body as { accessToken: string };
    const upstream = (async (req) => {
      if (req.path === "/order-books") throw new Error("order books down");
      return (await mockUpstream({ ...req, accessToken, requestId: "test" })).body;
    }) as UpstreamCall;
    const view = await listProductRankings(upstream, new URLSearchParams());
    expect(view.unavailable).toEqual(["orderBooks"]);
    const fill = view.data.find((g) => g.category === "GLOBAL_STRUCTURED")!;
    expect(fill.items.every((i) => i.fill === null)).toBe(true);
    expect(fill.items.map((i) => i.rank)).toEqual(fill.items.map((_, i) => i + 1));
    expect(fill.items.length).toBe(
      PRODUCT_TRENDING_GROUPS.find((g) => g.id === "structured")!.items.length,
    );
  });
});
