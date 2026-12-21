"use client";

/**
 * Order Management's products — one by id (a receipt) and every desk's shelf
 * (the "สร้าง Order" picker). Mock mode answers at once from the catalogue
 * fixtures; http mode reads each desk's catalogue endpoint
 * (`api/bookable-products.api`).
 */

import { useEndpoint } from "@/lib/api/endpoint";
import { useLocale } from "@/i18n/I18nProvider";
import type { Resource } from "@/lib/api/resource";
import {
  bookableProductEndpoint,
  bookableProductsEndpoint,
} from "@/features/orders/api/bookable-products.api";
import {
  findBookableProduct,
  type BookableProduct,
  type Desk,
} from "@/features/orders/lib/bookable-products";

/** One product by its order id; `data` is `null` once no desk has it. */
export function useBookableProduct(productId: string): Resource<BookableProduct | null> {
  const lang = useLocale();
  return useEndpoint(bookableProductEndpoint, [productId, lang], { fallback: null });
}

/**
 * Whether a record row's receipt can open. Mock mode knows every product up
 * front and turns a gone one away at the click; http mode opens the receipt,
 * which closes itself with the same notice if the product turns out to be gone.
 */
export function canOpenReceipt(productId: string): boolean {
  return !bookableProductEndpoint.isMock || findBookableProduct(productId) !== undefined;
}

/**
 * Every desk's shelf, read while `enabled` (the picker is open). A desk still
 * loading has no shelf yet (`undefined`).
 */
export function useBookableShelves(
  enabled: boolean,
): (desk: Desk) => BookableProduct[] | undefined {
  const lang = useLocale();
  const opts = { fallback: undefined, enabled } as const;
  const shelves: Record<Desk, BookableProduct[] | undefined> = {
    "Fixed Income": useEndpoint(bookableProductsEndpoint, ["Fixed Income", lang], opts).data,
    "Thai Structured": useEndpoint(bookableProductsEndpoint, ["Thai Structured", lang], opts).data,
    "Global Structured": useEndpoint(bookableProductsEndpoint, ["Global Structured", lang], opts)
      .data,
    "Global Bond": useEndpoint(bookableProductsEndpoint, ["Global Bond", lang], opts).data,
  };
  return (desk) => shelves[desk];
}
