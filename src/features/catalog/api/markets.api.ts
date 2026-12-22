/**
 * Market data for the Stock tab — `GET /markets/{market}/overview`,
 * `/market-indices/{id}/constituents`, `/market-sectors/{id}/constituents`,
 * `/depositary-receipts` and `/etfs` in http mode, the Stock fixtures in mock
 * mode.
 *
 * The backend sends numbers ("1320.45", 0.61); the screens print the
 * fixture's text ("1,320.45", "+0.61%"), so the mapping writes it. What is
 * layout rather than data — which cross-sell block a board shows, its heatmap
 * packing, the services strip, the index marks — stays the portal's own
 * (`MARKET_CATALOG`), keyed by market.
 */

import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { ApiError } from "@/lib/api/errors";
import { apiFetch } from "@/lib/api/http";
import { catalogStamp } from "@/lib/format/catalog-stamp";
import {
  MARKET_CATALOG,
  MARKET_LATEST_UPDATE,
  STOCK_CROSS_SELL_DETAIL_ROWS,
  CROSS_SELL_COUNTRY,
  CROSS_SELL_ISSUER,
  countryFilterOption,
  issuerFilterOption,
  type FilterChipOption,
  type CrossSellRow,
  type MarketCatalog,
  type MarketId,
  type MarketIndex,
  type MarketStatusValue,
  type MemberSource,
  type SectorRow,
  type StockCrossSellKind,
  type StockRow,
} from "@/features/catalog/stock/lib/stock-data";
import {
  changeText,
  percentText,
  priceText,
  trendOf,
} from "@/features/catalog/stock/lib/quote-text";
import {
  getMarketIndexPage,
  type MarketIndexPage,
} from "@/features/catalog/stock/lib/stock-index-data";
import {
  getIndustrySectorPage,
  type IndustrySectorPage,
} from "@/features/catalog/stock/lib/stock-industry-sector-data";

// ── Shapes ───────────────────────────────────────────────────────────────────

const quoteSchema = z.object({
  symbol: z.string(),
  name: z.string(),
  logoUrl: z.string().nullish(),
  price: z.string(),
  currency: z.string(),
  change: z.string(),
  changePct: z.number(),
  sparkline: z.array(z.number()).nullish(),
});
type Quote = z.infer<typeof quoteSchema>;

const indexQuoteSchema = z.object({
  indexId: z.string(),
  code: z.string(),
  name: z.string().nullish(),
  description: z.string().nullish(),
  price: z.string(),
  change: z.string(),
  changePct: z.number(),
  sparkline: z.array(z.number()),
});
type IndexQuote = z.infer<typeof indexQuoteSchema>;

const sectorQuoteSchema = z.object({
  sectorId: z.string(),
  name: z.string(),
  description: z.string().nullish(),
  change: z.string(),
  changePct: z.number(),
  weightPct: z.number().nullish(),
});
type SectorQuote = z.infer<typeof sectorQuoteSchema>;

const overviewSchema = z.object({
  market: z.enum(["TH", "US"]),
  status: z.enum(["PRE_OPEN", "OPEN", "INTERMISSION", "PRE_CLOSE", "CLOSED"]),
  indices: z.array(indexQuoteSchema),
  topGainers: z.array(quoteSchema),
  topLosers: z.array(quoteSchema),
  topPicks: z.array(quoteSchema),
  sectors: z.array(sectorQuoteSchema),
  drs: z.array(quoteSchema).nullish(),
  etfs: z.array(quoteSchema).nullish(),
  etfGainers: z.array(quoteSchema).nullish(),
  etfLosers: z.array(quoteSchema).nullish(),
  asOf: z.string(),
});
type Overview = z.infer<typeof overviewSchema>;

const pageSchema = z.object({ nextCursor: z.string().nullable(), total: z.number().optional() });

const constituentPageSchema = z.object({
  header: z.union([indexQuoteSchema, sectorQuoteSchema]),
  data: z.array(quoteSchema),
  page: pageSchema,
  asOf: z.string(),
});

const listedPageSchema = z.object({
  data: z.array(
    quoteSchema.extend({ issuerId: z.string(), issuer: z.string(), country: z.string() }),
  ),
  page: pageSchema,
  asOf: z.string(),
  facets: z.object({
    issuers: z.array(z.object({ issuerId: z.string(), name: z.string() })),
    countries: z.array(z.string()),
  }),
});

