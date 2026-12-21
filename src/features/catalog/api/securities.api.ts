/**
 * One stock's Market Info — `GET /securities/{symbol}` with `/depth` (the page
 * resource) and `/price-series` (the chart) in http mode, the stock detail
 * fixture in mock mode.
 *
 * The page reads one `StockProductDetail`, so the quote and the order book are
 * fetched together and polled together (Tier "Poll 5 s"). The numbers become
 * the screen's text here; the exchange mark is the portal's own asset.
 */

import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { ApiError } from "@/lib/api/errors";
import { apiFetch } from "@/lib/api/http";
import { formatDecimal, formatInteger } from "@/lib/format/number";
import { catalogStamp } from "@/lib/format/catalog-stamp";
import { MARKET_CATALOG, type MarketStatusValue } from "@/features/catalog/stock/lib/stock-data";
import {
  getStockProductDetail,
  getStockQuoteHistory,
  type AdvanceStat,
  type OrderBookLevel,
  type QuotePoint,
  type StockChartRange,
  type StockProductDetail,
  type TimeSalesRow,
  type VolumeAnalysisData,
} from "@/features/catalog/stock/lib/stock-product-detail-data";
import {
  changeText,
  compactText,
  priceText,
  trendOf,
} from "@/features/catalog/stock/lib/quote-text";

// ── Shapes ───────────────────────────────────────────────────────────────────

const moneySchema = z.object({ amount: z.string(), currency: z.string() });

const securitySchema = z.object({
  symbol: z.string(),
  name: z.string(),
  market: z.string(),
  featured: z.boolean().optional(),
  tradingStatus: z.string(),
  quote: z.object({
    price: z.string(),
    currency: z.string(),
    change: z.string(),
    changePct: z.number(),
  }),
  dayLow: z.string(),
  dayHigh: z.string(),
  volume: z.number(),
  value: moneySchema,
  marketCap: moneySchema.nullish(),
  stats: z.object({
    open: z.string().optional(),
    prevClose: z.string().optional(),
    floor: z.string().optional(),
    ceiling: z.string().optional(),
    avgVolume10d: z.number().optional(),
    week52Low: z.string().optional(),
    week52High: z.string().optional(),
    turnoverRatioPct: z.number().nullish(),
    freeFloatPct: z.number().nullish(),
    freeFloatShares: z.number().nullish(),
    turnover: moneySchema.nullish(),
    lotSize: z.number().optional(),
    totalShares: z.number().optional(),
    pe: z.number().nullish(),
    pb: z.number().nullish(),
    dividendPerShare: z.string().nullish(),
    dividendYieldPct: z.number().nullish(),
    marginRatePct: z.number().nullish(),
  }),
  lastUpdated: z.string(),
});
type Security = z.infer<typeof securitySchema>;

const levelSchema = z.object({ price: z.string(), volume: z.number() });

const depthSchema = z.object({
  bids: z.array(levelSchema),
  offers: z.array(levelSchema),
  trades: z.array(
    z.object({
      at: z.string(),
      price: z.string(),
      volume: z.number(),
      side: z.enum(["BUY", "SELL"]),
    }),
  ),
  volumeByPrice: z.array(
    z.object({
      price: z.string(),
      buyVolume: z.number(),
      sellVolume: z.number(),
      otherVolume: z.number(),
    }),
  ),
});
type Depth = z.infer<typeof depthSchema>;

const seriesSchema = z.object({
  points: z.array(z.object({ t: z.string(), price: z.number() })),
});

// ── Mapping ──────────────────────────────────────────────────────────────────

/** The status tag's nine labels, matched on the feed's code ("PRE_OPEN" → "Pre-Open"). */
const STATUS_LABELS: MarketStatusValue[] = [
  "Pre-Open",
  "Open",
  "Pre-Close",
  "Closed",
  "Suspend",
  "Halt",
  "Expired",
  "Intermission",
  "Break",
];
const statusCode = (label: string) => label.toUpperCase().replace(/[^A-Z]+/g, "_");

/** A code the tag has no style for reads as closed — the neutral grey tag (Q-PC-14). */
function statusOf(code: string): MarketStatusValue {
  return STATUS_LABELS.find((label) => statusCode(label) === statusCode(code)) ?? "Closed";
}

/** Exchange marks are the portal's assets; an exchange it has none for gets the SET mark. */
const EXCHANGE_ICON = new Map(
  Object.values(MARKET_CATALOG).map((c) => [c.exchange, c.exchangeIcon] as const),
);

