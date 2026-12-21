/**
 * Mock backend — one stock's Market Info (docs/api/openapi/upstream/paths/catalog.yaml):
 * `GET /v1/securities/{symbol}`, `/depth`, `/price-series`, `/related-products`
 * and `/corporate-actions`.
 *
 * Every figure comes from the stock detail fixture (`getStockProductDetail`,
 * which dresses every known symbol in CPALL's Figma sample), turned back into
 * the contract's numbers: "31.10M" → 31100000, "458.13B" → a THB amount. Where
 * the fixture prints one figure twice with two values (the quote's volume and
 * the Advance sheet's, the day's range and the 52-week meter's marks) the
 * contract has one field, and the quote's figure is the one sent.
 */

import type { Up } from "@/server/contract";
import {
  getRelatedProducts,
  getStockProductDetail,
  getStockQuoteHistory,
  STOCK_CHART_RANGES,
  type AdvanceStat,
  type RelatedDrRow,
  type RelatedFutureContract,
  type StockChartRange,
  type StockProductDetail,
} from "@/features/catalog/stock/lib/stock-product-detail-data";
import {
  getStockCompanyEvents,
  type CorporateCalendarMarker,
} from "@/features/catalog/stock/lib/stock-company-data";
import { GLOBAL_BOND_ISSUERS } from "@/features/catalog/global-bond/lib/global-bond-data";
import { requireAccessToken } from "./auth";
import { ok, problem, type MockContext, type MockRoutes } from "./router";

type SecurityDetail = Up<"SecurityDetail">;
type MarketDepth = Up<"MarketDepth">;
type RelatedProducts = Up<"RelatedProducts">;
type CorporateAction = Up<"CorporateAction">;

/** The fixture's "Last updated 30 April 2026 - 09:22", Bangkok time. */
const LAST_UPDATED = "2026-04-30T02:22:00Z";
/** The trades' day — the fixture prints only a time. */
const TRADE_DAY = "2026-04-30";

const SCALE: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };

/** "31.10M" → 31100000 · "3,129,800" → 3129800 · "-" → null. */
function quantity(text: string): number | null {
  const m = /^(-?[\d,]+(?:\.\d+)?)([KMBT])?$/.exec(text.trim());
  if (!m) return null;
  return Math.round(Number(m[1]!.replace(/,/g, "")) * (m[2] ? SCALE[m[2]]! : 1));
}

/** "50.50" → "50.50" · "-0.50" → "-0.50" · "1,320.45" → "1320.45". */
const decimal = (text: string) => text.replace(/[,+\s]/g, "");

/** "0.73%" → 0.73 · "-" → null. */
function percent(text: string): number | null {
  const n = Number(text.replace(/[%,\s]/g, ""));
  return text.trim() === "-" || !Number.isFinite(n) ? null : n;
}

const money = (amount: number | null, currency: string) =>
  amount === null ? null : { amount: amount.toFixed(2), currency };

function stats(advance: StockProductDetail["advance"]): Record<string, string> {
  const all: AdvanceStat[] = [...advance.left, ...advance.right];
  return Object.fromEntries(all.map((s) => [s.key, s.value]));
}

function securityDetail(d: StockProductDetail): SecurityDetail {
  const s = stats(d.advance);
  const sign = d.trend === "down" ? -1 : 1;
  const changePct = d.trend === "flat" ? 0 : sign * Math.abs(percent(d.changePercent) ?? 0);
  const int = (key: string) => quantity(s[key] ?? "-") ?? undefined;
  const dec = (key: string) => (s[key] && s[key] !== "-" ? decimal(s[key]) : undefined);
  const pct = (key: string) => (s[key] ? percent(s[key]) : null);
  return {
    symbol: d.symbol,
    name: d.name,
    market: d.market,
    featured: d.featured,
    tradingStatus: d.status.toUpperCase().replace(/-/g, "_"),
    quote: {
      symbol: d.symbol,
      name: d.name,
      logoUrl: null,
      price: decimal(d.price),
      currency: d.currency,
      change: decimal(d.changeAmount),
      changePct,
    },
    dayLow: decimal(d.dayLow),
    dayHigh: decimal(d.dayHigh),
    volume: quantity(d.volume) ?? 0,
    value: money(quantity(d.value), d.currency)!,
    marketCap: money(quantity(d.marketCap), d.currency),
    stats: {
      open: dec("open"),
      prevClose: dec("preClose"),
      floor: dec("floor"),
      ceiling: dec("ceiling"),
      avgVolume10d: int("avgVol10d"),
      week52Low: dec("week52Low"),
      week52High: dec("week52High"),
      turnoverRatioPct: pct("turnoverRatio"),
      freeFloatPct: pct("freeFloatPct"),
      freeFloatShares: quantity(s.freeFloat ?? "-"),
      turnover: money(quantity(s.turnover ?? "-"), d.currency),
      lotSize: s.lotSize ? Math.round(Number(decimal(s.lotSize))) : undefined,
      totalShares: int("totalShares"),
      pe: pct("pe"),
      pb: pct("pb"),
      dividendPerShare: dec("dividend") ?? null,
      dividendYieldPct: pct("dividendYield"),
      marginRatePct: pct("marginRate"),
    },
    lastUpdated: LAST_UPDATED,
  };
}