// ── Numbers → the screens' text ──────────────────────────────────────────────

function stockRow(quote: Quote, picks: ReadonlySet<string>): StockRow {
  return {
    symbol: quote.symbol,
    name: quote.name,
    price: priceText(quote.price),
    changeAmount: changeText(quote.change),
    changePercent: percentText(quote.changePct),
    trend: trendOf(quote.changePct),
    // The sparkle marks a Yuanta pick, wherever the stock is listed.
    featured: picks.has(quote.symbol),
    logo: quote.logoUrl ?? undefined,
    currency: quote.currency,
    series: quote.sparkline ?? [],
  };
}

function crossSellRow(quote: Quote): CrossSellRow {
  return {
    symbol: quote.symbol,
    subtitle: quote.name,
    price: priceText(quote.price),
    changeAmount: changeText(quote.change),
    changePercent: percentText(quote.changePct),
    trend: trendOf(quote.changePct),
    currency: quote.currency,
    series: quote.sparkline ?? [],
  };
}

/** Index marks are the portal's assets, by code; an index it has none for gets the shared mark. */
const INDEX_ICON = new Map(
  Object.values(MARKET_CATALOG).flatMap((c) => c.indices.map((i) => [i.code, i.icon] as const)),
);
const DEFAULT_INDEX_ICON = MARKET_CATALOG.th.indices[0]!.icon;

function marketIndex(quote: IndexQuote): MarketIndex {
  return {
    id: quote.indexId,
    code: quote.code,
    icon: INDEX_ICON.get(quote.code) ?? DEFAULT_INDEX_ICON,
    price: priceText(quote.price),
    changeAmount: changeText(quote.change),
    changePercent: percentText(quote.changePct),
    trend: trendOf(quote.changePct),
    series: quote.sparkline,
  };
}

/**
 * Sectors whose heatmap tile breaks the name over lines (the dictionary's
 * `sectorTileNames`); the others print their name as is.
 */
const WRAPPED_TILES: Record<MarketId, ReadonlySet<string>> = {
  th: new Set(["consumer-products", "agro-food"]),
  us: new Set(["consumer-discretionary", "consumer-staples", "communication-services"]),
};

/**
 * A sector row. `id` is the taxonomy's own id (its glyph and dictionary name);
 * the page it opens is the backend's `sectorId` — US ids carry the `us-`
 * prefix the portal's routes use for that taxonomy.
 */
function sectorRow(quote: SectorQuote, market: MarketId): SectorRow {
  const id = market === "us" ? quote.sectorId.replace(/^us-/, "") : quote.sectorId;
  return {
    id,
    slug: quote.sectorId,
    name: quote.name,
    changeAmount: changeText(quote.change),
    changePercent: percentText(quote.changePct),
    trend: trendOf(quote.changePct),
    size: "md",
    heatmapName: WRAPPED_TILES[market].has(id) ? quote.name : undefined,
  };
}

const MARKET_STATUS: Record<Overview["status"], MarketStatusValue> = {
  PRE_OPEN: "Pre-Open",
  OPEN: "Open",
  INTERMISSION: "Intermission",
  PRE_CLOSE: "Pre-Close",
  CLOSED: "Closed",
};

const MARKET_PARAM: Record<MarketId, Overview["market"]> = { th: "TH", us: "US" };

function toCatalog(market: MarketId, o: Overview): MarketCatalog {
  const layout = MARKET_CATALOG[market];
  const picks = new Set(o.topPicks.map((q) => q.symbol));
  const stamp = catalogStamp(o.asOf);
  return {
    status: MARKET_STATUS[o.status],
    indices: o.indices.map(marketIndex),
    indicesUpdatedAt: stamp,
    updatedAt: stamp,
    currency: layout.currency,
    topGain: o.topGainers.map((q) => stockRow(q, picks)),
    topLoss: o.topLosers.map((q) => stockRow(q, picks)),
    topPick: o.topPicks.map((q) => stockRow(q, picks)),
    crossSell: layout.crossSell,
    drs: (o.drs ?? []).map(crossSellRow),
    etfs: (o.etfs ?? []).map(crossSellRow),
    etfGain: (o.etfGainers ?? []).map(crossSellRow),
    etfLoss: (o.etfLosers ?? []).map(crossSellRow),
    exchange: layout.exchange,
    exchangeIcon: layout.exchangeIcon,
    sectors: o.sectors.map((s) => sectorRow(s, market)),
    sectorsMarket: layout.sectorsMarket,
    heatmapLayout: layout.heatmapLayout,
    servicesTitle: layout.servicesTitle,
    servicesDesc: layout.servicesDesc,
    services: layout.services,
  };
}

