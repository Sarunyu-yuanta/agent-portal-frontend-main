"use client";

/**
 * Resource hooks for the Product Catalog screens.
 *
 * Each hook reads one endpoint from `../api/catalog.api` and returns a
 * `Resource<T>`; every screen already renders its skeleton against
 * `isLoading`. Connecting the backend is adding an `http` implementation to
 * the endpoint — nothing here or in the screens changes.
 */

import { useMemo } from "react";
import { useEndpoint } from "@/lib/api/endpoint";
import { useLocale } from "@/i18n/I18nProvider";
import type { Resource } from "@/lib/api/resource";
import { useOpenProducts } from "@/features/orders/hooks/use-order-books";
import type { TopIdea } from "@/features/catalog/top-idea/lib/top-idea-data";
import {
  ALL_STRUCTURED_PRODUCTS_LIMIT,
  type StructuredProduct,
} from "@/features/catalog/structured-product/lib/structured-product-data";
import type { ThaiStructuredProduct } from "@/features/catalog/structured-product/lib/thai-structured-data";
import type {
  GlobalBondRow,
  RecommendedIssuerRow,
} from "@/features/catalog/global-bond/lib/global-bond-data";
import type {
  FixedIncomeBond,
  FixedIncomeFilterCompany,
} from "@/features/catalog/fixed-income/lib/fixed-income-data";
import type { InvestmentSolution } from "@/features/catalog/robo-advisory/lib/investment-solution-data";
import type { RoboAdvisoryPlan } from "@/features/catalog/robo-advisory/lib/robo-advisory-plan-data";
import type { DefinitPlan } from "@/features/catalog/robo-advisory/lib/definit-plan-data";
import type {
  MutualFund,
  MutualFundCatalog,
  MutualFundDetail,
  MutualFundTheme,
  MutualFundThemeId,
  MobileFundGroupId,
  NavHistory,
  TaxSavingFundType,
} from "@/features/catalog/mutual-fund/lib/mutual-fund-data";
import type { MutualFundFilterState } from "@/features/catalog/mutual-fund/lib/mutual-fund-filter";
import {
  fundFilterOptionsEndpoint,
  fundNavHistoryEndpoint,
  mutualFundEndpoint,
  fundGroupEndpoint,
  fundGroupGridEndpoint,
  fundScreenerEndpoint,
  fundThemeEndpoint,
  fundThemesEndpoint,
  taxSavingFundsEndpoint,
  taxSavingRulesEndpoint,
  type FundFilterOptions,
  type FundList,
  type FundScope,
  type FundThemePage,
  type TaxSavingRule,
} from "@/features/catalog/api/funds.api";
import type { TrendingGroup } from "@/features/catalog/product-trending/lib/product-trending-data";
import type { MarketIndexPage } from "@/features/catalog/stock/lib/stock-index-data";
import type { IndustrySectorPage } from "@/features/catalog/stock/lib/stock-industry-sector-data";
import type {
  StockNoticeTab,
  StockProductDetail,
  QuotePoint,
  StockChartRange,
  StockRelatedProducts,
  StockTabNotice,
} from "@/features/catalog/stock/lib/stock-product-detail-data";
import type { StockCompanyEvents } from "@/features/catalog/stock/lib/stock-company-data";
import type {
  MarketCatalog,
  MarketId,
  StockCrossSellDetailConfig,
  StockCrossSellKind,
} from "@/features/catalog/stock/lib/stock-data";
import {
  definitPlansEndpoint,
  fixedIncomeBondEndpoint,
  fixedIncomeBondsEndpoint,
  fixedIncomeCompanyEndpoint,
  fixedIncomeFilterCompaniesEndpoint,
  globalBondIssuerEndpoint,
  globalBondTopPicksEndpoint,
  recommendedIssuersEndpoint,
  type FixedIncomeCompanyPage,
  type GlobalBondIssuerPage,
  type GlobalBondListing,
  industrySectorPageEndpoint,
  listedProductsEndpoint,
  type ListedProductListing,
  investmentSolutionEndpoint,
  investmentSolutionsEndpoint,
  type InvestmentSolutionPage,
  marketCatalogEndpoint,
  marketIndexPageEndpoint,
  mutualFundCatalogEndpoint,
  mutualFundInsightsEndpoint,
  fundInsightStrategyIdsEndpoint,
  type MutualFundInsightsPage,
  overseasBondsEndpoint,
  productTrendingGroupsEndpoint,
  roboAdvisoryPlansEndpoint,
  stockCompanyEventsEndpoint,
  stockCrossSellDetailEndpoint,
  stockPriceSeriesEndpoint,
  stockProductDetailEndpoint,
  stockRelatedProductsEndpoint,
  stockTabNoticeEndpoint,
  structuredProductEndpoint,
  structuredProductsEndpoint,
  structuredShelfEndpoint,
  type StructuredProductListing,
  thaiStructuredProductEndpoint,
  thaiStructuredProductsEndpoint,
  topIdeaEndpoint,
  topIdeasEndpoint,
  type TopIdeaPage,
} from "@/features/catalog/api/catalog.api";

