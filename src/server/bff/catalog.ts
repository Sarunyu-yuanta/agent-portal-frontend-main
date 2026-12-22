import "server-only";
import type { Bff, Up } from "@/server/contract";
import type { UpstreamCall } from "./handler";
import { settle } from "./aggregate";
import { bookFill, lookups } from "./orders";

/**
 * Product Catalog — Upstream → BFF (docs/api/contracts/product-catalog.md).
 * Catalog reads pass the backend's shape through unchanged (decision log
 * 2026-12-14); only the aggregates (Top Idea, Investment Solution, issuer and
 * theme pages, rankings) build a view of their own.
 */

/** Copies only the query parameters the contract names, as the backend expects them. */
function pick(search: URLSearchParams, names: readonly string[]) {
  const query: Record<string, string> = {};
  for (const name of names) {
    // An array parameter (`ids`) may arrive as `ids=a,b` or `ids=a&ids=b`.
    const values = search.getAll(name);
    if (values.length > 0) query[name] = values.join(",");
  }
  return query;
}

const STRUCTURED_LIST_PARAMS = [
  "desk",
  "couponMin",
  "couponMax",
  "ids",
  "status",
  "limit",
  "offset",
  "topPick",
] as const;

/** `GET /catalog/structured-products` → `GET /v1/structured-products`. */
export function listStructuredProducts(upstream: UpstreamCall, search: URLSearchParams) {
  return upstream<Up<"StructuredProductPage">>({
    method: "GET",
    path: "/structured-products",
    query: pick(search, STRUCTURED_LIST_PARAMS),
  });
}

/** `GET /catalog/structured-products/{id}` → `GET /v1/structured-products/{id}`. */
export function getStructuredProduct(upstream: UpstreamCall, productId: string) {
  return upstream<Up<"StructuredProduct">>({
    method: "GET",
    path: `/structured-products/${encodeURIComponent(productId)}`,
  });
}

// ── Top Idea & Investment Solution ──────────────────────────────────────────

/** The backend's cap on `ids` in one call. */
const IDS_PER_CALL = 50;

/**
 * The rows of a backend list for these ids, in the order asked — one call per
 * 50 ids, the backend's cap. No ids, no call.
 */
export async function byIds<T>(
  upstream: UpstreamCall,
  path: string,
  ids: readonly string[],
  query: Record<string, string> = {},
): Promise<T[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += IDS_PER_CALL) chunks.push(ids.slice(i, i + IDS_PER_CALL));
  const pages = await Promise.all(
    chunks.map((chunk) =>
      upstream<{ data: T[] }>({
        method: "GET",
        path,
        query: { ...query, ids: chunk.join(","), limit: String(IDS_PER_CALL) },
      }),
    ),
  );
  return pages.flatMap((page) => page.data);
}

/** The structured products behind an idea or a package, in the order it lists them. */
const productsByIds = (upstream: UpstreamCall, ids: readonly string[]) =>
  byIds<Up<"StructuredProduct">>(upstream, "/structured-products", ids);

/** `GET /catalog/top-ideas` → `GET /v1/top-ideas`. */
export function listTopIdeas(upstream: UpstreamCall) {
  return upstream<Up<"TopIdeaList">>({ method: "GET", path: "/top-ideas" });
}

/**
 * `GET /catalog/top-ideas/{id}` — the idea (its 404 is the page's), then its
 * products; a failed product call leaves the idea standing, listed in
 * `unavailable`.
 */
export async function getTopIdeaView(upstream: UpstreamCall, ideaId: string) {
  const idea = await upstream<Up<"TopIdea">>({
    method: "GET",
    path: `/top-ideas/${encodeURIComponent(ideaId)}`,
  });
  const { values, unavailable } = await settle({
    products: productsByIds(upstream, idea.productIds),
  });
  return { idea, products: values.products ?? [], unavailable };
}

/** `GET /catalog/investment-solutions` → `GET /v1/investment-solutions`. */
export function listInvestmentSolutions(upstream: UpstreamCall) {
  return upstream<Up<"InvestmentSolutionList">>({ method: "GET", path: "/investment-solutions" });
}