function depth(d: StockProductDetail): MarketDepth {
  const level = (l: { price: string; volume: string }) => ({
    price: decimal(l.price),
    volume: quantity(l.volume) ?? 0,
  });
  const millions = (kind: string, row: StockProductDetail["volumeAnalysis"]["rows"][number]) =>
    Math.round((row.segments.find((s) => s.kind === kind)?.volumeM ?? 0) * 1e6);
  return {
    symbol: d.symbol,
    // The fixture's best bid / offer are a separate pair from its ten levels;
    // the contract's book is the levels, best first.
    bids: d.bidLevels.map(level),
    offers: d.offerLevels.map(level),
    trades: d.trades.map((t) => ({
      at: new Date(Date.parse(`${TRADE_DAY}T${t.time}+07:00`)).toISOString().replace(".000", ""),
      price: decimal(t.price),
      volume: quantity(t.volume) ?? 0,
      side: t.side === "Buy" ? "BUY" : "SELL",
    })),
    volumeByPrice: d.volumeAnalysis.rows.map((row) => ({
      price: decimal(row.price),
      buyVolume: millions("buy", row),
      sellVolume: millions("sell", row),
      otherVolume: millions("neutral", row),
    })),
    asOf: LAST_UPDATED,
  };
}

// ── Related products ────────────────────────────────────────────────────────

/** The futures feed's "16 July2026 - 10:30", Bangkok time. */
const RELATED_AS_OF = "2026-07-16T03:30:00Z";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "27 June 68" (Thai year, two digits) → "2025-06-27". */
function thaiShortDate(text: string): string {
  const [d, month, yy] = text.trim().split(/\s+/);
  const year = 2500 + Number(yy) - 543;
  const m = MONTHS.indexOf(month!.slice(0, 3)) + 1;
  return `${year}-${String(m).padStart(2, "0")}-${d!.padStart(2, "0")}`;
}

/** "DR on XIAOMI Issued by BLS" → a DR quote issued by BLS. */
function relatedDr(row: RelatedDrRow): RelatedProducts["drs"][number] {
  const issuer = /Issued by (\S+)/.exec(row.subtitle)?.[1] ?? "";
  const change = decimal(row.changeAmount);
  const sign = Number(change) < 0 ? -1 : 1;
  return {
    symbol: row.symbol,
    name: row.subtitle,
    logoUrl: null,
    price: decimal(row.price),
    currency: "THB",
    change,
    // The fixture prints the percent unsigned; the contract's follows the change.
    changePct: Number(change) === 0 ? 0 : sign * (percent(row.changePercent) ?? 0),
    sparkline: row.series,
    issuer,
    issuedByYuanta: issuer.toUpperCase() === "YUANTA",
  };
}

function future(c: RelatedFutureContract): RelatedProducts["futures"][number] {
  const optional = (text: string) => (text.trim() === "-" ? undefined : decimal(text));
  return {
    symbol: c.symbol,
    initialMargin: money(quantity(c.im), "THB")!,
    lastPrice: decimal(c.lastPrice),
    change: decimal(c.change),
    changePct: percent(c.changePercent) ?? 0,
    lastTradingDay: thaiShortDate(c.lastTradingDay),
    open: optional(c.open),
    high: optional(c.high),
    low: optional(c.low),
    volume: quantity(c.volume) ?? 0,
    openInterest: quantity(c.openInterest) ?? 0,
    settlementPrice: c.settlementPrice.trim() === "-" ? null : decimal(c.settlementPrice),
  };
}

