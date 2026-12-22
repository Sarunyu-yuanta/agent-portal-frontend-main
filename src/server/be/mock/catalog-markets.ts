/**
 * Mock backend — market data for the Stock tab (docs/api/openapi/upstream/paths/catalog.yaml):
 * `GET /v1/markets/{market}/overview`, `/v1/market-indices/{indexId}/constituents`,
 * `/v1/market-sectors/{sectorId}/constituents`, `/v1/depositary-receipts`, `/v1/etfs`.
 *
 * Every figure comes from the Stock tab's fixtures (`stock-data.ts` and the
 * index / sector drill-in modules), turned into the contract's shape: numbers
 * instead of "+0.61%", one entry per symbol in a member list, and a real
 * member count instead of the screens' placeholder "50 Lists" / "260 Lists".
 *
 * Ids are the portal's own route slugs — `index-th-set`, `resources`,
 * `us-energy` (US sectors carry the prefix because `industrials` and
 * `financials` exist in both taxonomies, and a sector id is unique).
 */

import type { Up } from "@/server/contract";
import {
  MARKET_CATALOG,
  CROSS_SELL_COUNTRY,
  CROSS_SELL_ISSUER,
  STOCK_CROSS_SELL_DETAIL_ROWS,
  STOCK_DR_ROWS,
  STOCK_ETF_ROWS,
  US_LOGOS,
  type CrossSellRow,
  type MarketId,
  type MarketIndex,
  type SectorRow,
  type StockRow,
} from "@/features/catalog/stock/lib/stock-data";
import {
  INDEX_DESCRIPTIONS,
  INDEX_MEMBERS,
  slugOf,
} from "@/features/catalog/stock/lib/stock-index-data";
import {
  RESOURCES_STOCKS,
  SET_SECTOR_DESCRIPTIONS,
  US_SECTOR_DESCRIPTIONS,
  US_SECTOR_STOCKS,
} from "@/features/catalog/stock/lib/stock-industry-sector-data";
import { requireAccessToken } from "./auth";
import { cursorPage, ok, problem, type MockContext, type MockRoutes } from "./router";

type Market = Up<"Market">;
type Quote = Up<"Quote">;
type IndexQuote = Up<"IndexQuote">;
type SectorQuote = Up<"SectorQuote">;
type ListedProduct = Up<"ListedProduct">;

const MARKETS: Record<Market, MarketId> = { TH: "th", US: "us" };

/**
 * When the source last refreshed each board — the fixture's "30 Apr 2025 -
 * 09:22" (Thai) and "29 Apr 2025 - 16:00" (US index cards) in Bangkok time.
 */
const AS_OF: Record<MarketId, string> = {
  th: "2025-04-30T02:22:00Z",
  us: "2025-04-29T09:00:00Z",
};

const CURRENCY: Record<MarketId, string> = { th: "THB", us: "USD" };

// ── Fixture strings → contract numbers ──────────────────────────────────────

/** "1,320.45" → "1320.45" · "+30.75" → "30.75" · "-0.56" → "-0.56". */
function decimal(text: string): string {
  const cleaned = text.replace(/[,%+\s]/g, "");
  const n = Number(cleaned);
  if (!Number.isFinite(n)) throw new Error(`not a number: ${text}`);
  return cleaned.startsWith("-") ? cleaned : cleaned.replace(/^0+(?=\d)/, "");
}

/** "+0.61%" → 0.61 · "-20.00%" → -20 · "0.00" → 0. */
const percent = (text: string) => Number(text.replace(/[,%+\s]/g, ""));

function stockQuote(row: StockRow, market: MarketId): Quote {
  return {
    symbol: row.symbol,
    name: row.name,
    logoUrl: row.logo ?? (market === "us" ? (US_LOGOS[row.symbol] ?? null) : null),
    price: decimal(row.price),
    currency: CURRENCY[market],
    change: decimal(row.changeAmount),
    changePct: percent(row.changePercent),
    sparkline: row.series,
  };
}