const DASH = "-";
const orDash = <T>(value: T | null | undefined, text: (v: T) => string) =>
  value === null || value === undefined ? DASH : text(value);
const pctText = (n: number) => `${formatDecimal(n, 2)}%`;
const ratioText = (n: number) => formatDecimal(n, 2);

/** The Advance sheet: the 52-week meter with today's range on it, and the stats columns. */
function advance(s: Security): StockProductDetail["advance"] {
  const low = Number(s.stats.week52Low ?? s.dayLow);
  const high = Number(s.stats.week52High ?? s.dayHigh);
  const span = high - low || 1;
  const dayLow = Number(s.dayLow);
  const dayHigh = Number(s.dayHigh);
  const clamp = (n: number) => Math.min(100, Math.max(0, n));
  const left = clamp(((dayLow - low) / span) * 100);
  const st = s.stats;
  const stat = (key: string, value: string): AdvanceStat => ({ key, value });
  return {
    rangeLow: priceText(String(low)),
    rangeHigh: priceText(String(high)),
    dayMarkLow: priceText(s.dayLow),
    dayMarkHigh: priceText(s.dayHigh),
    dayBarLeftPct: left,
    dayBarWidthPct: Math.max(1, Math.min(100 - left, ((dayHigh - dayLow) / span) * 100)),
    left: [
      stat("volume", compactText(s.volume)),
      stat("open", orDash(st.open, priceText)),
      stat("floor", orDash(st.floor, priceText)),
      stat("avgVol10d", orDash(st.avgVolume10d, compactText)),
      stat("week52Low", orDash(st.week52Low, priceText)),
      stat("turnoverRatio", orDash(st.turnoverRatioPct, pctText)),
      stat("freeFloatPct", orDash(st.freeFloatPct, pctText)),
      // The design prints the board lot with two decimals ("100.00").
      stat(
        "lotSize",
        orDash(st.lotSize, (n) => formatDecimal(n, 2)),
      ),
      stat("pe", orDash(st.pe, ratioText)),
      stat("dividend", orDash(st.dividendPerShare, priceText)),
      stat("marginRate", orDash(st.marginRatePct, pctText)),
    ],
    right: [
      stat("value", compactText(Number(s.value.amount))),
      stat("preClose", orDash(st.prevClose, priceText)),
      stat("ceiling", orDash(st.ceiling, priceText)),
      stat(
        "mktCap",
        orDash(s.marketCap, (m) => compactText(Number(m.amount))),
      ),
      stat("week52High", orDash(st.week52High, priceText)),
      stat(
        "turnover",
        orDash(st.turnover, (m) => compactText(Number(m.amount))),
      ),
      stat("freeFloat", orDash(st.freeFloatShares, compactText)),
      stat("totalShares", orDash(st.totalShares, compactText)),
      stat("pb", orDash(st.pb, ratioText)),
      stat("dividendYield", orDash(st.dividendYieldPct, pctText)),
    ],
  };
}

/** Bars are each level's volume against the largest level on either side. */
function levels(book: Depth["bids"], max: number): OrderBookLevel[] {
  return book.map((l) => ({
    volume: formatInteger(l.volume),
    price: priceText(l.price),
    barPct: max > 0 ? Math.round((l.volume / max) * 100) : 0,
  }));
}

const BANGKOK_MS = 7 * 60 * 60 * 1000;
/** "2026-04-29T20:40:53Z" → "03:40:53", Bangkok time. */
const clock = (iso: string) => new Date(Date.parse(iso) + BANGKOK_MS).toISOString().slice(11, 19);

/**
 * Time & Sales: the price green at or above the previous close, red below;
 * the volume green for a buyer-initiated trade, red for a seller-initiated one.
 */
function trades(depth: Depth, prevClose: number): TimeSalesRow[] {
  return depth.trades.map((t) => ({
    time: clock(t.at),
    price: priceText(t.price),
    priceTone: Number(t.price) >= prevClose ? "up" : "down",
    volume: formatInteger(t.volume),
    volumeTone: t.side === "BUY" ? "up" : "down",
    side: t.side === "BUY" ? "Buy" : "Sell",
  }));
}

const NICE_STEPS = [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100];

/**
 * Volume by price, in millions, on an axis of five even steps. The price axis
 * labels only the prices on a quarter-baht step (51.25, 50.25, 49.50 — the
 * Figma sample's three labels), so the in-between prices don't crowd it.
 */