/** `GET /catalog/investment-solutions/{id}` — as {@link getTopIdeaView}. */
export async function getInvestmentSolutionView(upstream: UpstreamCall, solutionId: string) {
  const solution = await upstream<Up<"InvestmentSolution">>({
    method: "GET",
    path: `/investment-solutions/${encodeURIComponent(solutionId)}`,
  });
  const { values, unavailable } = await settle({
    products: productsByIds(upstream, solution.productIds),
  });
  return { solution, products: values.products ?? [], unavailable };
}

// ── Bonds ────────────────────────────────────────────────────────────────────

const FIXED_INCOME_LIST_PARAMS = [
  "market",
  "issuerId",
  "status",
  "offerType",
  "riskLevel",
  "couponBand",
  "limit",
  "offset",
] as const;

const GLOBAL_BOND_LIST_PARAMS = [
  "issuerId",
  "topPick",
  "q",
  "couponMin",
  "couponMax",
  "yieldMin",
  "yieldMax",
  "maturityFrom",
  "maturityTo",
  "durationMin",
  "durationMax",
  "limit",
  "offset",
] as const;

/** The backend's largest page — what an aggregate asks for to get a whole list in one call. */
const MAX_PAGE = "200";

/** `GET /catalog/fixed-income-bonds` → `GET /v1/fixed-income-bonds`. */
export function listFixedIncomeBonds(upstream: UpstreamCall, search: URLSearchParams) {
  return upstream<Up<"FixedIncomeBondPage">>({
    method: "GET",
    path: "/fixed-income-bonds",
    query: pick(search, FIXED_INCOME_LIST_PARAMS),
  });
}

/** `GET /catalog/fixed-income-bonds/{id}` → `GET /v1/fixed-income-bonds/{id}`. */
export function getFixedIncomeBond(upstream: UpstreamCall, bondId: string) {
  return upstream<Up<"FixedIncomeBond">>({
    method: "GET",
    path: `/fixed-income-bonds/${encodeURIComponent(bondId)}`,
  });
}

/** `GET /catalog/fixed-income-issuers` → `GET /v1/fixed-income-issuers`. */
export function listFixedIncomeIssuers(upstream: UpstreamCall) {
  return upstream<Up<"FixedIncomeIssuerList">>({ method: "GET", path: "/fixed-income-issuers" });
}

/**
 * `GET /catalog/fixed-income-issuers/{id}` — the company (its 404 is the
 * page's), then its bonds on each market; a failed list is named in
 * `unavailable` and the page keeps the other.
 */
export async function getFixedIncomeIssuerView(upstream: UpstreamCall, issuerId: string) {
  const issuer = await upstream<Up<"FixedIncomeIssuer">>({
    method: "GET",
    path: `/fixed-income-issuers/${encodeURIComponent(issuerId)}`,
  });
  const market = (m: "PRIMARY" | "SECONDARY") =>
    upstream<Up<"FixedIncomeBondPage">>({
      method: "GET",
      path: "/fixed-income-bonds",
      query: { issuerId: issuer.issuerId, market: m, status: "ALL", limit: MAX_PAGE },
    }).then((page) => page.data);
  const { values, unavailable } = await settle({
    primaryBonds: market("PRIMARY"),
    secondaryBonds: market("SECONDARY"),
  });
  return {
    issuer,
    primaryBonds: values.primaryBonds ?? [],
    secondaryBonds: values.secondaryBonds ?? [],
    unavailable,
  };
}

/** `GET /catalog/global-bonds` → `GET /v1/global-bonds`. */
export function listGlobalBonds(upstream: UpstreamCall, search: URLSearchParams) {
  return upstream<Up<"GlobalBondPage">>({
    method: "GET",
    path: "/global-bonds",
    query: pick(search, GLOBAL_BOND_LIST_PARAMS),
  });
}

/** `GET /catalog/global-bond-issuers` → `GET /v1/global-bond-issuers`. */
export function listGlobalBondIssuers(upstream: UpstreamCall, search: URLSearchParams) {
  return upstream<Up<"GlobalBondIssuerList">>({
    method: "GET",
    path: "/global-bond-issuers",
    query: pick(search, ["recommended"]),
  });
}

/**
 * `GET /catalog/global-bond-issuers/{id}` — the issuer (its 404 is the
 * page's), its bonds, and the recommended issuers under them.
 */
