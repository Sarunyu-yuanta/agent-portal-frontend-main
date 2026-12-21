/**
 * Catalog search and rankings — `GET /catalog/product-search` and
 * `/catalog/product-rankings` in http mode, the catalogue fixtures in mock mode.
 *
 * The backend answers with a `ProductRef` (a kind of page and an id) where the
 * fixtures hand over the product itself; `openProductRef` fetches what the
 * catalog's navigation needs when a row is picked.
 */

import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { apiFetch } from "@/lib/api/http";
import type { Locale } from "@/i18n/config";
import {
  PRODUCT_SEARCH_INDEX,
  matchesProductQuery,
  type ProductSearchItem,
} from "@/features/catalog/lib/product-search-index";
import type { ProductRef, ProductRefCategory } from "@/features/catalog/lib/product-ref";
import {
  PRODUCT_TRENDING_GROUPS,
  type TrendingGroup,
  type TrendingItem,
} from "@/features/catalog/product-trending/lib/product-trending-data";
import type { FixedIncomeBond } from "@/features/catalog/fixed-income/lib/fixed-income-data";
import type { StructuredProduct } from "@/features/catalog/structured-product/lib/structured-product-data";
import type { ThaiStructuredProduct } from "@/features/catalog/structured-product/lib/thai-structured-data";
import {
  structuredProductEndpoint,
  thaiStructuredProductEndpoint,
} from "./structured-products.api";
import { fixedIncomeBondEndpoint } from "./bonds.api";

// ── Shapes ───────────────────────────────────────────────────────────────────

const refSchema = z.object({
  type: z.enum([
    "STRUCTURED_PRODUCT",
    "FIXED_INCOME_BOND",
    "GLOBAL_BOND",
    "GLOBAL_BOND_ISSUER",
    "FUND",
    "SECURITY",
  ]),
  id: z.string(),
});

const searchCategorySchema = z.enum([
  "GLOBAL_STRUCTURED",
  "THAI_STRUCTURED",
  "FIXED_INCOME",
  "GLOBAL_BOND",
]);
type SearchCategory = z.infer<typeof searchCategorySchema>;

const searchListSchema = z.object({
  data: z.array(
    z.object({
      category: searchCategorySchema,
      title: z.string(),
      subtitle: z.string(),
      target: refSchema,
    }),
  ),
});

const moneySchema = z.object({ amount: z.string(), currency: z.string() });

const rankingCategorySchema = z.enum([
  "STOCK",
  "MUTUAL_FUND",
  "GLOBAL_STRUCTURED",
  "THAI_STRUCTURED",
  "GLOBAL_BOND",
  "FIXED_INCOME",
]);

const rankingListSchema = z.object({
  data: z.array(
    z.object({
      category: rankingCategorySchema,
      measure: z.enum(["SALES", "FILL"]),
      items: z.array(
        z.object({
          rank: z.number(),
          target: refSchema,
          title: z.string(),
          subtitle: z.string(),
          sales: moneySchema.nullish(),
          orderCount: z.number().nullish(),
          salesChangePct: z.number().nullish(),
          highlight: z.boolean(),
          cioView: z.boolean(),
          productId: z.string().nullish(),
          fill: z
            .object({
              booked: z.number(),
              target: z.number(),
              currency: z.string(),
              pct: z.number(),
            })
            .nullish(),
        }),
      ),
      asOf: z.string(),
    }),
  ),
  unavailable: z.array(z.string()).optional(),
});
type ApiRankingItem = z.infer<typeof rankingListSchema>["data"][number]["items"][number];

// ── Search ───────────────────────────────────────────────────────────────────

/** The overlay's chips are the catalog's tabs; these are the ones search covers. */
const SEARCH_CATEGORY: Record<string, SearchCategory> = {
  structured: "GLOBAL_STRUCTURED",
  "thai-structured": "THAI_STRUCTURED",
  "fixed-income": "FIXED_INCOME",
  "global-bond": "GLOBAL_BOND",
};

/** The tag on each hit — the same words the fixture index carries. */
const CATEGORY_LABEL: Record<SearchCategory, string> = {
  GLOBAL_STRUCTURED: "Global Structured Product",
  THAI_STRUCTURED: "Thai Structured Product",
  FIXED_INCOME: "Fixed Income",
  GLOBAL_BOND: "Global Bond",
};

/** The backend only searches what a term of two characters can narrow. */
export const MIN_SEARCH_QUERY = 2;

/**
 * The hits for a term within a chip (`null` = all). Mock mode filters the
 * whole index and leaves the open-product check and the cap of 20 to the hook,
 * as before; the backend does both itself.
 */