// Stable empty fallbacks: a fresh `[]` per render would defeat memoization downstream.
const NO_ITEMS: never[] = [];
const NO_LISTING: StructuredProductListing = {
  products: [],
  total: 0,
  updatedAt: { long: "-", short: "-" },
};
const NO_BOND_LISTING: GlobalBondListing = { bonds: [], updatedAt: "-" };
const productId = (p: StructuredProduct) => p.id;

/** Keeps a resource's status but swaps its data. */
function withData<T, U>(resource: Resource<T>, data: U): Resource<U> {
  return { ...resource, data };
}

// ── Top ideas ─────────────────────────────────────────────────────────────────

/** The catalogue home's strip, or the "all Top Ideas" grid. */
export function useTopIdeas(shelf: "home" | "all"): Resource<TopIdea[]> {
  return useEndpoint(topIdeasEndpoint, [shelf], { fallback: NO_ITEMS });
}

/**
 * One idea's page — the idea and its products minus books that have closed;
 * `null` once loaded for an id that is no idea.
 */
export function useTopIdea(ideaId: string): Resource<TopIdeaPage | null> {
  const lang = useLocale();
  const resource = useEndpoint(topIdeaEndpoint, [ideaId, lang], { fallback: null });
  return useOpenPage(resource);
}

/** Keeps a page's record and drops the products whose books have closed. */
function useOpenPage<P extends { products: StructuredProduct[] }>(
  resource: Resource<P | null>,
): Resource<P | null> {
  const page = resource.data;
  const open = useOpenProducts(page?.products ?? NO_ITEMS, productId);
  const data = useMemo(() => (page ? { ...page, products: open } : null), [page, open]);
  return withData(resource, data);
}

// ── Structured products ───────────────────────────────────────────────────────

/** The shelf, minus books that have closed, capped at the listing size. */
/**
 * The "all products" page: the open products (cut to the page), and the
 * desk's count and stamp printed above them.
 */
export function useStructuredProducts(): Resource<StructuredProductListing> {
  const lang = useLocale();
  const resource = useEndpoint(structuredProductsEndpoint, [lang], { fallback: NO_LISTING });
  const open = useOpenProducts(resource.data.products, productId, ALL_STRUCTURED_PRODUCTS_LIMIT);
  const data = useMemo(() => ({ ...resource.data, products: open }), [resource.data, open]);
  return withData(resource, data);
}

/**
 * The catalogue's front shelf (Top pick, then the grid) minus closed books,
 * cut to `limit` — see `STRUCTURED_SHELF`.
 */
export function useStructuredShelf(limit?: number): Resource<StructuredProduct[]> {
  const lang = useLocale();
  const resource = useEndpoint(structuredShelfEndpoint, [lang], { fallback: NO_ITEMS });
  return withData(resource, useOpenProducts(resource.data, productId, limit));
}

export function useStructuredProduct(id: string): Resource<StructuredProduct | undefined> {
  const lang = useLocale();
  return useEndpoint(structuredProductEndpoint, [id, lang], { fallback: undefined });
}

export function useThaiStructuredProducts(): Resource<ThaiStructuredProduct[]> {
  return useEndpoint(thaiStructuredProductsEndpoint, [], { fallback: NO_ITEMS });
}

export function useThaiStructuredProduct(
  productId: string,
): Resource<ThaiStructuredProduct | null> {
  return useEndpoint(thaiStructuredProductEndpoint, [productId], { fallback: null });
}

// ── Bonds ─────────────────────────────────────────────────────────────────────

