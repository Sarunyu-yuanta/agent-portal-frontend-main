/**
 * Mock backend — catalog search and rankings (`GET /v1/product-search`,
 * `GET /v1/product-rankings`; docs/api/openapi/upstream/paths/catalog.yaml).
 *
 * Search reads the same index the portal's search box filters in mock mode
 * (`PRODUCT_SEARCH_INDEX`); rankings read `PRODUCT_TRENDING_GROUPS`. Both are
 * turned into the contract's shape — a `ProductRef` instead of the product
 * object, numbers instead of "+18.4%", and a subtitle without figures.
 */

import type { Up } from "@/server/contract";
import {
  PRODUCT_SEARCH_INDEX,
  matchesProductQuery,
} from "@/features/catalog/lib/product-search-index";
import {
  getIssuerIdForBondRow,
  globalBondBookableId,
  GLOBAL_BOND_ISSUERS,
} from "@/features/catalog/global-bond/lib/global-bond-data";
import { fixedIncomeBookableId } from "@/features/catalog/fixed-income/lib/fixed-income-data";
import {
  PRODUCT_TRENDING_GROUPS,
  PRODUCT_TRENDING_UPDATED_STAMP,
  type TrendingItem,
  type TrendingTarget,
} from "@/features/catalog/product-trending/lib/product-trending-data";
import { requireAccessToken } from "./auth";
import { orderBookOut, productTerms } from "./orders-state";
import { ok, problem, type MockContext, type MockRoutes } from "./router";

type SearchCategory = Up<"SearchCategory">;
type RankingCategory = Up<"RankingCategory">;
type SearchItem = Exclude<(typeof PRODUCT_SEARCH_INDEX)[number], { kind: "ref" }>;

/** The fixture index (it never holds backend `ref` hits). */
const INDEX = PRODUCT_SEARCH_INDEX.filter((item): item is SearchItem => item.kind !== "ref");

const MAX_RESULTS = 20;
const SEARCH_CATEGORIES: SearchCategory[] = [
  "GLOBAL_STRUCTURED",
  "THAI_STRUCTURED",
  "FIXED_INCOME",
  "GLOBAL_BOND",
];

const SEARCH_CATEGORY: Record<SearchItem["kind"], SearchCategory> = {
  structured: "GLOBAL_STRUCTURED",
  "thai-structured": "THAI_STRUCTURED",
  "fixed-income": "FIXED_INCOME",
  "global-bond": "GLOBAL_BOND",
};

function invalidQuery(ctx: MockContext, field: string, message: string) {
  return problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
    errors: [{ field, code: "INVALID", message }],
  });
}

/**
 * A product is left out once its book has closed — not while its order is
 * only with the back office (the portal's `useClosedProductIds` rule).
 */
function isClosed(productId: string): boolean {
  const terms = productTerms(productId);
  if (!terms) return false;
  const book = orderBookOut(terms);
  return book.status === "CLOSED" && book.latestOrder?.status !== "PROCESSING";
}

/** The Orders id behind a hit, for the closed check. */
function bookableIdOf(item: SearchItem): string {
  switch (item.kind) {
    case "structured":
      return item.product.id;
    case "thai-structured":
      return item.product.productId;
    case "fixed-income":
      return fixedIncomeBookableId(item.bond);
    case "global-bond":
      return globalBondBookableId(item.bond);
  }
}

/**
 * The contract's two lines: `title` names the product (a basket's tickers, a
 * bond's code), `subtitle` says what kind of product it is or who issued it.
 */
function searchResult(item: SearchItem): Up<"SearchResult"> {
  const category = SEARCH_CATEGORY[item.kind];
  switch (item.kind) {
    case "structured":
      return {
        category,
        title: item.product.underlying,
        subtitle: item.product.productName,
        target: { type: "STRUCTURED_PRODUCT", id: item.product.id },
      };
    case "thai-structured":
      return {
        category,
        title: item.title,
        subtitle: item.subtitle,
        target: { type: "STRUCTURED_PRODUCT", id: item.product.productId },
      };
    case "fixed-income":
      return {
        category,
        title: item.title,
        subtitle: item.subtitle,
        target: { type: "FIXED_INCOME_BOND", id: item.bond.id },
      };
    case "global-bond": {
      const issuerId = getIssuerIdForBondRow(item.bond);
      return {
        category,
        title: item.title,
        subtitle: item.subtitle,
        target: issuerId
          ? { type: "GLOBAL_BOND_ISSUER", id: issuerId }
          : { type: "GLOBAL_BOND", id: item.bond.id },
      };
    }
  }
}

// ── Rankings ─────────────────────────────────────────────────────────────────

