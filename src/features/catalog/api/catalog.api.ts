/**
 * Product Catalog reads.
 *
 * Endpoints without an `http` implementation still answer from the catalog
 * fixtures in http mode; structured products (`structured-products.api`), Top Idea
 * and Investment Solution (`top-ideas.api`) and bonds (`bonds.api`) are wired. The lookup helpers
 * they wrap (`findProductById`, `getGlobalBondIssuer`, …) are what a per-id
 * endpoint replaces — see docs/api-by-page.md.
 */

import { defineEndpoint } from "@/lib/api/endpoint";
import { MUTUAL_FUND_CATALOG } from "@/features/catalog/mutual-fund/lib/mutual-fund-data";
import {
  getStockTabNotice,
  type StockNoticeTab,
} from "@/features/catalog/stock/lib/stock-product-detail-data";
import {
  STOCK_CROSS_SELL_DETAIL,
  type StockCrossSellKind,
} from "@/features/catalog/stock/lib/stock-data";

// ── Top ideas & structured products ──────────────────────────────────────────

// Top Idea and Investment Solution are wired to the BFF — see the module.
export {
  investmentSolutionEndpoint,
  investmentSolutionsEndpoint,
  topIdeaEndpoint,
  topIdeasEndpoint,
  type InvestmentSolutionPage,
  type TopIdeaPage,
} from "./top-ideas.api";

// Structured products (Global and Thai) are wired to the BFF — see the module.
export {
  structuredProductEndpoint,
  structuredProductsEndpoint,
  structuredShelfEndpoint,
  thaiStructuredProductEndpoint,
  thaiStructuredProductsEndpoint,
  type StructuredProductListing,
} from "./structured-products.api";

// ── Bonds ────────────────────────────────────────────────────────────────────

// Thai fixed income and global bonds are wired to the BFF — see the module.
export {
  fixedIncomeBondEndpoint,
  fixedIncomeBondsEndpoint,
  fixedIncomeCompanyEndpoint,
  fixedIncomeFilterCompaniesEndpoint,
  globalBondIssuerEndpoint,
  globalBondTopPicksEndpoint,
  overseasBondsEndpoint,
  recommendedIssuersEndpoint,
  type FixedIncomeCompanyPage,
  type GlobalBondIssuerPage,
  type GlobalBondListing,
} from "./bonds.api";

// ── Advisory ─────────────────────────────────────────────────────────────────

// Robo Advisory and Definit plans are wired to the BFF — see the module.
export { definitPlansEndpoint, roboAdvisoryPlansEndpoint } from "./advisory.api";

// ── Mutual funds ─────────────────────────────────────────────────────────────

export const mutualFundCatalogEndpoint = defineEndpoint("mutual-fund-catalog", {
  mock: () => MUTUAL_FUND_CATALOG,
});

// The MF insights list and the fund-insight article ids are wired to the BFF — see the module.
export {
  fundInsightStrategyIdsEndpoint,
  mutualFundInsightsEndpoint,
  type MutualFundInsightsPage,
} from "./fund-insights.api";

// ── Stock ────────────────────────────────────────────────────────────────────

// The Stock tab, index and sector pages and the DR / ETF lists are wired to the BFF — see the module.
export {
  industrySectorPageEndpoint,
  listedProductsEndpoint,
  marketCatalogEndpoint,
  marketIndexPageEndpoint,
  type ListedProductListing,
} from "./markets.api";

// One stock's Market Info (quote, order book, trades, chart) — see the module.
export { stockPriceSeriesEndpoint, stockProductDetailEndpoint } from "./securities.api";

/** The DR / ETF page's banner and filter choices — the portal's own layout, not data. */
export const stockCrossSellDetailEndpoint = defineEndpoint("stock-cross-sell-detail", {
  mock: (kind: StockCrossSellKind) => STOCK_CROSS_SELL_DETAIL[kind],
});

export const stockTabNoticeEndpoint = defineEndpoint("stock-tab-notice", {
  mock: (symbol: string, tab: StockNoticeTab) => getStockTabNotice(symbol, tab),
});

// Related Product and Company tabs — see the module.
export {
  companyCalendarStart,
  stockCompanyEventsEndpoint,
  stockRelatedProductsEndpoint,
} from "./stock-tabs.api";

// ── Recommended ──────────────────────────────────────────────────────────────

// Search and rankings are wired to the BFF — see the module.
export { productSearchEndpoint, productTrendingGroupsEndpoint } from "./search.api";