export async function getGlobalBondIssuerView(upstream: UpstreamCall, issuerId: string) {
  const issuer = await upstream<Up<"GlobalBondIssuer">>({
    method: "GET",
    path: `/global-bond-issuers/${encodeURIComponent(issuerId)}`,
  });
  const { values, unavailable } = await settle({
    bonds: upstream<Up<"GlobalBondPage">>({
      method: "GET",
      path: "/global-bonds",
      query: { issuerId: issuer.issuerId, limit: MAX_PAGE },
    }).then((page) => page.data),
    recommendedIssuers: upstream<Up<"GlobalBondIssuerList">>({
      method: "GET",
      path: "/global-bond-issuers",
      query: { recommended: "true" },
    }).then((list) => list.data),
  });
  return {
    issuer,
    bonds: values.bonds ?? [],
    recommendedIssuers: values.recommendedIssuers ?? [],
    unavailable,
  };
}

// ── Mutual funds ─────────────────────────────────────────────────────────────

const FUND_LIST_PARAMS = [
  "q",
  "ids",
  "category",
  "taxSavingType",
  "dividendPolicy",
  "investmentStyle",
  "amcId",
  "riskLevel",
  "tag",
  "sort",
  "limit",
  "cursor",
] as const;

/** `GET /catalog/funds` → `GET /v1/funds`. */
export function listFunds(upstream: UpstreamCall, search: URLSearchParams) {
  return upstream<Up<"FundPage">>({
    method: "GET",
    path: "/funds",
    query: pick(search, FUND_LIST_PARAMS),
  });
}

/** `GET /catalog/funds/{id}` → `GET /v1/funds/{id}`. */
export function getFund(upstream: UpstreamCall, fundId: string) {
  return upstream<Up<"FundDetail">>({
    method: "GET",
    path: `/funds/${encodeURIComponent(fundId)}`,
  });
}

/** `GET /catalog/funds/{id}/nav-history` → `GET /v1/funds/{id}/nav-history`. */
export function getFundNavHistory(upstream: UpstreamCall, fundId: string, search: URLSearchParams) {
  return upstream<Up<"NavHistory">>({
    method: "GET",
    path: `/funds/${encodeURIComponent(fundId)}/nav-history`,
    query: pick(search, ["from"]),
  });
}

/** `GET /catalog/fund-themes` → `GET /v1/fund-themes`. */
export function listFundThemes(upstream: UpstreamCall) {
  return upstream<Up<"FundThemeList">>({ method: "GET", path: "/fund-themes" });
}

/**
 * `GET /catalog/fund-themes/{id}` — the theme (its 404 is the page's), then
 * its funds in the theme's order, 50 ids per call; failed funds are named in
 * `unavailable` and the page keeps the theme.
 */
export async function getFundThemeView(upstream: UpstreamCall, themeId: string) {
  const theme = await upstream<Up<"FundTheme">>({
    method: "GET",
    path: `/fund-themes/${encodeURIComponent(themeId)}`,
  });
  const { values, unavailable } = await settle({
    funds: byIds<Up<"FundSummary">>(upstream, "/funds", theme.fundIds),
  });
  return { theme, funds: values.funds ?? [], unavailable };
}

/** `GET /catalog/fund-filter-options` → `GET /v1/fund-filter-options`. */
export function getFundFilterOptions(upstream: UpstreamCall) {
  return upstream<Up<"FundFilterOptions">>({ method: "GET", path: "/fund-filter-options" });
}

/** `GET /catalog/tax-saving-rules` → `GET /v1/tax-saving-rules`. */
export function listTaxSavingRules(upstream: UpstreamCall, search: URLSearchParams) {
  return upstream<Up<"TaxSavingRuleList">>({
    method: "GET",
    path: "/tax-saving-rules",
    query: pick(search, ["taxYear"]),
  });
}

// ── Search & rankings ───────────────────────────────────────────────────────

/** `GET /catalog/product-search` → `GET /v1/product-search` (passed through). */
export function searchProducts(upstream: UpstreamCall, search: URLSearchParams) {
  return upstream<Up<"SearchResultList">>({
    method: "GET",
    path: "/product-search",
    query: pick(search, ["q", "category"]),
  });
}