const fetchOverview = (market: MarketId, signal?: AbortSignal) =>
  apiFetch(`/markets/${MARKET_PARAM[market]}/overview`, { schema: overviewSchema, signal });

/** A 404 is "no such page" (`null`), anything else an error. */
async function orNull<T>(request: Promise<T>): Promise<T | null> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

// ── Overview ─────────────────────────────────────────────────────────────────

export const marketCatalogEndpoint = defineEndpoint("market-catalog", {
  mock: (id: MarketId): MarketCatalog | null => MARKET_CATALOG[id] ?? null,
  http: async (signal, id: MarketId) => toCatalog(id, await fetchOverview(id, signal)),
});

// ── Index and sector pages ──────────────────────────────────────────────────

/** Member order, as the backend sorts it — the list's "All / Top Gain / Top Loss". */
export type MemberSort = "symbol" | "-changePct" | "changePct";

export type { MemberSource } from "@/features/catalog/stock/lib/stock-data";

export type MemberPage = { rows: StockRow[]; nextCursor: string | null };

/** Rows per request — the list's own batch size. */
export const MEMBER_PAGE_SIZE = 20;

const NO_PICKS: ReadonlySet<string> = new Set();

function constituentsPath(kind: MemberSource["kind"], id: string) {
  const base = kind === "index" ? "market-indices" : "market-sectors";
  return `/${base}/${encodeURIComponent(id)}/constituents`;
}

function fetchConstituents(
  kind: MemberSource["kind"],
  id: string,
  sort: MemberSort,
  cursor: string | null,
  signal?: AbortSignal,
) {
  return apiFetch(constituentsPath(kind, id), {
    query: { sort, limit: MEMBER_PAGE_SIZE, cursor: cursor ?? undefined },
    schema: constituentPageSchema,
    signal,
  });
}

/** The next members of an index or a sector page, in the order asked for. */
export async function fetchMemberPage(
  source: Pick<MemberSource, "kind" | "id">,
  sort: MemberSort,
  cursor: string | null,
  signal?: AbortSignal,
): Promise<MemberPage> {
  const page = await fetchConstituents(source.kind, source.id, sort, cursor, signal);
  return { rows: page.data.map((q) => stockRow(q, NO_PICKS)), nextCursor: page.page.nextCursor };
}

/**
 * The board an index page belongs to, from its id — the portal's route scheme
 * (`index-th-set`); the contract's `IndexQuote` does not name its market.
 */
const indexMarketOf = (id: string): MarketId | null =>
  (/^index-(th|us)-/.exec(id)?.[1] as MarketId | undefined) ?? null;

export const marketIndexPageEndpoint = defineEndpoint("market-index-page", {
  mock: (slug: string): MarketIndexPage | null => getMarketIndexPage(slug),
  http: async (signal, slug: string): Promise<MarketIndexPage | null> => {
    const market = indexMarketOf(slug);
    if (!market) return null;
    const [overview, page] = await Promise.all([
      fetchOverview(market, signal),
      orNull(fetchConstituents("index", slug, "symbol", null, signal)),
    ]);
    if (!page || !("indexId" in page.header)) return null;
    const header = page.header;
    return {
      market,
      index: marketIndex(header),
      indices: overview.indices.map(marketIndex),
      description: header.description ?? "",
      stocks: page.data.map((q) => stockRow(q, NO_PICKS)),
      totalCount: page.page.total ?? page.data.length,
      updatedAt: catalogStamp(page.asOf),
      members: { kind: "index", id: slug, nextCursor: page.page.nextCursor },
    };
  },
});