const RANKING_CATEGORY: Record<string, RankingCategory> = {
  stock: "STOCK",
  "mutual-fund": "MUTUAL_FUND",
  structured: "GLOBAL_STRUCTURED",
  "thai-structured": "THAI_STRUCTURED",
  "global-bond": "GLOBAL_BOND",
  "fixed-income": "FIXED_INCOME",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "30 Apr 2025 - 09:22" (Bangkok) → "2025-04-30T02:22:00Z" */
function rankingsAsOf(): string {
  const m = /^(\d{1,2}) (\w{3}) (\d{4}) - (\d{2}):(\d{2})$/.exec(PRODUCT_TRENDING_UPDATED_STAMP);
  if (!m) throw new Error(`Unreadable stamp: ${PRODUCT_TRENDING_UPDATED_STAMP}`);
  const utc = Date.UTC(
    Number(m[3]),
    MONTHS.indexOf(m[2]!),
    Number(m[1]),
    Number(m[4]) - 7,
    Number(m[5]),
  );
  return new Date(utc).toISOString().replace(".000Z", "Z");
}

function target(t: TrendingTarget): Up<"ProductRef"> {
  switch (t.kind) {
    case "stock":
      return { type: "SECURITY", id: t.symbol };
    case "mutual-fund":
      return { type: "FUND", id: t.fundId };
    case "fixed-income":
      return { type: "FIXED_INCOME_BOND", id: t.bond.id };
    case "thai-structured":
      return { type: "STRUCTURED_PRODUCT", id: t.product.productId };
    case "structured":
      return { type: "STRUCTURED_PRODUCT", id: t.product.id };
    case "global-bond":
      return { type: "GLOBAL_BOND_ISSUER", id: t.issuerId };
    case "ref":
      return t.ref;
  }
}

/**
 * The second line without the figures the portal's own rows add ("YTM 3.2%",
 * "Coupon 12%") — the contract's subtitle is plain text.
 */
function subtitle(item: TrendingItem): string {
  const t = item.target;
  switch (t.kind) {
    case "fixed-income":
      return t.bond.companyName;
    case "thai-structured":
      return `${t.product.theme} · ${t.product.product}`;
    case "structured":
      return t.product.productName;
    case "global-bond":
      return GLOBAL_BOND_ISSUERS[t.issuerId]?.title ?? item.title;
    default:
      return item.subtitle;
  }
}

/** "+18.4%" → 18.4 */
const changePct = (text: string) => Number(text.replace("%", ""));

function rankingItem(item: TrendingItem): Up<"RankingItem"> {
  return {
    rank: item.rank,
    target: target(item.target),
    title: item.title,
    subtitle: subtitle(item),
    sales:
      item.salesThb === undefined ? null : { amount: item.salesThb.toFixed(2), currency: "THB" },
    orderCount: item.orders ?? null,
    salesChangePct: item.changePct === undefined ? null : changePct(item.changePct),
    highlight: item.highlight,
    cioView: item.cioView,
    productId: item.bookableId ?? null,
  };
}

function rankingGroups(): Up<"RankingGroup">[] {
  const asOf = rankingsAsOf();
  return PRODUCT_TRENDING_GROUPS.flatMap((group) => {
    const category = RANKING_CATEGORY[group.id];
    if (!category) return [];
    return [
      {
        category,
        measure: group.measure === "fill" ? ("FILL" as const) : ("SALES" as const),
        items: group.items.map(rankingItem),
        asOf,
      },
    ];
  });
}

// ── Routes ───────────────────────────────────────────────────────────────────

export const catalogSearchRoutes: MockRoutes = {
  "GET /product-search": (ctx) => {
    requireAccessToken(ctx);
    const q = ctx.query?.q === undefined || ctx.query.q === null ? undefined : String(ctx.query.q);
    if (q !== undefined && q.trim().length < 2) {
      throw invalidQuery(ctx, "q", "q must be at least 2 characters");
    }
    const category = ctx.query?.category ? String(ctx.query.category) : undefined;
    if (category && !SEARCH_CATEGORIES.includes(category as SearchCategory)) {
      throw invalidQuery(ctx, "category", "unknown category");
    }
    const hits = INDEX.filter(
      (item) =>
        (!category || SEARCH_CATEGORY[item.kind] === category) &&
        (!q || matchesProductQuery(item, q)) &&
        !isClosed(bookableIdOf(item)),
    ).map(searchResult);
    // A search puts the hits whose name starts with the term first; browsing
    // (no term) lists by name.
    const ordered = q
      ? [
          ...hits.filter((h) => h.title.toLowerCase().startsWith(q.trim().toLowerCase())),
          ...hits.filter((h) => !h.title.toLowerCase().startsWith(q.trim().toLowerCase())),
        ]
      : [...hits].sort((a, b) => a.title.localeCompare(b.title, "en"));
    return ok({ data: ordered.slice(0, MAX_RESULTS) });
  },

  "GET /product-rankings": (ctx) => {
    requireAccessToken(ctx);
    const category = ctx.query?.category ? String(ctx.query.category) : undefined;
    if (category && !Object.values(RANKING_CATEGORY).includes(category as RankingCategory)) {
      throw invalidQuery(ctx, "category", "unknown category");
    }
    const groups = rankingGroups().filter((g) => !category || g.category === category);
    return ok({ data: groups });
  },
};
