/**
 * Mock backend — Product Catalog (docs/api/openapi/upstream/paths/catalog.yaml).
 *
 * Built from the same fixtures the portal's mock mode reads, turned into the
 * contract's shape: rates as numbers, money as `Money`, dates as ISO, no
 * pre-formatted text. The product ids are the Orders ids, so a catalog row and
 * its book are the same product.
 */

import type { Up } from "@/server/contract";
import th from "@/i18n/dictionaries/th";
import {
  INVESTMENT_SOLUTION_DETAIL_PRODUCTS,
  STRUCTURED_SHELF,
  TOP_IDEA_DETAIL_PRODUCTS,
  STRUCTURED_TAG,
  TOP_PICKS,
  allStructuredProducts,
  type StructuredProduct as FixtureProduct,
} from "@/features/catalog/structured-product/lib/structured-product-data";
import {
  THAI_STRUCTURED_PRODUCTS,
  toBookableProduct,
  type ThaiStructuredProduct,
} from "@/features/catalog/structured-product/lib/thai-structured-data";
import { TOP_IDEA_LIST } from "@/features/catalog/top-idea/lib/top-idea-data";
import { INVESTMENT_SOLUTIONS } from "@/features/catalog/robo-advisory/lib/investment-solution-data";
import { TICKER_INFO } from "@/features/catalog/structured-product/lib/ticker-info";
import { minTicketFor, orderTargetFor } from "@/features/orders/lib/order-book";
import { requireAccessToken } from "./auth";
import { packageDocuments } from "./document-refs";
import { ok, problem, type MockContext, type MockRoutes } from "./router";

type Product = Up<"StructuredProduct">;
type Desk = Product["desk"];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// ── Fixture text → contract values ──────────────────────────────────────────

/** "28.33%" → 28.33 */
const percent = (text: string) => Number(text.replace("%", ""));

/** "6 เดือน" → 6 · "ทุก 3 เดือน" → 3 · "-" → null */
function monthsIn(text: string): number | null {
  const n = /(\d+)/.exec(text);
  return n ? Number(n[1]) : null;
}