export const productSearchEndpoint = defineEndpoint("product-search", {
  mock: (query: string, chip: string | null): ProductSearchItem[] => {
    const byChip = chip
      ? PRODUCT_SEARCH_INDEX.filter((item) => item.kind === chip)
      : PRODUCT_SEARCH_INDEX;
    const q = query.trim();
    return q ? byChip.filter((item) => matchesProductQuery(item, q)) : byChip;
  },
  http: async (signal, query: string, chip: string | null): Promise<ProductSearchItem[]> => {
    const category = chip ? SEARCH_CATEGORY[chip] : undefined;
    // A chip the backend does not search (Stock, Mutual Fund …) has no hits.
    if (chip && !category) return [];
    const q = query.trim();
    const { data } = await apiFetch("/catalog/product-search", {
      query: { q: q.length >= MIN_SEARCH_QUERY ? q : undefined, category },
      schema: searchListSchema,
      signal,
    });
    return data.map((hit, i) => ({
      kind: "ref",
      key: `${hit.category}-${hit.target.type}-${hit.target.id}-${i}`,
      title: hit.title,
      subtitle: hit.subtitle,
      categoryLabel: CATEGORY_LABEL[hit.category],
      category: hit.category,
      ref: hit.target,
    }));
  },
});

// ── Rankings ─────────────────────────────────────────────────────────────────

/** The tab each ranking category's rows live under, and the card's title. */
const RANKING_GROUP: Record<ProductRefCategory, { id: string; title: string }> = {
  STOCK: { id: "stock", title: "Stock" },
  MUTUAL_FUND: { id: "mutual-fund", title: "Mutual Fund" },
  GLOBAL_STRUCTURED: { id: "structured", title: "Global Structured Product" },
  THAI_STRUCTURED: { id: "thai-structured", title: "Thai Structured Product" },
  GLOBAL_BOND: { id: "global-bond", title: "Global Bond" },
  FIXED_INCOME: { id: "fixed-income", title: "Fixed Income" },
};

/** 18.4 → "+18.4%" · -3.1 → "-3.1%" · 0 → "0.0%" — the fixture's own writing. */
function changeText(pct: number): string {
  return `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;
}

function toTrendingItem(item: ApiRankingItem, category: ProductRefCategory): TrendingItem {
  const change = item.salesChangePct ?? undefined;
  return {
    rank: item.rank,
    title: item.title,
    subtitle: item.subtitle,
    salesThb: item.sales ? Number(item.sales.amount) : undefined,
    orders: item.orderCount ?? undefined,
    changePct: change === undefined ? undefined : changeText(change),
    trend: change === undefined ? undefined : change > 0 ? "up" : change < 0 ? "down" : "flat",
    highlight: item.highlight,
    cioView: item.cioView,
    target: { kind: "ref", category, ref: item.target },
    bookableId: item.productId ?? undefined,
    fill: item.fill
      ? {
          taken: item.fill.booked,
          target: item.fill.target,
          currency: item.fill.currency,
          pct: item.fill.pct,
        }
      : null,
  };
}

export const productTrendingGroupsEndpoint = defineEndpoint("product-trending-groups", {
  mock: (): TrendingGroup[] => PRODUCT_TRENDING_GROUPS,
  http: async (signal): Promise<TrendingGroup[]> => {
    const { data } = await apiFetch("/catalog/product-rankings", {
      schema: rankingListSchema,
      signal,
    });
    return data.map((group) => ({
      ...RANKING_GROUP[group.category],
      measure: group.measure === "FILL" ? "fill" : "sales",
      items: group.items.map((item) => toTrendingItem(item, group.category)),
      asOf: group.asOf,
    }));
  },
});

// ── Opening a ref ────────────────────────────────────────────────────────────

/** Where a picked row can go — the catalog navigation callbacks, by kind. */
export type ProductRefHandlers = {
  structured: (product: StructuredProduct) => void;
  thaiStructured: (product: ThaiStructuredProduct) => void;
  fixedIncome: (bond: FixedIncomeBond) => void;
  globalBondIssuer: (issuerId: string) => void;
  /** A bond with no issuer page opens the full overseas list it belongs to. */
  allGlobalBonds?: () => void;
  fund: (fundId: string) => void;
  stock: (symbol: string) => void;
};

/**
 * Hands a backend row to the navigation call its kind needs. Funds, stocks and
 * issuers go by id; a structured product or a Thai bond is fetched first, since
 * its page (and the client page's inline detail) is handed the product itself.
 *
 * Resolves `false` when the product is gone (closed since the list was read).
 */
export async function openProductRef(
  ref: ProductRef,
  category: ProductRefCategory,
  lang: Locale,
  open: ProductRefHandlers,
): Promise<boolean> {
  switch (ref.type) {
    case "STRUCTURED_PRODUCT": {
      if (category === "THAI_STRUCTURED") {
        const product = await thaiStructuredProductEndpoint.fetch([ref.id]);
        if (product) open.thaiStructured(product);
        return !!product;
      }
      const product = await structuredProductEndpoint.fetch([ref.id, lang]);
      if (product) open.structured(product);
      return !!product;
    }
    case "FIXED_INCOME_BOND": {
      const bond = await fixedIncomeBondEndpoint.fetch([ref.id, lang]);
      if (bond) open.fixedIncome(bond);
      return !!bond;
    }
    case "GLOBAL_BOND_ISSUER":
      open.globalBondIssuer(ref.id);
      return true;
    case "GLOBAL_BOND":
      open.allGlobalBonds?.();
      return !!open.allGlobalBonds;
    case "FUND":
      open.fund(ref.id);
      return true;
    case "SECURITY":
      open.stock(ref.id);
      return true;
  }
}