/** The "all overseas bonds" page: every bond, and the stamp above them. */
export function useOverseasBonds(): Resource<GlobalBondListing> {
  return useEndpoint(overseasBondsEndpoint, [], { fallback: NO_BOND_LISTING });
}

export function useGlobalBondTopPicks(): Resource<GlobalBondRow[]> {
  return useEndpoint(globalBondTopPicksEndpoint, [], { fallback: NO_ITEMS });
}

export function useRecommendedIssuers(): Resource<RecommendedIssuerRow[]> {
  return useEndpoint(recommendedIssuersEndpoint, [], { fallback: NO_ITEMS });
}

/** An issuer's page; `null` once loaded for an id that is no issuer. */
export function useGlobalBondIssuer(id: string): Resource<GlobalBondIssuerPage | null> {
  return useEndpoint(globalBondIssuerEndpoint, [id], { fallback: null });
}

export function useFixedIncomeBonds(): Resource<FixedIncomeBond[]> {
  const lang = useLocale();
  return useEndpoint(fixedIncomeBondsEndpoint, [lang], { fallback: NO_ITEMS });
}

export function useFixedIncomeBond(id: string): Resource<FixedIncomeBond | undefined> {
  const lang = useLocale();
  return useEndpoint(fixedIncomeBondEndpoint, [id, lang], { fallback: undefined });
}

export function useFixedIncomeFilterCompanies(): Resource<FixedIncomeFilterCompany[]> {
  return useEndpoint(fixedIncomeFilterCompaniesEndpoint, [], { fallback: NO_ITEMS });
}

const NO_COMPANY: FixedIncomeCompanyPage = {
  company: null,
  primaryBonds: NO_ITEMS,
  secondaryBonds: NO_ITEMS,
};

export function useFixedIncomeCompanyDetail(id: string): Resource<FixedIncomeCompanyPage> {
  const lang = useLocale();
  return useEndpoint(fixedIncomeCompanyEndpoint, [id, lang], { fallback: NO_COMPANY });
}

// ── The catalog tab as a whole ────────────────────────────────────────────────

/** Whether any dataset the catalog landing page shows is still loading. */
export function useProductCatalogLoading(): boolean {
  const products = useStructuredProducts();
  const shelf = useStructuredShelf();
  const bonds = useGlobalBondTopPicks();
  const issuers = useRecommendedIssuers();
  const topIdeas = useTopIdeas("home");
  const solutions = useInvestmentSolutions();
  const fixedIncome = useFixedIncomeBonds();
  const thai = useThaiStructuredProducts();
  const mutualFunds = useMutualFundCatalog();
  const fundThemes = useFundThemes();
  const fundGroup = useFundGroup("all");
  return [
    products,
    shelf,
    bonds,
    issuers,
    topIdeas,
    solutions,
    fixedIncome,
    thai,
    mutualFunds,
    fundThemes,
    fundGroup,
  ].some((r) => r.isLoading);
}

// ── Advisory ──────────────────────────────────────────────────────────────────

/** The catalogue home's package cards. */
export function useInvestmentSolutions(): Resource<InvestmentSolution[]> {
  const lang = useLocale();
  return useEndpoint(investmentSolutionsEndpoint, [lang], { fallback: NO_ITEMS });
}

/**
 * One package's page — the package and its products minus books that have
 * closed; `null` once loaded for an id that is no package.
 */
export function useInvestmentSolution(id: string): Resource<InvestmentSolutionPage | null> {
  const lang = useLocale();
  const resource = useEndpoint(investmentSolutionEndpoint, [id, lang], { fallback: null });
  return useOpenPage(resource);
}

/**
 * The plans, judged for the selected client (`null` before one is picked).
 * Picking another client keeps the cards up while their verdicts load.
 */
export function useRoboAdvisoryPlans(clientId: string | null): Resource<RoboAdvisoryPlan[]> {
  return useEndpoint(roboAdvisoryPlansEndpoint, [clientId], {
    fallback: NO_ITEMS,
    keepPrevious: true,
  });
}

export function useDefinitPlans(clientId: string | null): Resource<DefinitPlan[]> {
  return useEndpoint(definitPlansEndpoint, [clientId], { fallback: NO_ITEMS, keepPrevious: true });
}

// ── Mutual funds ──────────────────────────────────────────────────────────────