export const industrySectorPageEndpoint = defineEndpoint("industry-sector-page", {
  mock: (slug: string): IndustrySectorPage | null => getIndustrySectorPage(slug),
  http: async (signal, slug: string): Promise<IndustrySectorPage | null> => {
    // Index pages share the route segment; they are never sectors.
    if (indexMarketOf(slug)) return null;
    const market: MarketId = slug.startsWith("us-") ? "us" : "th";
    // The route segment is shared with tickers, so the board (the tab strip)
    // is read only once the sector is known to exist.
    const page = await orNull(fetchConstituents("sector", slug, "symbol", null, signal));
    if (!page || !("sectorId" in page.header)) return null;
    const overview = await fetchOverview(market, signal);
    const sector = sectorRow(page.header, market);
    return {
      market,
      sector,
      sectors: overview.sectors.map((s) => sectorRow(s, market)),
      description: page.header.description ?? "",
      stocks: page.data.map((q) => stockRow(q, NO_PICKS)),
      totalCount: page.page.total ?? page.data.length,
      updatedAt: catalogStamp(page.asOf),
      members: { kind: "sector", id: slug, nextCursor: page.page.nextCursor },
    };
  },
});

// ── DR and ETF pages ────────────────────────────────────────────────────────

export type ListedProductListing = {
  rows: CrossSellRow[];
  /** The "N Lists" figure. */
  total: number;
  updatedAt: string;
  /** The filter's choices — the backend's (http mode); mock mode offers the design's lists. */
  options?: { issuers: FilterChipOption[]; countries: FilterChipOption[] };
};

/** `"a,b"` → `["a", "b"]` — the filter travels as one string so it can key the cache. */
const picks = (joined: string) => (joined ? joined.split(",") : []);

const LISTED_PATH: Record<StockCrossSellKind, string> = {
  dr: "/depositary-receipts",
  etf: "/etfs",
};

/**
 * Every DR or ETF that passes the page's filter, for its card grid.
 *
 * @param issuerIds Comma-joined `issuerId`s; empty = every issuer.
 * @param countries Comma-joined ISO 3166 alpha-2 codes; empty = every country.
 */
export const listedProductsEndpoint = defineEndpoint("listed-products", {
  mock: (_kind: StockCrossSellKind, issuerIds: string, countries: string): ListedProductListing => {
    const rows = STOCK_CROSS_SELL_DETAIL_ROWS;
    const issuers = picks(issuerIds);
    const codes = picks(countries);
    // No filter: the design's grid for both kinds — the 10 fixture cards twice, under its "100 Lists".
    if (issuers.length === 0 && codes.length === 0) {
      return {
        rows: [...rows, ...rows],
        total: rows.length === 0 ? 0 : 100,
        updatedAt: MARKET_LATEST_UPDATE,
      };
    }
    const shown = rows.filter(
      (r) =>
        (issuers.length === 0 || issuers.includes(CROSS_SELL_ISSUER.issuerId)) &&
        (codes.length === 0 || codes.includes(CROSS_SELL_COUNTRY[r.symbol] ?? "US")),
    );
    return { rows: shown, total: shown.length, updatedAt: MARKET_LATEST_UPDATE };
  },
  http: async (
    signal,
    kind: StockCrossSellKind,
    issuerIds: string,
    countries: string,
  ): Promise<ListedProductListing> => {
    const rows: CrossSellRow[] = [];
    let cursor: string | undefined;
    let total: number | undefined;
    let asOf = "";
    let facets: z.infer<typeof listedPageSchema>["facets"] | undefined;
    for (;;) {
      const page = await apiFetch(LISTED_PATH[kind], {
        query: {
          limit: 200,
          cursor,
          ...(issuerIds && { issuerId: issuerIds }),
          ...(countries && { country: countries }),
        },
        schema: listedPageSchema,
        signal,
      });
      rows.push(...page.data.map(crossSellRow));
      total ??= page.page.total;
      asOf ||= page.asOf;
      facets ??= page.facets;
      if (!page.page.nextCursor) break;
      cursor = page.page.nextCursor;
    }
    return {
      rows,
      total: total ?? rows.length,
      updatedAt: catalogStamp(asOf),
      options: facets && {
        issuers: facets.issuers.map((i) => issuerFilterOption(i.issuerId, i.name)),
        countries: facets.countries.map(countryFilterOption),
      },
    };
  },
});
