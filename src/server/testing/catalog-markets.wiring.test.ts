// @vitest-environment node
/**
 * Market data, http mode: the Stock tab, the index and sector pages and the
 * DR / ETF lists, read through the BFF routes and the mock backend, against
 * what mock mode shows from the fixtures.
 *
 * Where the http value follows the contract rather than the fixture (decision
 * log 2026-12-18, Catalog round 6a) the difference is applied to the http
 * value by name in `asFixture…` below — every other field must match exactly:
 * - stock prices are grouped ("2800.00" → "2,800.00")
 * - a flat percent carries "%" ("0.00" → "0.00%") on sector and stock rows
 * - the sparkle marks a Yuanta pick (symbol in `topPicks`) on every list
 * - rows carry their quote currency; index / sector rows carry their page id (`id` / `slug`)
 * - the US board has one "Latest update" (its `asOf`), the fixture prints the Thai stamp on some cards
 * - heatmap-only overrides (tile labels, tile figures, teal accent, tile size) have no field
 * - member lists hold each symbol once, A–Z, with the real count; DR / ETF lists likewise
 * - a sector the fixture has no description for gets none (the fixture borrows another sector's text)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as overviewRoute from "@/app/api/v1/markets/[market]/overview/route";
import * as indexRoute from "@/app/api/v1/market-indices/[indexId]/constituents/route";
import * as sectorRoute from "@/app/api/v1/market-sectors/[sectorId]/constituents/route";
import * as drRoute from "@/app/api/v1/depositary-receipts/route";
import * as etfRoute from "@/app/api/v1/etfs/route";
import {
  MARKET_CATALOG,
  MARKET_LATEST_UPDATE,
  STOCK_CROSS_SELL_DETAIL_ROWS,
  countryFilterOption,
  type CrossSellRow,
  type MarketCatalog,
  type MarketIndex,
  type SectorRow,
  type StockRow,
} from "@/features/catalog/stock/lib/stock-data";
import { getMarketIndexPage, INDEX_MEMBERS } from "@/features/catalog/stock/lib/stock-index-data";
import {
  getIndustrySectorPage,
  RESOURCES_STOCKS,
  SET_SECTOR_DESCRIPTIONS,
  US_SECTOR_DESCRIPTIONS,
  US_SECTOR_STOCKS,
} from "@/features/catalog/stock/lib/stock-industry-sector-data";

let cookie = "";
let requested: string[] = [];
const none = { params: Promise.resolve({}) };

type Route = {
  GET: (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
};
const ROUTES: [RegExp, Route, string?][] = [
  [/^\/api\/v1\/markets\/([^/]+)\/overview$/, overviewRoute as Route, "market"],
  [/^\/api\/v1\/market-indices\/([^/]+)\/constituents$/, indexRoute as Route, "indexId"],
  [/^\/api\/v1\/market-sectors\/([^/]+)\/constituents$/, sectorRoute as Route, "sectorId"],
  [/^\/api\/v1\/depositary-receipts$/, drRoute as Route],
  [/^\/api\/v1\/etfs$/, etfRoute as Route],
];

async function browserFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(
    new URL(String(input instanceof Request ? input.url : input), "http://localhost"),
    init,
  );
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
    requested.push(url.pathname);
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
  return response;
}

async function signIn() {
  vi.resetModules();
  const auth = await import("@/features/auth/api/auth.api");
  await auth.signIn({ identifier: "100234", password: "correct-horse" });
  requested = [];
  return import("@/features/catalog/api/markets.api");
}

async function mockApi() {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "mock");
  vi.resetModules();
  const api = await import("@/features/catalog/api/markets.api");
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "http");
  return api;
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "http");
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "/api/v1");
  vi.stubGlobal("fetch", browserFetch);
  cookie = "";
  resetServerEnvForTests();
  resetSessionStoreForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

// ── Normalisers: the documented differences, and nothing else ───────────────

/** "2800.00" → "2,800.00" — the http side groups every price. */
/** "0.00" → "0.00%" — the fixture drops the sign on some flat rows. */
const withPercent = (text: string) => (text.endsWith("%") ? text : `${text}%`);

function grouped(price: string): string {
  const [whole = "", fraction] = price.split(".");
  const commas = whole.replace(/\B(?=(\d{3})+$)/g, ",");
  return fraction === undefined ? commas : `${commas}.${fraction}`;
}

/** Fixture row → what http shows: grouped price, the board's currency, the picks' sparkle. */
function stockAsHttp(row: StockRow, currency: string, picks: ReadonlySet<string>): StockRow {
  return {
    ...row,
    price: grouped(row.price),
    changePercent: withPercent(row.changePercent),
    currency,
    featured: picks.has(row.symbol),
    logo: row.logo,
  };
}

