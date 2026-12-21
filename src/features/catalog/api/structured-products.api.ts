/**
 * Structured products (FCN, Global and Thai) — `GET /catalog/structured-products`
 * and `/{productId}` in http mode, the catalogue fixtures in mock mode.
 *
 * The BFF passes the backend's shape through (numbers, ISO dates, no display
 * text — contracts/product-catalog.md); this module writes it the way the
 * screens print the fixtures ("28.33%", "ทุก 3 เดือน", "10 Sep 2026 - 09:00"),
 * so a card cannot tell which mode filled it. Text with words in it comes from
 * the dictionary of the language asked for — hence the `lang` argument, which
 * mock mode does not need.
 */

import { catalogStamp } from "@/lib/format/catalog-stamp";
import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { ApiError } from "@/lib/api/errors";
import { apiFetch } from "@/lib/api/http";
import th from "@/i18n/dictionaries/th";
import en from "@/i18n/dictionaries/en";
import type { Locale } from "@/i18n/config";
import {
  ALL_STRUCTURED_PRODUCTS_COUNT,
  ALL_STRUCTURED_PRODUCTS_POOL,
  ALL_STRUCTURED_PRODUCTS_UPDATED_AT,
  ALL_STRUCTURED_PRODUCTS_UPDATED_AT_TABLET,
  STRUCTURED_SHELF,
  STRUCTURED_TAG,
  findProductById,
  type StructuredProduct,
} from "@/features/catalog/structured-product/lib/structured-product-data";
import {
  THAI_STRUCTURED_PRODUCTS,
  getThaiStructuredProduct,
  type ThaiStructuredProduct,
} from "@/features/catalog/structured-product/lib/thai-structured-data";

// ── Schema (Upstream `StructuredProduct`, passed through by the BFF) ─────────

const moneySchema = z.object({ amount: z.string(), currency: z.string() });

export const productSchema = z.object({
  productId: z.string(),
  desk: z.enum(["GLOBAL_STRUCTURED", "THAI_STRUCTURED"]),
  productName: z.string(),
  productType: z.string(),
  theme: z.string().nullish(),
  underlyings: z.array(
    z.object({
      ticker: z.string(),
      name: z.string(),
      sector: z.string().nullish(),
      logoUrl: z.string().nullish(),
    }),
  ),
  issuer: z.string().nullish(),
  couponPa: z.number(),
  couponFrequencyMonths: z.number().nullish(),
  tenorMonths: z.number(),
  koType: z.string().nullish(),
  koPct: z.number(),
  strikePct: z.number(),
  kiPct: z.number(),
  currency: z.string(),
  minInvestment: moneySchema,
  notional: moneySchema,
  offerDate: z.string().nullish(),
  status: z.enum(["OPEN", "UPCOMING", "CLOSED"]),
  tags: z.array(z.enum(["ALMOST_FULL", "PRINCIPAL_PROTECTED"])),
  updatedAt: z.string(),
  topPick: z.boolean().optional(),
});

const pageSchema = z.object({
  data: z.array(productSchema),
  page: z.object({ nextCursor: z.string().nullable(), total: z.number() }),
});

export type ApiStructuredProduct = z.infer<typeof productSchema>;
type Desk = ApiStructuredProduct["desk"];

// ── Writing it the way the fixtures read ─────────────────────────────────────

const DICTIONARY = { th, en } as const;
const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** 28.33 → "28.33%" */
const pct = (value: number) => `${value.toFixed(2)}%`;

/** "2029-02-09" → "9 Feb 2029" (the term sheet's offer date). */
function offerDate(iso: string | null | undefined): string {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) : null;
  if (!m) return "-";
  return `${Number(m[3])} ${MONTHS_SHORT[Number(m[2]) - 1]} ${m[1]}`;
}

export { catalogStamp };

/** { amount: "10000.00", currency: "USD" } → "10,000 USD" */
const moneyText = (money: z.infer<typeof moneySchema>) =>
  `${Number(money.amount).toLocaleString("en-US")} ${money.currency}`;

const TAG_TEXT: Record<ApiStructuredProduct["tags"][number], string> = {
  ALMOST_FULL: STRUCTURED_TAG.almostFull,
  PRINCIPAL_PROTECTED: STRUCTURED_TAG.principalProtected,
};

/** A Global FCN as the cards and the term sheet read one. */
export function toStructuredProduct(p: ApiStructuredProduct, lang: Locale): StructuredProduct {
  const t = DICTIONARY[lang];
  // One tenor in the contract (Q-PC-03): the card and the term sheet both print it.
  const tenor = t.products.structured.tenorMonths(p.tenorMonths);
  return {
    id: p.productId,
    underlying: p.underlyings.map((u) => u.ticker).join(" - "),
    coupon: pct(p.couponPa),
    tenor,
    ko: pct(p.koPct),
    strike: pct(p.strikePct),
    ki: pct(p.kiPct),
    tags: p.tags.map((tag) => TAG_TEXT[tag]),
    logos: p.underlyings.flatMap((u) => (u.logoUrl ? [u.logoUrl] : [])),
    offerDate: offerDate(p.offerDate),
    couponPeriod: p.couponFrequencyMonths
      ? t.products.structured.couponEveryMonths(p.couponFrequencyMonths)
      : "-",
    detailTenor: tenor,
    productName: p.productName,
    productType: p.productType,
    currency: p.currency,
    minInvestment: moneyText(p.minInvestment),
    updatedAt: catalogStamp(p.updatedAt),
    // Booked / confirmed figures are the book's (Orders), not the catalogue's.
    ...(p.issuer ? { issuer: p.issuer } : {}),
    underlyingNames: p.underlyings.map((u) => u.name),
    underlyingSectors: p.underlyings.map((u) => u.sector ?? ""),
  };
}

