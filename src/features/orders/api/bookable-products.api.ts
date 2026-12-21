/**
 * The products Order Management books — one by id (a receipt's title, the
 * booking form) and a desk's whole shelf (the "สร้าง Order" picker).
 *
 * Mock mode reads the catalogue fixtures (`bookable-products.ts`). http mode
 * reads each desk's catalogue endpoint and writes the product the way the
 * fixture does, with the same converters, so a product the backend adds can be
 * booked without the bundle knowing it.
 */

import { defineEndpoint } from "@/lib/api/endpoint";
import th from "@/i18n/dictionaries/th";
import type { Locale } from "@/i18n/config";
import {
  bookableProductsForDesk,
  deskForId,
  findBookableProduct,
  type BookableProduct,
  type Desk,
} from "@/features/orders/lib/bookable-products";
import {
  structuredProductEndpoint,
  structuredProductsEndpoint,
  thaiStructuredProductEndpoint,
  thaiStructuredProductsEndpoint,
} from "@/features/catalog/api/structured-products.api";
import {
  bookableGlobalBondsEndpoint,
  fixedIncomeBondEndpoint,
  fixedIncomeBondsEndpoint,
} from "@/features/catalog/api/bonds.api";
import { toBookableProduct } from "@/features/catalog/structured-product/lib/thai-structured-data";
import { fixedIncomeToBookableProduct } from "@/features/catalog/fixed-income/lib/fixed-income-data";

/** The Fixed Income desk's ids are the bond's, prefixed (`fixedIncomeBookableId`). */
const FI_PREFIX = "fi-";

/**
 * One product by its order id; `null` when no desk has it. The Thai desk's
 * tenor is written in Thai in every language, as the fixture's is.
 */
export const bookableProductEndpoint = defineEndpoint("bookable-product", {
  mock: (id: string, _lang: Locale): BookableProduct | null => findBookableProduct(id) ?? null,
  http: async (signal, id: string, lang: Locale): Promise<BookableProduct | null> => {
    switch (deskForId(id)) {
      case "Global Structured":
        return (await structuredProductEndpoint.fetch([id, lang], signal)) ?? null;
      case "Thai Structured": {
        const p = await thaiStructuredProductEndpoint.fetch([id], signal);
        return p ? toBookableProduct(p, th) : null;
      }
      case "Fixed Income": {
        const b = await fixedIncomeBondEndpoint.fetch([id.slice(FI_PREFIX.length), lang], signal);
        return b ? fixedIncomeToBookableProduct(b) : null;
      }
      case "Global Bond":
        return (
          (await bookableGlobalBondsEndpoint.fetch([], signal)).find((p) => p.id === id) ?? null
        );
    }
  },
});

/** Every product a desk can book — before closed books are filtered out. */
export const bookableProductsEndpoint = defineEndpoint("bookable-products", {
  mock: (desk: Desk, _lang: Locale): BookableProduct[] => bookableProductsForDesk(desk),
  http: async (signal, desk: Desk, lang: Locale): Promise<BookableProduct[]> => {
    switch (desk) {
      case "Global Structured":
        return (await structuredProductsEndpoint.fetch([lang], signal)).products;
      case "Thai Structured":
        return (await thaiStructuredProductsEndpoint.fetch([], signal)).map((p) =>
          toBookableProduct(p, th),
        );
      case "Fixed Income":
        return (await fixedIncomeBondsEndpoint.fetch([lang], signal)).map(
          fixedIncomeToBookableProduct,
        );
      case "Global Bond":
        return bookableGlobalBondsEndpoint.fetch([], signal);
    }
  },
});
