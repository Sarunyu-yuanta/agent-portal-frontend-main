/**
 * One stock's Related Product and Company tabs — `GET /securities/{symbol}/related-products`
 * (the BFF resolves the product ids into cards) and `/corporate-actions` in
 * http mode, the fixtures in mock mode.
 */

import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { ApiError } from "@/lib/api/errors";
import { apiFetch } from "@/lib/api/http";
import type { Locale } from "@/i18n/config";
import { formatDecimal, formatInteger } from "@/lib/format/number";
import { catalogStamp } from "@/lib/format/catalog-stamp";
import { dayKey, monthGrid } from "@/features/calendar/lib/calendar-grid";
import {
  getRelatedProducts,
  type RelatedDrRow,
  type RelatedFutureContract,
  type StockRelatedProducts,
} from "@/features/catalog/stock/lib/stock-product-detail-data";
import {
  getStockCompanyEvents,
  type CorporateCalendarMarker,
  type StockCompanyEvents,
} from "@/features/catalog/stock/lib/stock-company-data";
import { changeText, percentText, priceText } from "@/features/catalog/stock/lib/quote-text";
import {
  productSchema,
  toStructuredProduct,
  toThaiStructuredProduct,
} from "./structured-products.api";
import {
  fixedIncomeBondSchema,
  globalBondSchema,
  toFixedIncomeBond,
  toGlobalBondRow,
} from "./bonds.api";
import { fundSchema, toMutualFund } from "./funds.api";

/** A 404 is "no such stock" (`null`), anything else an error. */
async function orNull<T>(request: Promise<T>): Promise<T | null> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

const securityPath = (symbol: string) => `/securities/${encodeURIComponent(symbol)}`;

// ── Related Product ──────────────────────────────────────────────────────────

const decimal = z.string();

const relatedSchema = z.object({
  drs: z.array(
    z.object({
      symbol: z.string(),
      name: z.string(),
      price: decimal,
      change: decimal,
      changePct: z.number(),
      sparkline: z.array(z.number()).nullish(),
      issuedByYuanta: z.boolean(),
    }),
  ),
  futures: z.array(
    z.object({
      symbol: z.string(),
      initialMargin: z.object({ amount: z.string(), currency: z.string() }),
      lastPrice: decimal,
      change: decimal,
      changePct: z.number(),
      lastTradingDay: z.string(),
      open: decimal.optional(),
      high: decimal.optional(),
      low: decimal.optional(),
      volume: z.number(),
      openInterest: z.number(),
      settlementPrice: decimal.nullish(),
    }),
  ),
  structuredProducts: z.array(productSchema),
  fixedIncomeBonds: z.array(fixedIncomeBondSchema),
  globalBonds: z.array(globalBondSchema),
  funds: z.array(fundSchema),
  asOf: z.string(),
});
type Related = z.infer<typeof relatedSchema>;

/**
 * A DR row. The design prints the percent unsigned in a green "+" pill and
 * greys only a flat change, so a falling DR keeps the green tone (as the mock).
 */
function drRow(d: Related["drs"][number]): RelatedDrRow {
  return {
    symbol: d.symbol,
    subtitle: d.name,
    price: priceText(d.price),
    changeAmount: changeText(d.change),
    changePercent: `${formatDecimal(Math.abs(d.changePct), 2)}%`,
    amountTone: Number(d.change) === 0 ? "flat" : "up",
    series: d.sparkline ?? [],
  };
}