type RankingItemView = Bff<"RankingGroupView">["items"][number];

/** A book's progress for the fill bar — the same figure as the order cards' `BookFill`. */
function bookingFill(book: Up<"OrderBook">): Bff<"BookingFill"> {
  const { amount, target } = bookFill(book);
  return {
    booked: amount,
    target,
    currency: book.currency,
    pct: target > 0 ? Math.round((amount / target) * 10000) / 100 : 0,
  };
}

/**
 * `GET /catalog/product-rankings` — the backend's rankings, with each FILL
 * group's rows given their book's fill (`/v1/order-books`). A row whose book no
 * longer takes bookings is dropped; the rest are re-ranked by the amount
 * booked, in THB (`/v1/fx-rates`) so baht and dollar books compare. A row with
 * no book stays, last: unknown is not closed.
 *
 * When the books cannot be read the rows keep the backend's order with no
 * fill, and `unavailable` says so; without the rate they rank by percent.
 */
export async function listProductRankings(upstream: UpstreamCall, search: URLSearchParams) {
  const list = await upstream<Up<"RankingGroupList">>({
    method: "GET",
    path: "/product-rankings",
    query: pick(search, ["category"]),
  });
  const needsBooks = list.data.some(
    (g) => g.measure === "FILL" && g.items.some((item) => item.productId),
  );
  const side = needsBooks
    ? await settle({
        orderBooks: lookups(upstream).books(),
        fxRate: upstream<Up<"FxRate">>({
          method: "GET",
          path: "/fx-rates",
          query: { pair: "USDTHB" },
        }),
      })
    : { values: { orderBooks: undefined, fxRate: undefined }, unavailable: [] };
  const books = side.values.orderBooks;
  const usdThb = side.values.fxRate ? Number(side.values.fxRate.rate) : null;

  const data: Bff<"RankingGroupView">[] = list.data.map((group) => {
    if (group.measure !== "FILL" || !books) {
      return { ...group, items: group.items.map((item) => ({ ...item, fill: null })) };
    }
    const rows = group.items.flatMap((item) => {
      const book = item.productId ? books.get(item.productId) : undefined;
      if (book && book.status !== "OPEN") return [];
      return [{ item, fill: book ? bookingFill(book) : null }];
    });
    const weight = ({ fill }: (typeof rows)[number]) => {
      if (!fill) return -1;
      if (usdThb === null) return fill.pct;
      return fill.booked * (fill.currency === "USD" ? usdThb : 1);
    };
    const items: RankingItemView[] = [...rows]
      .sort((a, b) => weight(b) - weight(a))
      .map(({ item, fill }, i) => ({ ...item, rank: i + 1, fill }));
    return { ...group, items };
  });
  return { data, unavailable: side.unavailable };
}

// ── Market data (Stock tab) ─────────────────────────────────────────────────
// All passed through unchanged; the paths drop the `/catalog` prefix
// (`/api/v1/markets/…`, `/api/v1/market-indices/…`, …) as the BFF contract does.

/** `GET /markets/{market}/overview` → `GET /v1/markets/{market}/overview`. */
export function getMarketOverview(upstream: UpstreamCall, market: string) {
  return upstream<Up<"MarketOverview">>({
    method: "GET",
    path: `/markets/${encodeURIComponent(market)}/overview`,
  });
}

const CONSTITUENT_PARAMS = ["sort", "limit", "cursor"] as const;

/** `GET /market-indices/{id}/constituents` → `GET /v1/market-indices/{id}/constituents`. */
export function listIndexConstituents(
  upstream: UpstreamCall,
  indexId: string,
  search: URLSearchParams,
) {
  return upstream<Up<"ConstituentPage">>({
    method: "GET",
    path: `/market-indices/${encodeURIComponent(indexId)}/constituents`,
    query: pick(search, CONSTITUENT_PARAMS),
  });
}

/** `GET /market-sectors/{id}/constituents` → `GET /v1/market-sectors/{id}/constituents`. */
export function listSectorConstituents(
  upstream: UpstreamCall,
  sectorId: string,
  search: URLSearchParams,
) {
  return upstream<Up<"ConstituentPage">>({
    method: "GET",
    path: `/market-sectors/${encodeURIComponent(sectorId)}/constituents`,
    query: pick(search, CONSTITUENT_PARAMS),
  });
}