function volumeAnalysis(depth: Depth): VolumeAnalysisData {
  const M = 1e6;
  const totals = depth.volumeByPrice.map((r) => (r.buyVolume + r.sellVolume + r.otherVolume) / M);
  const top = Math.max(0, ...totals);
  const step = NICE_STEPS.find((s) => s * 5 >= top) ?? Math.ceil(top / 5);
  return {
    maxVolumeM: step * 5,
    axisTicks: Array.from({ length: 6 }, (_, i) => (i === 0 ? "0" : `${step * i}M`)),
    rows: depth.volumeByPrice.map((r) => ({
      price: priceText(r.price),
      showPrice: Math.round(Number(r.price) * 100) % 25 === 0 || undefined,
      segments: (
        [
          { kind: "buy", volumeM: r.buyVolume / M },
          { kind: "neutral", volumeM: r.otherVolume / M },
          { kind: "sell", volumeM: r.sellVolume / M },
        ] as const
      ).filter((s) => s.volumeM > 0),
    })),
  };
}

function toDetail(s: Security, depth: Depth): StockProductDetail {
  const pct = s.quote.changePct;
  const prevClose = Number(s.stats.prevClose ?? Number(s.quote.price) - Number(s.quote.change));
  const max = Math.max(0, ...depth.bids.map((l) => l.volume), ...depth.offers.map((l) => l.volume));
  const best = (l: Depth["bids"][number] | undefined) =>
    l
      ? { price: priceText(l.price), volume: formatInteger(l.volume) }
      : { price: DASH, volume: DASH };
  return {
    symbol: s.symbol,
    name: s.name,
    featured: s.featured ?? false,
    status: statusOf(s.tradingStatus),
    price: priceText(s.quote.price),
    currency: s.quote.currency,
    changeAmount: changeText(s.quote.change),
    // The quote block prints the sign in its own slot.
    changePercent: `${formatDecimal(Math.abs(pct), 2)}%`,
    trend: trendOf(pct),
    lastUpdated: catalogStamp(s.lastUpdated, "long"),
    volume: compactText(s.volume),
    value: compactText(Number(s.value.amount)),
    marketCap: orDash(s.marketCap, (m) => compactText(Number(m.amount))),
    dayLow: priceText(s.dayLow),
    dayHigh: priceText(s.dayHigh),
    market: s.market,
    marketIcon: EXCHANGE_ICON.get(s.market) ?? MARKET_CATALOG.th.exchangeIcon,
    bestBid: best(depth.bids[0]),
    bestOffer: best(depth.offers[0]),
    bidLevels: levels(depth.bids, max),
    offerLevels: levels(depth.offers, max),
    trades: trades(depth, prevClose),
    volumeAnalysis: volumeAnalysis(depth),
    advance: advance(s),
  };
}

const securityPath = (symbol: string) => `/securities/${encodeURIComponent(symbol)}`;

/** A 404 is "no such stock" (`null`), anything else an error. */
async function orNull<T>(request: Promise<T>): Promise<T | null> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

// ── Endpoints ────────────────────────────────────────────────────────────────

export const stockProductDetailEndpoint = defineEndpoint("stock-product-detail", {
  mock: (id: string): StockProductDetail | null => getStockProductDetail(id),
  http: async (signal, id: string): Promise<StockProductDetail | null> => {
    // The route segment is shared with index pages, which are never stocks.
    if (!id.trim() || id.startsWith("index-")) return null;
    const [security, depth] = await Promise.all([
      orNull(apiFetch(securityPath(id), { schema: securitySchema, signal })),
      orNull(apiFetch(`${securityPath(id)}/depth`, { schema: depthSchema, signal })),
    ]);
    return security && depth ? toDetail(security, depth) : null;
  },
});

/** The chart of one range, oldest point first. */
export const stockPriceSeriesEndpoint = defineEndpoint("stock-price-series", {
  mock: (symbol: string, range: StockChartRange): QuotePoint[] => {
    const detail = getStockProductDetail(symbol);
    return detail ? getStockQuoteHistory(detail, range) : [];
  },
  http: async (signal, symbol: string, range: StockChartRange): Promise<QuotePoint[]> => {
    const { points } = await apiFetch(`${securityPath(symbol)}/price-series`, {
      query: { range },
      schema: seriesSchema,
      signal,
    });
    return points.map((p) => ({ t: Date.parse(p.t), price: p.price }));
  },
});