const EN_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "2025-06-27" → "27 June 68" — the futures sheet's Thai two-digit year. */
function tradingDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${d} ${EN_MONTHS[m! - 1]} ${String((y! + 543) % 100).padStart(2, "0")}`;
}

const orDash = (value: string | null | undefined) => (value == null ? "-" : priceText(value));

function futureRow(f: Related["futures"][number]): RelatedFutureContract {
  return {
    symbol: f.symbol,
    im: formatInteger(Number(f.initialMargin.amount)),
    lastPrice: priceText(f.lastPrice),
    change: changeText(f.change),
    changePercent: percentText(f.changePct),
    lastTradingDay: tradingDay(f.lastTradingDay),
    open: orDash(f.open),
    high: orDash(f.high),
    low: orDash(f.low),
    volume: formatInteger(f.volume),
    openInterest: formatInteger(f.openInterest),
    settlementPrice: orDash(f.settlementPrice),
  };
}

/** Only the categories with something in them — each one is a chip. */
function toRelated(r: Related, lang: Locale): StockRelatedProducts {
  const yuanta = r.drs.find((d) => d.issuedByYuanta);
  const others = r.drs.filter((d) => d !== yuanta);
  const global = r.structuredProducts.filter((p) => p.desk === "GLOBAL_STRUCTURED");
  const thai = r.structuredProducts.filter((p) => p.desk === "THAI_STRUCTURED");
  const sum = (pick: (f: Related["futures"][number]) => number) =>
    formatInteger(r.futures.reduce((total, f) => total + pick(f), 0));
  const related: StockRelatedProducts = {};
  if (r.drs.length)
    related.dr = { yuanta: yuanta ? drRow(yuanta) : null, others: others.map(drRow) };
  if (r.futures.length) {
    related.derivative = {
      contracts: r.futures.map(futureRow),
      totals: { volume: sum((f) => f.volume), openInterest: sum((f) => f.openInterest) },
      updated: catalogStamp(r.asOf, "long"),
    };
  }
  if (global.length) related.structured = global.map((p) => toStructuredProduct(p, lang));
  if (thai.length) related.thaiStructured = thai.map(toThaiStructuredProduct);
  if (r.fixedIncomeBonds.length) {
    related.fixedIncome = r.fixedIncomeBonds.map((b) => toFixedIncomeBond(b, lang));
  }
  if (r.globalBonds.length) related.globalBond = r.globalBonds.map(toGlobalBondRow);
  if (r.funds.length) related.mutualFund = r.funds.map(toMutualFund);
  return related;
}

/**
 * The tab's chips and cards. A category the BFF could not load (`unavailable`)
 * arrives empty and gets no chip — the tab has no per-category error state.
 */
export const stockRelatedProductsEndpoint = defineEndpoint("stock-related-products", {
  mock: (symbol: string, _lang: Locale): StockRelatedProducts | null => getRelatedProducts(symbol),
  http: async (signal, symbol: string, lang: Locale): Promise<StockRelatedProducts | null> => {
    const related = await orNull(
      apiFetch(`${securityPath(symbol)}/related-products`, { schema: relatedSchema, signal }),
    );
    return related ? toRelated(related, lang) : null;
  },
});

// ── Company events ───────────────────────────────────────────────────────────

const actionsSchema = z.object({
  data: z.array(
    z.object({
      type: z.string(),
      exDate: z.string(),
      record: z.array(z.array(z.object({ label: z.string(), value: z.string() }))),
    }),
  ),
});

const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** The fixture's sample month — mock mode opens there. */
const FIXTURE_EVENTS = getStockCompanyEvents("");

/**
 * Where the Company calendar opens and which day it rings as today: the
 * fixture's April 2026 in mock mode (its events hang off that month), the real
 * date against the backend.
 */
export function companyCalendarStart(): { month: Date; today: Date } {
  if (stockCompanyEventsEndpoint.isMock) {
    const { year, month } = FIXTURE_EVENTS.initialMonth;
    return { month: new Date(year, month, 1), today: new Date(2026, 3, 30) };
  }
  const now = new Date();
  return { month: new Date(now.getFullYear(), now.getMonth(), 1), today: now };
}

/**
 * One month of the calendar: every action whose ex-date falls in the grid's
 * six weeks. An action on a day outside the month (the grid's leading and
 * trailing days) is muted, like the day itself.
 */
export const stockCompanyEventsEndpoint = defineEndpoint("stock-company-events", {
  mock: (symbol: string, _year: number, _month: number): StockCompanyEvents | null =>
    getStockCompanyEvents(symbol),
  http: async (
    signal,
    symbol: string,
    year: number,
    month: number,
  ): Promise<StockCompanyEvents | null> => {
    const days = monthGrid(new Date(year, month, 1));
    const list = await orNull(
      apiFetch(`${securityPath(symbol)}/corporate-actions`, {
        query: { from: isoDay(days[0]!), to: isoDay(days[days.length - 1]!) },
        schema: actionsSchema,
        signal,
      }),
    );
    if (!list) return null;
    const markersByDay: Record<string, CorporateCalendarMarker[]> = {};
    for (const action of list.data) {
      const [y, m, d] = action.exDate.split("-").map(Number);
      const day = new Date(y!, m! - 1, d!);
      const marker: CorporateCalendarMarker = {
        kind: action.type,
        label: `${action.type} : ${symbol}`,
        ...(day.getMonth() !== month || day.getFullYear() !== year ? { muted: true } : {}),
        detail: action.record,
      };
      (markersByDay[dayKey(day)] ??= []).push(marker);
    }
    return { initialMonth: { year, month }, markersByDay };
  },
});