function listedQuote(row: CrossSellRow, market: MarketId): Quote {
  return {
    symbol: row.symbol,
    name: row.subtitle,
    logoUrl: null,
    price: decimal(row.price),
    currency: row.currency ?? CURRENCY[market],
    change: decimal(row.changeAmount),
    changePct: percent(row.changePercent),
    sparkline: row.series,
  };
}

const indexId = (market: MarketId, code: string) => `index-${market}-${slugOf(code)}`;

function indexQuote(index: MarketIndex, market: MarketId): IndexQuote {
  return {
    indexId: indexId(market, index.code),
    code: index.code,
    name: null,
    description: INDEX_DESCRIPTIONS[slugOf(index.code)] ?? null,
    price: decimal(index.price),
    change: decimal(index.changeAmount),
    changePct: percent(index.changePercent),
    sparkline: index.series,
  };
}

const sectorId = (market: MarketId, id: string) => (market === "us" ? `us-${id}` : id);

/**
 * A sector as the list row reports it. The heatmap-only overrides in the
 * fixture (a tile labelled "Resources" for US Energy, a tile figure that
 * differs from the row's) are design copy, not data, and have no field.
 */
function sectorQuote(sector: SectorRow, market: MarketId): SectorQuote {
  const descriptions = market === "us" ? US_SECTOR_DESCRIPTIONS : SET_SECTOR_DESCRIPTIONS;
  return {
    sectorId: sectorId(market, sector.id),
    name: sector.name,
    description: descriptions[sector.id] ?? null,
    change: decimal(sector.changeAmount),
    changePct: percent(sector.changePercent),
    weightPct: null,
  };
}

/** One entry per symbol, the first the fixture lists. */
function uniqueBySymbol<T extends { symbol: string }>(rows: readonly T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => !seen.has(row.symbol) && !!seen.add(row.symbol));
}

// ── Members ─────────────────────────────────────────────────────────────────

type Board<H> = { market: MarketId; header: H; members: Quote[] };

function indexBoard(id: string): Board<IndexQuote> | undefined {
  for (const market of Object.values(MARKETS)) {
    const index = MARKET_CATALOG[market].indices.find((i) => indexId(market, i.code) === id);
    if (index) {
      return {
        market,
        header: indexQuote(index, market),
        members: uniqueBySymbol(INDEX_MEMBERS[market]).map((r) => stockQuote(r, market)),
      };
    }
  }
  return undefined;
}

/**
 * Every Thai sector page lists the Resources stocks and every US one the US
 * tickers — the fixture's own placeholder members.
 */
function sectorBoard(id: string): Board<SectorQuote> | undefined {
  for (const market of Object.values(MARKETS)) {
    const sector = MARKET_CATALOG[market].sectors.find((s) => sectorId(market, s.id) === id);
    if (sector) {
      const rows = market === "us" ? US_SECTOR_STOCKS : RESOURCES_STOCKS;
      return {
        market,
        header: sectorQuote(sector, market),
        members: uniqueBySymbol(rows).map((r) => stockQuote(r, market)),
      };
    }
  }
  return undefined;
}

const SORTS = ["symbol", "-changePct", "changePct"] as const;

function invalid(ctx: MockContext, field: string, message: string) {
  return problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
    errors: [{ field, code: "INVALID", message }],
  });
}

function sorted(members: Quote[], ctx: MockContext): Quote[] {
  const sort = ctx.query?.sort === undefined ? "symbol" : String(ctx.query.sort);
  if (!(SORTS as readonly string[]).includes(sort)) {
    throw invalid(ctx, "sort", "sort must be symbol, -changePct or changePct");
  }
  if (sort === "symbol") return [...members].sort((a, b) => a.symbol.localeCompare(b.symbol));
  const direction = sort === "-changePct" ? -1 : 1;
  return [...members].sort(
    (a, b) => direction * (a.changePct - b.changePct) || a.symbol.localeCompare(b.symbol),
  );
}