/** The fixture's cards, as the ids the BFF resolves. */
function relatedProducts(symbol: string): RelatedProducts {
  const r = getRelatedProducts(symbol);
  return {
    symbol,
    drs: r.dr ? [...(r.dr.yuanta ? [r.dr.yuanta] : []), ...r.dr.others].map(relatedDr) : [],
    futures: (r.derivative?.contracts ?? []).map(future),
    structuredProductIds: [
      ...(r.structured ?? []).map((p) => p.id),
      ...(r.thaiStructured ?? []).map((p) => p.productId),
    ],
    fixedIncomeBondIds: (r.fixedIncome ?? []).map((b) => b.id),
    // The fixture's rows are copies of the issuers' own bonds under other
    // names (decision log, Global bond); the same ISIN names the real one.
    globalBondIds: (r.globalBond ?? []).flatMap((row) => {
      const own = Object.values(GLOBAL_BOND_ISSUERS)
        .flatMap((issuer) => issuer.bonds)
        .find((b) => b.isin === row.isin);
      return own ? [own.id] : [];
    }),
    fundIds: (r.mutualFund ?? []).map((f) => f.id),
    asOf: RELATED_AS_OF,
  };
}

// ── Corporate actions ───────────────────────────────────────────────────────

/** "02/05/26" → "2026-05-02" · "-" → null. */
function dayMonthYear(text: string | undefined): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(text?.trim() ?? "");
  return m ? `20${m[3]}-${m[2]}-${m[1]}` : null;
}

/** `calendar-grid`'s key ("2026-3-29", zero-based month) → "2026-04-29". */
function isoDay(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return `${y}-${String(m! + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function corporateAction(exDate: string, marker: CorporateCalendarMarker): CorporateAction {
  const value = (label: string) => marker.detail.flat().find((r) => r.label === label)?.value;
  const dividend = /^([\d.]+) ([A-Z]{3})$/.exec(value("Dividend (per Share)") ?? "");
  return {
    type: marker.kind,
    exDate,
    recordDate: dayMonthYear(value("Record Date")),
    paymentDate: dayMonthYear(value("Payment Date")),
    dividendPerShare: dividend ? { amount: dividend[1]!, currency: dividend[2]! } : null,
    ratio: null,
    note: null,
    name: null,
    record: marker.detail,
  };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function dateParam(ctx: MockContext, name: "from" | "to"): string {
  const raw = String(ctx.query?.[name] ?? "");
  if (!DATE.test(raw) || Number.isNaN(Date.parse(raw))) {
    throw problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
      errors: [{ field: name, code: "INVALID", message: `${name} must be a date (YYYY-MM-DD)` }],
    });
  }
  return raw;
}

function find(ctx: MockContext): StockProductDetail {
  requireAccessToken(ctx);
  const detail = getStockProductDetail(ctx.params.symbol ?? "");
  if (!detail) throw problem(404, "PRODUCT_NOT_FOUND", "Security not found", ctx.requestId);
  return detail;
}

export const catalogSecurityRoutes: MockRoutes = {
  "GET /securities/{symbol}": (ctx) => ok(securityDetail(find(ctx))),

  "GET /securities/{symbol}/depth": (ctx) => ok(depth(find(ctx))),

  "GET /securities/{symbol}/price-series": (ctx) => {
    const detail = find(ctx);
    const range = String(ctx.query?.range ?? "");
    if (!(STOCK_CHART_RANGES as readonly string[]).includes(range)) {
      throw problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
        errors: [{ field: "range", code: "INVALID", message: "range must be 1D … 5Y" }],
      });
    }
    return ok({
      symbol: detail.symbol,
      range,
      points: getStockQuoteHistory(detail, range as StockChartRange).map((p) => ({
        t: new Date(p.t).toISOString().replace(".000", ""),
        price: p.price,
      })),
    });
  },

  "GET /securities/{symbol}/related-products": (ctx) => ok(relatedProducts(find(ctx).symbol)),

  "GET /securities/{symbol}/corporate-actions": (ctx) => {
    const { symbol } = find(ctx);
    const from = dateParam(ctx, "from");
    const to = dateParam(ctx, "to");
    if (from > to) {
      throw problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
        errors: [{ field: "to", code: "INVALID", message: "to must not be before from" }],
      });
    }
    const data = Object.entries(getStockCompanyEvents(symbol).markersByDay)
      .map(([key, markers]) => [isoDay(key), markers] as const)
      .filter(([day]) => day >= from && day <= to)
      .sort(([a], [b]) => a.localeCompare(b))
      .flatMap(([day, markers]) => markers.map((m) => corporateAction(day, m)));
    return ok({ symbol, data });
  },
};