export function useMutualFundCatalog(): Resource<MutualFundCatalog | null> {
  return useEndpoint(mutualFundCatalogEndpoint, [], { fallback: null });
}

export function useMutualFund(id: string): Resource<MutualFundDetail | undefined> {
  const lang = useLocale();
  return useEndpoint(mutualFundEndpoint, [id, lang], { fallback: undefined });
}

/** A fund's NAV history for the detail chart; `undefined` when it has none. */
export function useFundNavHistory(id: string): Resource<NavHistory | undefined> {
  return useEndpoint(fundNavHistoryEndpoint, [id], { fallback: undefined });
}

export function useMutualFundInsights(page: number): Resource<MutualFundInsightsPage | null> {
  return useEndpoint(mutualFundInsightsEndpoint, [page], { fallback: null });
}

const NO_IDS: ReadonlySet<string> = new Set();

/** The House View articles that are fund insights. */
export function useFundInsightStrategyIds(): Resource<ReadonlySet<string>> {
  return useEndpoint(fundInsightStrategyIdsEndpoint, [], { fallback: NO_IDS });
}

/** The catalog tab's performers box for a tab (it shows the first three). */
export function useFundGroup(groupId: MobileFundGroupId): Resource<MutualFund[]> {
  return useEndpoint(fundGroupEndpoint, [groupId], { fallback: NO_ITEMS });
}

/** The top performers page's list for a tab, with its "as of" date. */
export function useFundGroupGrid(groupId: MobileFundGroupId): Resource<FundList> {
  const lang = useLocale();
  return useEndpoint(fundGroupGridEndpoint, [groupId, lang], { fallback: NO_FUND_LIST });
}

/** Every theme with its funds. */
export function useFundThemes(): Resource<MutualFundTheme[]> {
  return useEndpoint(fundThemesEndpoint, [], { fallback: NO_ITEMS });
}

/** One theme's page; `null` once loaded for an id that is no theme. */
export function useFundTheme(themeId: MutualFundThemeId): Resource<FundThemePage | null> {
  const lang = useLocale();
  return useEndpoint(fundThemeEndpoint, [themeId, lang], { fallback: null });
}

/** A screener list: every fund (or one tax type's) that passes the filter. */
export function useFundScreener(
  scope: FundScope,
  filter: MutualFundFilterState,
): Resource<MutualFund[]> {
  const filterKey = useMemo(() => JSON.stringify(filter), [filter]);
  return useEndpoint(fundScreenerEndpoint, [scope, filterKey], { fallback: NO_ITEMS });
}

/** The screener's category and AMC chips. */
export function useFundFilterOptions(): Resource<FundFilterOptions> {
  return useEndpoint(fundFilterOptionsEndpoint, [], { fallback: NO_FILTER_OPTIONS });
}

/** The tax planner's recommended funds for one type. */
export function useTaxSavingFunds(type: TaxSavingFundType): Resource<MutualFund[]> {
  return useEndpoint(taxSavingFundsEndpoint, [type], { fallback: NO_ITEMS });
}

/** Deduction caps per tax-saving type. */
export function useTaxSavingRules(): Resource<Partial<Record<TaxSavingFundType, TaxSavingRule>>> {
  return useEndpoint(taxSavingRulesEndpoint, [], { fallback: NO_RULES });
}

const NO_FUND_LIST: FundList = { funds: [], asOf: "" };
const NO_FILTER_OPTIONS: FundFilterOptions = { categories: [], amcs: [] };
const NO_RULES: Partial<Record<TaxSavingFundType, TaxSavingRule>> = {};

// ── Stock ─────────────────────────────────────────────────────────────────────

/** Market data tier (docs/api-by-page.md): every 30 seconds while the page is open. */
const MARKET_POLL_MS = 30_000;

export function useMarketCatalog(id: MarketId): Resource<MarketCatalog | null> {
  return useEndpoint(marketCatalogEndpoint, [id], { fallback: null, pollMs: MARKET_POLL_MS });
}

/** The index hero and first members; later members are read by the list itself. */
export function useMarketIndexPage(slug: string): Resource<MarketIndexPage | null> {
  return useEndpoint(marketIndexPageEndpoint, [slug], { fallback: null, pollMs: MARKET_POLL_MS });
}

export function useIndustrySectorPage(slug: string): Resource<IndustrySectorPage | null> {
  return useEndpoint(industrySectorPageEndpoint, [slug], {
    fallback: null,
    pollMs: MARKET_POLL_MS,
  });
}

