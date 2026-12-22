/**
 * Insights (BFF contract): House View editions and the analyst directory passed
 * through, and the article page (`getStrategyView`) aggregated — the article is
 * the part the page cannot do without; analysts, related products and the
 * edition's other strategies are named in `unavailable` when they fail.
 */

import "server-only";
import type { Bff, Up } from "@/server/contract";
import { settle } from "./aggregate";
import { byIds } from "./catalog";
import type { UpstreamCall } from "./handler";

/** `GET /api/v1/insights/house-view-editions?period=&category=&limit=`. */
export function listHouseViewEditions(upstream: UpstreamCall, search: URLSearchParams) {
  const query: Record<string, string> = {};
  for (const key of ["period", "category", "limit"]) {
    const value = search.get(key);
    if (value) query[key] = value;
  }
  return upstream<Up<"HouseViewEditionList">>({
    method: "GET",
    path: "/house-view-editions",
    query,
  });
}

/** `GET /api/v1/insights/analysts`. */
/** The named query parameters that are set, for passing on unchanged. */
function pick(search: URLSearchParams, keys: string[]): Record<string, string> {
  const query: Record<string, string> = {};
  for (const key of keys) {
    const value = search.get(key);
    if (value) query[key] = value;
  }
  return query;
}

export function listResearchCategories(upstream: UpstreamCall) {
  return upstream<Up<"ResearchCategoryList">>({ method: "GET", path: "/research-categories" });
}

export function listResearchReports(upstream: UpstreamCall, search: URLSearchParams) {
  return upstream<Up<"ResearchReportPage">>({
    method: "GET",
    path: "/research-reports",
    query: pick(search, ["categoryId", "q", "date", "symbol", "limit", "cursor"]),
  });
}

export function listFundInsights(upstream: UpstreamCall, search: URLSearchParams) {
  return upstream<Up<"FundInsightPage">>({
    method: "GET",
    path: "/fund-insights",
    query: pick(search, ["limit", "offset"]),
  });
}

export function listAnalysts(upstream: UpstreamCall) {
  return upstream<Up<"AnalystList">>({ method: "GET", path: "/analysts" });
}

type RelatedProducts = Bff<"StrategyView">["relatedProducts"];

/** The article's `ProductRef`s as cards, per kind, in the order it lists them; a ref the catalog lacks is dropped. */
async function relatedProductsOf(
  upstream: UpstreamCall,
  refs: Up<"ProductRef">[],
): Promise<RelatedProducts> {
  const ids = (type: Up<"ProductRef">["type"]) =>
    refs.filter((r) => r.type === type).map((r) => r.id);
  const [structuredProducts, fixedIncomeBonds, globalBondIssuers, funds] = await Promise.all([
    byIds<Up<"StructuredProduct">>(upstream, "/structured-products", ids("STRUCTURED_PRODUCT")),
    byIds<Up<"FixedIncomeBond">>(upstream, "/fixed-income-bonds", ids("FIXED_INCOME_BOND")),
    // The issuer list has no `ids` filter: one call per issuer.
    Promise.all(
      ids("GLOBAL_BOND_ISSUER").map((id) =>
        upstream<Up<"GlobalBondIssuer">>({
          method: "GET",
          path: `/global-bond-issuers/${encodeURIComponent(id)}`,
        }),
      ),
    ),
    byIds<Up<"FundSummary">>(upstream, "/funds", ids("FUND")),
  ]);
  return { structuredProducts, fixedIncomeBonds, globalBondIssuers, funds };
}

/** `GET /api/v1/insights/strategies/{strategyId}`. */
export async function getStrategyView(
  upstream: UpstreamCall,
  strategyId: string,
): Promise<Bff<"StrategyView">> {
  const strategy = await upstream<Up<"StrategyDetail">>({
    method: "GET",
    path: `/house-view-strategies/${encodeURIComponent(strategyId)}`,
  });
  const { values, unavailable } = await settle({
    analysts: listAnalysts(upstream).then((list) => {
      const byId = new Map(list.data.map((a) => [a.id, a]));
      return strategy.analystIds.flatMap((id) => byId.get(id) ?? []);
    }),
    relatedProducts: relatedProductsOf(upstream, strategy.relatedProducts),
    samePeriod: upstream<Up<"HouseViewEdition">>({
      method: "GET",
      path: `/house-view-editions/${encodeURIComponent(strategy.editionId)}`,
    }),
  });
  const edition = values.samePeriod as Up<"HouseViewEdition"> | undefined;
  return {
    strategy,
    edition: edition
      ? {
          id: edition.id,
          period: edition.period,
          periodStart: edition.periodStart,
          periodEnd: edition.periodEnd,
          pdf: edition.pdf,
        }
      : null,
    analysts: (values.analysts as Up<"Analyst">[] | undefined) ?? [],
    relatedProducts: (values.relatedProducts as RelatedProducts | undefined) ?? {
      structuredProducts: [],
      fixedIncomeBonds: [],
      globalBondIssuers: [],
      funds: [],
    },
    samePeriod: edition?.strategies.filter((s) => s.id !== strategy.id) ?? [],
    unavailable,
  };
}
