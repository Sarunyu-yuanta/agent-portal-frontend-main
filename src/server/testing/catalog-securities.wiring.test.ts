// @vitest-environment node
/**
 * One stock's Market Info, http mode: the quote, Advance sheet, order book,
 * Time & Sales, volume analysis and chart, read through the BFF routes and
 * the mock backend, against what mock mode shows from the fixture.
 *
 * Where the http value follows the contract rather than the fixture (decision
 * log 2026-12-18, Catalog round 6b) the difference is applied to the http
 * value by name in `asFixture` below — every other field must match exactly:
 * - the Advance sheet's volume / value / market cap are the quote's figures (one field each)
 * - the 52-week meter spans week52Low–week52High, its day mark is the day's low–high
 * - best bid / offer are the first level of each side; level bars are volume ÷ the largest level
 * - a trade's price is green at or above the previous close, its volume green for a buyer-initiated trade
 */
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
import * as secRoute from "@/app/api/v1/securities/[symbol]/route";
import * as depthRoute from "@/app/api/v1/securities/[symbol]/depth/route";
import * as seriesRoute from "@/app/api/v1/securities/[symbol]/price-series/route";
import {
  getStockProductDetail,
  getStockQuoteHistory,
  STOCK_CHART_RANGES,
  type StockProductDetail,
} from "@/features/catalog/stock/lib/stock-product-detail-data";

let cookie = "";
let requested: string[] = [];
const none = { params: Promise.resolve({}) };

type Route = {
  GET: (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
};
const ROUTES: [RegExp, Route, string?][] = [
  [/^\/api\/v1\/securities\/([^/]+)$/, secRoute as Route, "symbol"],
  [/^\/api\/v1\/securities\/([^/]+)\/depth$/, depthRoute as Route, "symbol"],
  [/^\/api\/v1\/securities\/([^/]+)\/price-series$/, seriesRoute as Route, "symbol"],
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
  return import("@/features/catalog/api/securities.api");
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

/** The fixture's view with the logged differences taken from http. */
function asFixture(http: StockProductDetail, fixture: StockProductDetail): StockProductDetail {
  const fromHttp = (key: string) => (s: { key: string; value: string }) =>
    s.key === key
      ? (http.advance.left.concat(http.advance.right).find((h) => h.key === key) ?? s)
      : s;
  const take = (stats: StockProductDetail["advance"]["left"]) =>
    stats.map(fromHttp("volume")).map(fromHttp("value")).map(fromHttp("mktCap"));
  return {
    ...fixture,
    bestBid: http.bestBid,
    bestOffer: http.bestOffer,
    bidLevels: fixture.bidLevels.map((l, i) => ({ ...l, barPct: http.bidLevels[i]!.barPct })),
    offerLevels: fixture.offerLevels.map((l, i) => ({ ...l, barPct: http.offerLevels[i]!.barPct })),
    trades: fixture.trades.map((t, i) => ({
      ...t,
      priceTone: http.trades[i]!.priceTone,
      volumeTone: http.trades[i]!.volumeTone,
    })),
    advance: {
      ...fixture.advance,
      rangeLow: http.advance.rangeLow,
      rangeHigh: http.advance.rangeHigh,
      dayMarkLow: http.advance.dayMarkLow,
      dayMarkHigh: http.advance.dayMarkHigh,
      dayBarLeftPct: http.advance.dayBarLeftPct,
      dayBarWidthPct: http.advance.dayBarWidthPct,
      left: take(fixture.advance.left),
      right: take(fixture.advance.right),
    },
  };
}

/** A Thai stock (the Figma sample), a Thai gainer, a US stock and a DR. */
const SYMBOLS = ["CPALL", "BBL", "AAPL", "TAIWAN19"];

describe("one stock's Market Info — http mode against the fixture", () => {
  it("shows the fixture's quote, book, trades and volume analysis", async () => {
    const api = await signIn();
    for (const symbol of SYMBOLS) {
      const http = await api.stockProductDetailEndpoint.fetch([symbol]);
      const fixture = getStockProductDetail(symbol)!;
      expect(http, symbol).not.toBeNull();
      expect(http, symbol).toEqual(asFixture(http!, fixture));
    }
    expect(requested).toEqual(
      SYMBOLS.flatMap((s) => [`/api/v1/securities/${s}`, `/api/v1/securities/${s}/depth`]),
    );
  });

  it("follows the contract where the fixture disagrees (logged)", async () => {
    const api = await signIn();
    const http = (await api.stockProductDetailEndpoint.fetch(["CPALL"]))!;
    const stat = (key: string) =>
      http.advance.left.concat(http.advance.right).find((s) => s.key === key)!.value;
    // One figure per field: the quote's.
    expect([stat("volume"), stat("value"), stat("mktCap")]).toEqual([
      http.volume,
      http.value,
      http.marketCap,
    ]);
    // The meter is the 52-week range; the day mark is the day's range on it.
    expect([http.advance.rangeLow, http.advance.rangeHigh]).toEqual([
      stat("week52Low"),
      stat("week52High"),
    ]);
    expect([http.advance.dayMarkLow, http.advance.dayMarkHigh]).toEqual([
      http.dayLow,
      http.dayHigh,
    ]);
    // Best bid / offer are the top of the book.
    expect(http.bestBid).toEqual({
      price: http.bidLevels[0]!.price,
      volume: http.bidLevels[0]!.volume,
    });
    expect(http.bestOffer).toEqual({
      price: http.offerLevels[0]!.price,
      volume: http.offerLevels[0]!.volume,
    });
    // Every fixture level has the same volume, so every bar is full.
    expect(new Set(http.bidLevels.concat(http.offerLevels).map((l) => l.barPct))).toEqual(
      new Set([100]),
    );
    // Trades under the 51.00 close are red; volume tone follows the side.
    for (const t of http.trades) {
      expect(t.priceTone).toBe(Number(t.price) >= 51 ? "up" : "down");
      expect(t.volumeTone).toBe(t.side === "Buy" ? "up" : "down");
    }
  });

  it("an unknown symbol and an index slug are not found", async () => {
    const api = await signIn();
    expect(await api.stockProductDetailEndpoint.fetch(["NOPE"])).toBeNull();
    requested = [];
    // `/stock/index-th-set` shares the route; an index never asks for a security.
    expect(await api.stockProductDetailEndpoint.fetch(["index-th-set"])).toBeNull();
    expect(requested).toEqual([]);
  });

  it("charts every range from the price series", async () => {
    const api = await signIn();
    const fixture = getStockProductDetail("CPALL")!;
    for (const range of STOCK_CHART_RANGES) {
      const http = await api.stockPriceSeriesEndpoint.fetch(["CPALL", range]);
      const mock = getStockQuoteHistory(fixture, range);
      expect(
        http.map((p) => p.t),
        range,
      ).toEqual(mock.map((p) => Math.floor(p.t / 1000) * 1000));
      expect(
        http.map((p) => p.price),
        range,
      ).toEqual(mock.map((p) => p.price));
    }
  });
});