const LISTED_PRODUCT_PARAMS = ["issuerId", "country", "limit", "cursor"] as const;

/** `GET /depositary-receipts` and `GET /etfs` → the same paths under `/v1`. */
export function listListedProducts(
  upstream: UpstreamCall,
  kind: "depositary-receipts" | "etfs",
  search: URLSearchParams,
) {
  return upstream<Up<"ListedProductPage">>({
    method: "GET",
    path: `/${kind}`,
    query: pick(search, LISTED_PRODUCT_PARAMS),
  });
}

// ── One stock (Market Info) ─────────────────────────────────────────────────

const securityPath = (symbol: string) => `/securities/${encodeURIComponent(symbol)}`;

/** `GET /securities/{symbol}` → `GET /v1/securities/{symbol}`. */
export function getSecurity(upstream: UpstreamCall, symbol: string) {
  return upstream<Up<"SecurityDetail">>({ method: "GET", path: securityPath(symbol) });
}

/** `GET /securities/{symbol}/depth` → `GET /v1/securities/{symbol}/depth`. */
export function getSecurityDepth(upstream: UpstreamCall, symbol: string) {
  return upstream<Up<"MarketDepth">>({ method: "GET", path: `${securityPath(symbol)}/depth` });
}

/** `GET /securities/{symbol}/price-series` → `GET /v1/securities/{symbol}/price-series`. */
export function getSecurityPriceSeries(
  upstream: UpstreamCall,
  symbol: string,
  search: URLSearchParams,
) {
  return upstream<Up<"PriceSeries">>({
    method: "GET",
    path: `${securityPath(symbol)}/price-series`,
    query: pick(search, ["range"]),
  });
}

/**
 * `GET /securities/{symbol}/related-products` — the list (its 404 is the
 * tab's), then the cards behind its ids, each category on its own so a
 * failed one is named in `unavailable` and the others still show.
 */
export async function getSecurityRelatedProducts(upstream: UpstreamCall, symbol: string) {
  const related = await upstream<Up<"RelatedProducts">>({
    method: "GET",
    path: `/securities/${encodeURIComponent(symbol)}/related-products`,
  });
  const { values, unavailable } = await settle({
    // A related card is shown whatever its book's state, as the list names it.
    structuredProducts: byIds<Up<"StructuredProduct">>(
      upstream,
      "/structured-products",
      related.structuredProductIds,
      { status: "ALL" },
    ),
    fixedIncomeBonds: byIds<Up<"FixedIncomeBond">>(
      upstream,
      "/fixed-income-bonds",
      related.fixedIncomeBondIds,
      { status: "ALL" },
    ),
    globalBonds: byIds<Up<"GlobalBond">>(upstream, "/global-bonds", related.globalBondIds),
    funds: byIds<Up<"FundSummary">>(upstream, "/funds", related.fundIds),
  });
  return {
    symbol: related.symbol,
    drs: related.drs,
    futures: related.futures,
    structuredProducts: values.structuredProducts ?? [],
    fixedIncomeBonds: values.fixedIncomeBonds ?? [],
    globalBonds: values.globalBonds ?? [],
    funds: values.funds ?? [],
    asOf: related.asOf,
    unavailable,
  };
}

/** `GET /securities/{symbol}/corporate-actions` → the same path under `/v1`. */
export function listSecurityCorporateActions(
  upstream: UpstreamCall,
  symbol: string,
  search: URLSearchParams,
) {
  return upstream<Up<"CorporateActionList">>({
    method: "GET",
    path: `/securities/${encodeURIComponent(symbol)}/corporate-actions`,
    query: pick(search, ["from", "to"]),
  });
}

// ── Advisory ─────────────────────────────────────────────────────────────────

/** `GET /advisory-plans` → `GET /v1/advisory-plans`, passed through unchanged. */
export function listAdvisoryPlans(upstream: UpstreamCall, search: URLSearchParams) {
  return upstream<Up<"AdvisoryPlanList">>({
    method: "GET",
    path: "/advisory-plans",
    query: pick(search, ["type", "clientId"]),
  });
}