const crossAsHttp = (row: CrossSellRow, currency: string): CrossSellRow => ({
  ...row,
  currency: row.currency ?? currency,
});

const withoutUndefined = <T extends object>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Fields the http side adds or the heatmap alone uses. */
function sectorCore(row: SectorRow) {
  return {
    id: row.id,
    name: row.name,
    changeAmount: row.changeAmount,
    changePercent: withPercent(row.changePercent),
    trend: row.trend,
  };
}

const indexCore = ({ id: _id, ...rest }: MarketIndex) => rest;

describe("Stock tab (GET /markets/{market}/overview)", () => {
  for (const market of ["th", "us"] as const) {
    it(`${market}: every card matches mock mode, but for the documented differences`, async () => {
      const api = await signIn();
      const http = (await api.marketCatalogEndpoint.fetch([market]))!;
      const fixture: MarketCatalog = MARKET_CATALOG[market];
      const picks = new Set(fixture.topPick.map((r) => r.symbol));
      const stocks = (rows: StockRow[]) =>
        withoutUndefined(rows.map((r) => stockAsHttp(r, fixture.currency, picks)));
      const cross = (rows: CrossSellRow[]) =>
        withoutUndefined(rows.map((r) => crossAsHttp(r, fixture.currency)));

      expect(http.status).toBe(fixture.status);
      expect(http.indices.map(indexCore)).toEqual(fixture.indices);
      expect(http.indices.map((i) => i.id)).toEqual(
        fixture.indices.map(
          (i) => `index-${market}-${i.code.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
        ),
      );
      expect(http.indicesUpdatedAt).toBe(fixture.indicesUpdatedAt);
      // One stamp per board: the US cards print the board's own, not the Thai one.
      expect(http.updatedAt).toBe(fixture.indicesUpdatedAt);
      expect(withoutUndefined(http.topGain)).toEqual(stocks(fixture.topGain));
      expect(withoutUndefined(http.topLoss)).toEqual(stocks(fixture.topLoss));
      expect(withoutUndefined(http.topPick)).toEqual(stocks(fixture.topPick));
      expect(withoutUndefined(http.drs)).toEqual(cross(fixture.drs));
      expect(withoutUndefined(http.etfs)).toEqual(cross(fixture.etfs));
      if (market === "us") {
        expect(withoutUndefined(http.etfGain)).toEqual(cross(fixture.etfGain));
        expect(withoutUndefined(http.etfLoss)).toEqual(cross(fixture.etfLoss));
      }
      expect(http.sectors.map(sectorCore)).toEqual(fixture.sectors.map(sectorCore));
      expect(http.sectors.map((s) => s.slug)).toEqual(
        fixture.sectors.map((s) => (market === "us" ? `us-${s.id}` : s.id)),
      );
      // Layout is the portal's own.
      for (const key of [
        "currency",
        "crossSell",
        "exchange",
        "exchangeIcon",
        "sectorsMarket",
        "heatmapLayout",
        "servicesTitle",
        "servicesDesc",
        "services",
      ] as const) {
        expect(http[key], key).toEqual(fixture[key]);
      }
    });
  }
});

/** A fixture member list as the backend holds it: one per symbol, A–Z. */
function members(rows: StockRow[], currency: string): StockRow[] {
  const seen = new Set<string>();
  return withoutUndefined(
    rows
      .filter((r) => !seen.has(r.symbol) && !!seen.add(r.symbol))
      .sort((a, b) => a.symbol.localeCompare(b.symbol))
      .map((r) => stockAsHttp(r, currency, new Set())),
  );
}

describe("Index pages (GET /market-indices/{id}/constituents)", () => {
  for (const [market, slug] of [
    ["th", "index-th-set50"],
    ["us", "index-us-s-p-500"],
  ] as const) {
    it(`${slug}: hero, tab strip and members`, async () => {
      const api = await signIn();
      const http = (await api.marketIndexPageEndpoint.fetch([slug]))!;
      const fixture = getMarketIndexPage(slug)!;
      const currency = MARKET_CATALOG[market].currency;

      expect(http.market).toBe(fixture.market);
      expect(indexCore(http.index)).toEqual(fixture.index);
      expect(http.indices.map(indexCore)).toEqual(fixture.indices);
      expect(http.description).toBe(fixture.description);
      expect(http.updatedAt).toBe(fixture.updatedAt);
      expect(withoutUndefined(http.stocks)).toEqual(members(INDEX_MEMBERS[market], currency));
      expect(http.totalCount).toBe(http.stocks.length);
      expect(http.members).toEqual({ kind: "index", id: slug, nextCursor: null });

      const gain = await api.fetchMemberPage({ kind: "index", id: slug }, "-changePct", null);
      const pcts = gain.rows.map((r) => Number(r.changePercent.replace(/[%,+]/g, "")));
      expect(pcts).toEqual([...pcts].sort((a, b) => b - a));
    });
  }

  it("a slug that is not an index is not looked up", async () => {
    const api = await signIn();
    expect(await api.marketIndexPageEndpoint.fetch(["BBL"])).toBeNull();
    expect(requested).toEqual([]);
    expect(await api.marketIndexPageEndpoint.fetch(["index-th-nope"])).toBeNull();
  });
});

describe("Sector pages (GET /market-sectors/{id}/constituents)", () => {
  for (const [market, slug] of [
    ["th", "resources"],
    ["th", "agro-food"],
    ["us", "us-energy"],
    ["us", "us-real-estate"],
  ] as const) {
    it(`${slug}: hero, tab strip and members`, async () => {
      const api = await signIn();
      const http = (await api.industrySectorPageEndpoint.fetch([slug]))!;
      const fixture = getIndustrySectorPage(slug)!;
      const currency = MARKET_CATALOG[market].currency;

      expect(http.market).toBe(fixture.market);
      expect(sectorCore(http.sector)).toEqual(sectorCore(fixture.sector));
      expect(http.sectors.map(sectorCore)).toEqual(fixture.sectors.map(sectorCore));
      // The fixture borrows another sector's text for a sector it has none for.
      const own = (market === "us" ? US_SECTOR_DESCRIPTIONS : SET_SECTOR_DESCRIPTIONS)[
        http.sector.id
      ];
      expect(http.description).toBe(own ?? "");
      if (own) expect(http.description).toBe(fixture.description);
      expect(http.updatedAt).toBe(market === "us" ? "29 Apr 2025 - 16:00" : fixture.updatedAt);
      const source = market === "us" ? US_SECTOR_STOCKS : RESOURCES_STOCKS;
      expect(withoutUndefined(http.stocks)).toEqual(members(source, currency));
      expect(http.totalCount).toBe(http.stocks.length);
    });
  }

  it("a ticker is not a sector, and its board is not read", async () => {
    const api = await signIn();
    expect(await api.industrySectorPageEndpoint.fetch(["BBL"])).toBeNull();
    expect(requested).toEqual(["/api/v1/market-sectors/BBL/constituents"]);
  });
});

describe("DR and ETF pages (GET /depositary-receipts, /etfs)", () => {
  it("every DR / ETF once, with the real count", async () => {
    const api = await signIn();
    const seen = new Set<string>();
    const unique = STOCK_CROSS_SELL_DETAIL_ROWS.filter(
      (r) => !seen.has(r.symbol) && !!seen.add(r.symbol),
    );
    for (const kind of ["dr", "etf"] as const) {
      const http = await api.listedProductsEndpoint.fetch([kind, "", ""]);
      expect(withoutUndefined(http.rows)).toEqual(
        withoutUndefined(unique.map((r) => crossAsHttp(r, "THB"))),
      );
      expect(http.total).toBe(unique.length);
      expect(http.updatedAt).toBe(MARKET_LATEST_UPDATE);
      // The filter's choices: every issuer and country the market has.
      expect(http.options).toEqual({
        issuers: [{ id: "yuanta", label: "Yuanta", icon: "/brand/yuanta-icon-logo.svg" }],
        countries: ["SG", "TW", "US", "VN"].map(countryFilterOption),
      });
    }
  });

  it("filters by several issuers and countries the way mock mode does", async () => {
    const mock = await mockApi();
    const api = await signIn();
    const symbols = (rows: { symbol: string }[]) => [...new Set(rows.map((r) => r.symbol))];
    const cases: [issuers: string, countries: string][] = [
      ["", "US"],
      ["", "TW,VN"],
      ["yuanta", "JP,SG"],
      ["ktb,bls", ""],
      ["yuanta,ktb", "CN"],
    ];
    for (const kind of ["dr", "etf"] as const) {
      for (const [issuers, countries] of cases) {
        const want = mock.listedProductsEndpoint.peek([kind, issuers, countries])!;
        const got = await api.listedProductsEndpoint.fetch([kind, issuers, countries]);
        const label = `${kind} ${issuers}|${countries}`;
        // The fixture repeats cards; the backend lists each once.
        expect(symbols(got.rows), label).toEqual(symbols(want.rows));
        expect(got.total, label).toBe(symbols(want.rows).length);
        expect(requested.at(-1), label).toBe(
          `/api/v1/${kind === "dr" ? "depositary-receipts" : "etfs"}`,
        );
      }
    }
  });
});