/** "9 Feb 2029" → "2029-02-09" · "-" → null */
function isoDate(text: string): string | null {
  const m = /^(\d{1,2}) (\w{3}) (\d{4})$/.exec(text.trim());
  if (!m) return null;
  const month = MONTHS.indexOf(m[2]!) + 1;
  return `${m[3]}-${String(month).padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
}

/** "10 Sep 2026 - 09:00" (Bangkok) → "2026-09-10T02:00:00Z" */
function timestamp(text: string, fallback: string): string {
  const m = /^(\d{1,2}) (\w{3,9}) (\d{4}) - (\d{2}):(\d{2})$/.exec(text.trim());
  if (!m) return fallback;
  const month = MONTHS.indexOf(m[2]!.slice(0, 3));
  const utc = Date.UTC(Number(m[3]), month, Number(m[1]), Number(m[4]) - 7, Number(m[5]));
  return new Date(utc).toISOString().replace(".000Z", "Z");
}

const money = (amount: number, currency: string) => ({ amount: amount.toFixed(2), currency });

const TAG: Record<string, Product["tags"][number]> = {
  [STRUCTURED_TAG.almostFull]: "ALMOST_FULL",
  [STRUCTURED_TAG.principalProtected]: "PRINCIPAL_PROTECTED",
};

/** The catalogue's stamp for rows that carry none (the Thai sheet). */
const CATALOG_UPDATED_AT = "2026-08-25T02:00:00Z";

const TOP_PICK_IDS = new Set(TOP_PICKS.map((p) => p.id));

function globalProduct(p: FixtureProduct): Product {
  const tickers = p.underlying.split(" - ").map((t) => t.trim());
  return {
    productId: p.id,
    desk: "GLOBAL_STRUCTURED",
    productName: p.productName,
    productType: p.productType,
    theme: null,
    underlyings: tickers.map((ticker, i) => ({
      ticker,
      name: p.underlyingNames?.[i] ?? TICKER_INFO[ticker]?.name ?? ticker,
      sector: p.underlyingSectors?.[i] ?? TICKER_INFO[ticker]?.sector ?? null,
      logoUrl: p.logos[i] ?? null,
    })),
    issuer: p.issuer ?? null,
    couponPa: percent(p.coupon),
    couponFrequencyMonths: monthsIn(p.couponPeriod),
    // The fixture writes 6 months on the card and 12 on the term sheet; the
    // contract has one tenor (Q-PC-03) — the term sheet's.
    tenorMonths: monthsIn(p.detailTenor) ?? monthsIn(p.tenor) ?? 0,
    koType: null,
    koPct: percent(p.ko),
    strikePct: percent(p.strike),
    kiPct: percent(p.ki),
    currency: p.currency,
    minInvestment: money(minTicketFor(p), p.currency),
    notional: money(orderTargetFor(p), p.currency),
    offerDate: isoDate(p.offerDate),
    status: "OPEN",
    documents: packageDocuments(p.id, p.underlying),
    tags: p.tags.flatMap((tag) => (TAG[tag] ? [TAG[tag]] : [])),
    updatedAt: timestamp(p.updatedAt, CATALOG_UPDATED_AT),
    topPick: TOP_PICK_IDS.has(p.id),
  };
}

function thaiProduct(p: ThaiStructuredProduct): Product {
  const bookable = toBookableProduct(p, th);
  const tickers = [p.bbg1, p.bbg2, p.bbg3].filter(Boolean);
  return {
    productId: p.productId,
    desk: "THAI_STRUCTURED",
    productName: p.product,
    productType: p.product,
    theme: p.theme,
    underlyings: tickers.map((ticker, i) => ({
      ticker,
      name: ticker,
      sector: null,
      logoUrl: bookable.logos[i] ?? null,
    })),
    issuer: null,
    couponPa: percent(p.couponPa),
    couponFrequencyMonths: null,
    tenorMonths: p.tenor,
    koType: p.koType,
    koPct: percent(p.koBarrier),
    strikePct: percent(p.strike),
    kiPct: percent(p.kiBarrier),
    currency: p.ccy,
    minInvestment: money(minTicketFor(bookable), p.ccy),
    notional: money(orderTargetFor(bookable), p.ccy),
    offerDate: null,
    status: "OPEN",
    documents: packageDocuments(p.productId, tickers.join(" - ")),
    tags: [],
    updatedAt: CATALOG_UPDATED_AT,
    topPick: false,
  };
}

let products: Product[] | undefined;

/**
 * Every FCN, in the order the desks list them: the global desk's front shelf
 * first (Top pick, then the grid behind it), then the rest of its products,
 * then the Thai sheet.
 */
function allProducts(): Product[] {
  if (products) return products;
  const seen = new Set<string>();
  const global = [...STRUCTURED_SHELF, ...allStructuredProducts()].filter((p) => {
    if (seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });
  products = [...global.map(globalProduct), ...THAI_STRUCTURED_PRODUCTS.map(thaiProduct)];
  return products;
}

// ── Top Idea & Investment Solution ──────────────────────────────────────────

/** "12%-15%" → { min: 12, max: 15 } · "" → null */
function percentRange(text: string): Up<"PercentRange"> | null {
  const m = /^\s*([\d.]+)%?\s*-\s*([\d.]+)%?\s*$/.exec(text);
  return m ? { min: Number(m[1]), max: Number(m[2]) } : null;
}

/** Every idea once — the mock's home strip and grid repeat them; the feed does not. */
function topIdeas(): Up<"TopIdea">[] {
  const productIds = TOP_IDEA_DETAIL_PRODUCTS.map((p) => p.id);
  return TOP_IDEA_LIST.map((idea) => ({
    ideaId: idea.id,
    sector: idea.sector,
    theme: idea.theme,
    subtitle: idea.subtitle || null,
    imageUrl: idea.imageUrl,
    maxCouponPa: percent(idea.maxCoupon),
    // One shared list in the fixtures, for every idea.
    productIds,
    updatedAt: timestamp(idea.updatedAt.long, CATALOG_UPDATED_AT),
  }));
}

function investmentSolutions(): Up<"InvestmentSolution">[] {
  const productIds = INVESTMENT_SOLUTION_DETAIL_PRODUCTS.map((p) => p.id);
  return INVESTMENT_SOLUTIONS.map((s) => ({
    solutionId: s.id,
    name: s.name,
    description: s.desc,
    heroImageUrl: s.heroImage,
    couponRange: percentRange(s.couponRange),
    tenorMonths: monthsIn(s.tenor),
    productIds,
    updatedAt: timestamp(s.updatedAt.long, CATALOG_UPDATED_AT),
  }));
}

// ── Query helpers ────────────────────────────────────────────────────────────

function invalidQuery(ctx: MockContext, field: string, message: string) {
  return problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
    errors: [{ field, code: "INVALID", message }],
  });
}

function numberParam(ctx: MockContext, name: string): number | undefined {
  const raw = ctx.query?.[name];
  if (raw === undefined || raw === null || raw === "") return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw invalidQuery(ctx, name, `${name} must be a number`);
  return value;
}

function listParam(ctx: MockContext, name: string): string[] | undefined {
  const raw = ctx.query?.[name];
  if (raw === undefined || raw === null || raw === "") return undefined;
  return String(raw)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** One numbered page (`limit` 1–200, default 50; `offset` ≥ 0) with `page.total`. */
export function offsetPage<T>(rows: readonly T[], ctx: MockContext) {
  const limit = numberParam(ctx, "limit") ?? 50;
  const offset = numberParam(ctx, "offset") ?? 0;
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw invalidQuery(ctx, "limit", "limit must be between 1 and 200");
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw invalidQuery(ctx, "offset", "offset must be 0 or more");
  }
  return {
    data: rows.slice(offset, offset + limit),
    page: { nextCursor: null, total: rows.length },
  };
}

const DESKS: Desk[] = ["GLOBAL_STRUCTURED", "THAI_STRUCTURED"];

/** Lists leave the package files out — only the single product carries them. */
const listed = ({ documents: _documents, ...row }: Product) => row;

/** Every structured product's package files — what `documents.ts` serves. */
export function structuredProductDocuments(): Up<"DocumentRef">[] {
  return allProducts().flatMap((p) => p.documents ?? []);
}

// ── Routes ───────────────────────────────────────────────────────────────────

export const catalogRoutes: MockRoutes = {
  "GET /structured-products": (ctx) => {
    requireAccessToken(ctx);
    const desk = ctx.query?.desk;
    if (desk !== undefined && desk !== null && !DESKS.includes(desk as Desk)) {
      throw invalidQuery(ctx, "desk", "desk must be GLOBAL_STRUCTURED or THAI_STRUCTURED");
    }
    const status = String(ctx.query?.status ?? "OPEN");
    if (!["OPEN", "UPCOMING", "ALL"].includes(status)) {
      throw invalidQuery(ctx, "status", "status must be OPEN, UPCOMING or ALL");
    }
    const couponMin = numberParam(ctx, "couponMin");
    const couponMax = numberParam(ctx, "couponMax");
    const ids = listParam(ctx, "ids");
    if (ids && ids.length > 50) throw invalidQuery(ctx, "ids", "at most 50 ids");
    const topPick = ctx.query?.topPick;

    let rows = allProducts().filter(
      (p) =>
        (!desk || p.desk === desk) &&
        (status === "ALL" || p.status === status) &&
        (couponMin === undefined || p.couponPa >= couponMin) &&
        (couponMax === undefined || p.couponPa < couponMax) &&
        (topPick === undefined || topPick === null || String(topPick) === String(p.topPick)),
    );
    // `ids` answers in the order asked, so an idea's products keep its order.
    if (ids) {
      const byId = new Map(rows.map((p) => [p.productId, p]));
      rows = ids.flatMap((id) => byId.get(id) ?? []);
    }
    return ok(offsetPage(rows.map(listed), ctx));
  },

  "GET /structured-products/{productId}": (ctx) => {
    requireAccessToken(ctx);
    const product = allProducts().find((p) => p.productId === ctx.params.productId);
    if (!product) {
      throw problem(404, "PRODUCT_NOT_FOUND", "Product not found", ctx.requestId);
    }
    return ok(product);
  },

  "GET /top-ideas": (ctx) => {
    requireAccessToken(ctx);
    return ok({ data: topIdeas() });
  },

  "GET /top-ideas/{ideaId}": (ctx) => {
    requireAccessToken(ctx);
    const idea = topIdeas().find((i) => i.ideaId === ctx.params.ideaId);
    if (!idea) throw problem(404, "NOT_FOUND", "Top Idea not found", ctx.requestId);
    return ok(idea);
  },

  "GET /investment-solutions": (ctx) => {
    requireAccessToken(ctx);
    return ok({ data: investmentSolutions() });
  },

  "GET /investment-solutions/{solutionId}": (ctx) => {
    requireAccessToken(ctx);
    const solution = investmentSolutions().find((s) => s.solutionId === ctx.params.solutionId);
    if (!solution) {
      throw problem(404, "NOT_FOUND", "Investment Solution not found", ctx.requestId);
    }
    return ok(solution);
  },
};