function constituents<H>(board: Board<H>, ctx: MockContext) {
  return ok({
    header: board.header,
    ...cursorPage(sorted(board.members, ctx), ctx.query, ctx.requestId),
    asOf: AS_OF[board.market],
  });
}

// ── DRs and ETFs ────────────────────────────────────────────────────────────

/**
 * The DR / ETF pages' cards. The fixture backs both pages with the same rows
 * (the design reuses the DR cards on the ETF page), so both lists hold them.
 */
const LISTED: ListedProduct[] = uniqueBySymbol(STOCK_CROSS_SELL_DETAIL_ROWS).map((row) => ({
  ...listedQuote(row, "th"),
  issuerId: CROSS_SELL_ISSUER.issuerId,
  issuer: CROSS_SELL_ISSUER.name,
  country: CROSS_SELL_COUNTRY[row.symbol] ?? "US",
}));

/** `a,b` → `["a", "b"]`; absent or empty → no filter. */
const listQuery = (value: unknown) =>
  value === undefined || value === null || value === ""
    ? undefined
    : String(value)
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean);

function listed(ctx: MockContext) {
  requireAccessToken(ctx);
  const issuers = listQuery(ctx.query?.issuerId);
  const countries = listQuery(ctx.query?.country)?.map((c) => c.toUpperCase());
  const rows = LISTED.filter(
    (p) =>
      (!issuers || issuers.includes(p.issuerId)) && (!countries || countries.includes(p.country)),
  );
  // The choices cover the whole market, whatever was filtered.
  const facets = {
    issuers: [...new Map(LISTED.map((p) => [p.issuerId, p.issuer])).entries()]
      .map(([issuerId, name]) => ({ issuerId, name }))
      .sort((x, y) => x.name.localeCompare(y.name)),
    countries: [...new Set(LISTED.map((p) => p.country))].sort(),
  };
  return ok({ ...cursorPage(rows, ctx.query, ctx.requestId), asOf: AS_OF.th, facets });
}

// ── Routes ──────────────────────────────────────────────────────────────────

export const catalogMarketRoutes: MockRoutes = {
  "GET /markets/{market}/overview": (ctx) => {
    requireAccessToken(ctx);
    const market = MARKETS[ctx.params.market as Market];
    if (!market) throw invalid(ctx, "market", "market must be TH or US");
    const catalog = MARKET_CATALOG[market];
    const quotes = (rows: StockRow[]) => rows.map((r) => stockQuote(r, market));
    return ok({
      market: ctx.params.market,
      status: "OPEN",
      indices: catalog.indices.map((i) => indexQuote(i, market)),
      topGainers: quotes(catalog.topGain),
      topLosers: quotes(catalog.topLoss),
      topPicks: quotes(catalog.topPick),
      sectors: catalog.sectors.map((s) => sectorQuote(s, market)),
      ...(market === "th"
        ? {
            drs: STOCK_DR_ROWS.map((r) => listedQuote(r, market)),
            etfs: STOCK_ETF_ROWS.map((r) => listedQuote(r, market)),
          }
        : {
            etfGainers: catalog.etfGain.map((r) => listedQuote(r, market)),
            etfLosers: catalog.etfLoss.map((r) => listedQuote(r, market)),
          }),
      asOf: AS_OF[market],
    });
  },

  "GET /market-indices/{indexId}/constituents": (ctx) => {
    requireAccessToken(ctx);
    const board = indexBoard(ctx.params.indexId ?? "");
    if (!board) throw problem(404, "PRODUCT_NOT_FOUND", "Index not found", ctx.requestId);
    return constituents(board, ctx);
  },

  "GET /market-sectors/{sectorId}/constituents": (ctx) => {
    requireAccessToken(ctx);
    const board = sectorBoard(ctx.params.sectorId ?? "");
    if (!board) throw problem(404, "PRODUCT_NOT_FOUND", "Sector not found", ctx.requestId);
    return constituents(board, ctx);
  },

  "GET /depositary-receipts": listed,
  "GET /etfs": listed,
};