/** A Thai FCN as the Thai table and its page read one. */
export function toThaiStructuredProduct(p: ApiStructuredProduct): ThaiStructuredProduct {
  const tickers = p.underlyings.map((u) => u.ticker);
  return {
    productId: p.productId,
    theme: p.theme ?? "",
    product: p.productName,
    ccy: p.currency,
    bbg1: tickers[0] ?? "",
    bbg2: tickers[1] ?? "",
    bbg3: tickers[2] ?? "",
    couponPa: pct(p.couponPa),
    koType: p.koType ?? "-",
    koBarrier: pct(p.koPct),
    strike: pct(p.strikePct),
    kiBarrier: pct(p.kiPct),
    tenor: p.tenorMonths,
  };
}

// ── Reads ────────────────────────────────────────────────────────────────────

/** Guards against a backend whose `total` keeps growing. */
const MAX_PAGES = 20;

/** Every page of one desk's list, in the backend's order. */
async function readDesk(desk: Desk, signal: AbortSignal | undefined) {
  const rows: ApiStructuredProduct[] = [];
  let total = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await apiFetch("/catalog/structured-products", {
      query: { desk, limit: 200, offset: rows.length },
      schema: pageSchema,
      signal,
    });
    rows.push(...result.data);
    total = result.page.total;
    if (result.data.length === 0 || rows.length >= total) break;
  }
  return { rows, total };
}

async function readOne(productId: string, signal: AbortSignal | undefined) {
  try {
    return await apiFetch(`/catalog/structured-products/${encodeURIComponent(productId)}`, {
      schema: productSchema,
      signal,
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** What the "all products" page lists, with the count and stamp above it. */
export type StructuredProductListing = {
  products: StructuredProduct[];
  /** Every open product on the desk — the count printed above the grid. */
  total: number;
  updatedAt: { long: string; short: string };
};

/**
 * The catalogue's front shelf in one queue — Top pick first, then the grid
 * behind it (see `STRUCTURED_SHELF`). In http mode the desk's list, which the
 * backend orders the same way.
 */
export const structuredShelfEndpoint = defineEndpoint("structured-shelf", {
  mock: (_lang: Locale): StructuredProduct[] => STRUCTURED_SHELF,
  http: async (signal, lang: Locale) =>
    (await readDesk("GLOBAL_STRUCTURED", signal)).rows.map((p) => toStructuredProduct(p, lang)),
});

/** The full structured-product shelf, before closed books are filtered out. */
export const structuredProductsEndpoint = defineEndpoint("structured-products", {
  mock: (_lang: Locale): StructuredProductListing => ({
    products: ALL_STRUCTURED_PRODUCTS_POOL,
    total: ALL_STRUCTURED_PRODUCTS_COUNT,
    updatedAt: {
      long: ALL_STRUCTURED_PRODUCTS_UPDATED_AT,
      short: ALL_STRUCTURED_PRODUCTS_UPDATED_AT_TABLET,
    },
  }),
  http: async (signal, lang: Locale): Promise<StructuredProductListing> => {
    const { rows, total } = await readDesk("GLOBAL_STRUCTURED", signal);
    // The list is as fresh as its newest row.
    const latest = rows.reduce((max, p) => (p.updatedAt > max ? p.updatedAt : max), "");
    return {
      products: rows.map((p) => toStructuredProduct(p, lang)),
      total,
      updatedAt: latest
        ? { long: catalogStamp(latest, "long"), short: catalogStamp(latest) }
        : { long: "-", short: "-" },
    };
  },
});

export const structuredProductEndpoint = defineEndpoint("structured-product", {
  mock: (id: string, _lang: Locale) => findProductById(id),
  http: async (signal, id: string, lang: Locale) => {
    const p = await readOne(id, signal);
    return p && p.desk === "GLOBAL_STRUCTURED" ? toStructuredProduct(p, lang) : undefined;
  },
});

export const thaiStructuredProductsEndpoint = defineEndpoint("thai-structured-products", {
  mock: () => THAI_STRUCTURED_PRODUCTS,
  http: async (signal) =>
    (await readDesk("THAI_STRUCTURED", signal)).rows.map(toThaiStructuredProduct),
});

export const thaiStructuredProductEndpoint = defineEndpoint("thai-structured-product", {
  mock: (productId: string) => getThaiStructuredProduct(productId),
  http: async (signal, productId: string) => {
    const p = await readOne(productId, signal);
    return p && p.desk === "THAI_STRUCTURED" ? toThaiStructuredProduct(p) : null;
  },
});

// ── Package files ────────────────────────────────────────────────────────────

const packageSchema = z.object({
  documents: z
    .array(
      z.object({
        documentId: z.string(),
        kind: z.string(),
        fileName: z.string(),
        mediaType: z.string(),
        sizeBytes: z.number(),
      }),
    )
    .optional(),
});

export type PackageDocument = NonNullable<z.infer<typeof packageSchema>["documents"]>[number];

/**
 * A structured product's package files (Global or Thai — one id space). Mock
 * mode has none: the package sheet lists its fixed six and downloads nothing.
 */
export const packageDocumentsEndpoint = defineEndpoint("structured-product-package", {
  mock: (_productId: string): PackageDocument[] | null => null,
  http: async (signal, productId: string): Promise<PackageDocument[] | null> => {
    const product = await apiFetch(
      `/catalog/structured-products/${encodeURIComponent(productId)}`,
      {
        schema: packageSchema,
        signal,
      },
    );
    return product.documents ?? [];
  },
});