const NO_LISTED: ListedProductListing = { rows: [], total: 0, updatedAt: "" };

/** Every DR or ETF, for the `/stock/dr` · `/stock/etf` card grid. */
/**
 * A DR / ETF page's cards for its filter. A new filter keeps the cards on
 * screen until its list arrives, rather than dropping back to the skeleton.
 */
export function useListedProducts(
  kind: StockCrossSellKind,
  issuerIds: readonly string[],
  countries: readonly string[],
): Resource<ListedProductListing> {
  return useEndpoint(listedProductsEndpoint, [kind, issuerIds.join(","), countries.join(",")], {
    fallback: NO_LISTED,
    pollMs: MARKET_POLL_MS,
    keepPrevious: true,
  });
}

/** The quote and the order book move with every trade (Tier "Poll 5 s"). */
const QUOTE_POLL_MS = 5_000;

export function useStockProductDetail(id: string): Resource<StockProductDetail | null> {
  return useEndpoint(stockProductDetailEndpoint, [id], {
    fallback: null,
    pollMs: QUOTE_POLL_MS,
  });
}

const NO_POINTS: QuotePoint[] = [];

/**
 * One chart range. The intraday line refreshes every minute; the longer ranges
 * change once a day. The old line stays up while another range loads.
 */
export function useStockPriceSeries(
  symbol: string,
  range: StockChartRange,
): Resource<QuotePoint[]> {
  return useEndpoint(stockPriceSeriesEndpoint, [symbol, range], {
    fallback: NO_POINTS,
    pollMs: range === "1D" ? 60_000 : undefined,
    keepPrevious: true,
  });
}

export function useStockCrossSellDetail(
  kind: StockCrossSellKind,
): Resource<StockCrossSellDetailConfig | null> {
  return useEndpoint(stockCrossSellDetailEndpoint, [kind], { fallback: null });
}

// ── Stock ticker detail tabs ──────────────────────────────────────────────────
// Market Info renders off `useStockProductDetail` (the page resource). Every
// other tab has its own resource, so a slow feed for one tab skeletons that
// tab's body only. Each takes the symbol as `string | null` because the ticker
// screen calls them all before its quote has resolved; `null` in, `null` out.

function useBySymbol<T>(resource: Resource<T | null>, symbol: string | null): Resource<T | null> {
  return useMemo(() => (symbol ? resource : withData(resource, null)), [resource, symbol]);
}

function useStockTabNotice(
  symbol: string | null,
  tab: StockNoticeTab,
): Resource<StockTabNotice | null> {
  const resource = useEndpoint(stockTabNoticeEndpoint, [symbol ?? "", tab], {
    fallback: null,
    enabled: symbol !== null,
  });
  return useBySymbol(resource, symbol);
}

/** Related Product tab — also decides whether that tab is offered. */
export function useStockRelatedProducts(
  symbol: string | null,
): Resource<StockRelatedProducts | null> {
  const lang = useLocale();
  const resource = useEndpoint(stockRelatedProductsEndpoint, [symbol ?? "", lang], {
    fallback: null,
    enabled: symbol !== null,
  });
  return useBySymbol(resource, symbol);
}

/**
 * Company tab: the corporate-action calendar (Company Events sub-tab), one
 * month at a time. The month on screen stays up while the next one loads.
 */
export function useStockCompanyInfo(
  symbol: string | null,
  month: Date,
): Resource<StockCompanyEvents | null> {
  const resource = useEndpoint(
    stockCompanyEventsEndpoint,
    [symbol ?? "", month.getFullYear(), month.getMonth()],
    { fallback: null, enabled: symbol !== null, keepPrevious: true },
  );
  return useBySymbol(resource, symbol);
}

export function useStockTechnical(symbol: string | null): Resource<StockTabNotice | null> {
  return useStockTabNotice(symbol, "Technical");
}

export function useStockNews(symbol: string | null): Resource<StockTabNotice | null> {
  return useStockTabNotice(symbol, "News");
}

// ── Recommended ───────────────────────────────────────────────────────────────

export function useProductTrendingGroups(): Resource<TrendingGroup[]> {
  return useEndpoint(productTrendingGroupsEndpoint, [], { fallback: NO_ITEMS });
}
