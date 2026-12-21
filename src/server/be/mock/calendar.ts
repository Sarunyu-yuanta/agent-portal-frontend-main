/**
 * Mock upstream: the calendar feeds (`/v1/calendar/corporate-actions`,
 * `/v1/calendar/market-events`, `/v1/market-holidays`).
 *
 * Built from the same seeds mock mode shows (`mock-market-feed`): every month
 * the range touches gets the month's copy of each seed, with the same ids, and
 * the holidays (substitute days included) of every year it touches. Reshaped
 * into the Upstream contract: UPPER_SNAKE asset classes and categories, a
 * `ProductRef` in place of the catalog link.
 */

import type { Up } from "@/server/contract";
import { holidaysForYear, marketFeed } from "@/features/calendar/lib/mock-market-feed";
import type { MarketCalendarFeed } from "@/features/calendar/lib/market-feed";
import { mockClients } from "@/mocks/mock-data";
import { requireAccessToken } from "./auth";
import { ok, problem, type MockContext, type MockRoutes } from "./router";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGE_DAYS = 400;
const IN_BOOK = new Set(mockClients.map((c) => c.id));

const ASSET_CLASS: Record<string, Up<"CalendarAssetClass">> = {
  equity: "EQUITY",
  "fixed-income": "FIXED_INCOME",
  "structured-note": "STRUCTURED_NOTE",
  "mutual-fund": "MUTUAL_FUND",
};

/** The mock's catalog links → the contract's `ProductRef`. */
function productRef(href: string | undefined): Up<"ProductRef"> | null {
  if (!href) return null;
  const rules: [RegExp, Up<"ProductRef">["type"]][] = [
    [/^\/product-catalog\/fixed-income\/bond\/([^/]+)$/, "FIXED_INCOME_BOND"],
    [/^\/product-catalog\/product\/([^/]+)$/, "STRUCTURED_PRODUCT"],
    [/^\/product-catalog\/mutual-fund\/([^/]+)$/, "FUND"],
    [/^\/product-catalog\/global-bond\/([^/]+)$/, "GLOBAL_BOND_ISSUER"],
  ];
  for (const [re, type] of rules) {
    const m = re.exec(href);
    if (m) return { type, id: decodeURIComponent(m[1]!) };
  }
  return null;
}

/** `from`/`to` checked as the contract says: both days, `from` ≤ `to`, at most 400 days. */
function range(ctx: MockContext): { from: string; to: string } {
  const from = String(ctx.query?.from ?? "");
  const to = String(ctx.query?.to ?? "");
  for (const [field, value] of [
    ["from", from],
    ["to", to],
  ] as const) {
    if (!DATE.test(value)) {
      throw problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
        errors: [{ field, code: "REQUIRED", message: `${field} must be YYYY-MM-DD` }],
      });
    }
  }
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (days < 0 || days > MAX_RANGE_DAYS) {
    throw problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
      errors: [{ field: "to", code: "OUT_OF_RANGE", message: "to must be 0–400 days after from" }],
    });
  }
  return { from, to };
}

/** The mock feed of every month from `from` to `to`, rows outside the range dropped. */
function feedFor(from: string, to: string): MarketCalendarFeed {
  const [fy, fm] = from.split("-").map(Number) as [number, number];
  const [ty, tm] = to.split("-").map(Number) as [number, number];
  const out: MarketCalendarFeed = { corporateActions: [], events: [] };
  for (
    let y = fy, m = fm;
    y < ty || (y === ty && m <= tm);
    m === 12 ? ((y += 1), (m = 1)) : (m += 1)
  ) {
    const month = marketFeed(new Date(y, m - 1, 1));
    out.corporateActions.push(
      ...month.corporateActions.filter((a) => a.date >= from && a.date <= to),
    );
    out.events.push(...month.events.filter((e) => e.date >= from && e.date <= to));
  }
  return out;
}

const inBook = (ids: string[] | undefined) => (ids ?? []).filter((id) => IN_BOOK.has(id));

export const calendarRoutes: MockRoutes = {
  "GET /calendar/corporate-actions": (ctx) => {
    requireAccessToken(ctx);
    const { from, to } = range(ctx);
    const assetClass = ctx.query?.assetClass ? String(ctx.query.assetClass) : undefined;
    const clientId = ctx.query?.clientId ? String(ctx.query.clientId) : undefined;
    const data: Up<"CorporateActionItem">[] = feedFor(from, to)
      .corporateActions.map((a) => ({
        id: a.id,
        date: a.date,
        assetClass: ASSET_CLASS[a.assetClass] ?? "EQUITY",
        kind: a.kind,
        symbol: a.symbol,
        name: a.name ?? null,
        detail: a.detail ?? null,
        product: productRef(a.href),
        record: a.record ?? [],
        clientIds: inBook(a.clientIds),
      }))
      .filter((a) => !assetClass || a.assetClass === assetClass)
      .filter((a) => !clientId || a.clientIds.includes(clientId));
    return ok({ data });
  },

  "GET /calendar/market-events": (ctx) => {
    requireAccessToken(ctx);
    const { from, to } = range(ctx);
    const clientId = ctx.query?.clientId ? String(ctx.query.clientId) : undefined;
    const data: Up<"MarketEvent">[] = feedFor(from, to)
      .events.map((e) => ({
        id: e.id,
        date: e.date,
        category: e.category.toUpperCase().replace(/-/g, "_"),
        title: e.title,
        detail: e.detail ?? null,
        facts: e.facts ?? [],
        clientIds: inBook(e.clientIds),
      }))
      .filter((e) => !clientId || e.clientIds.includes(clientId));
    return ok({ data });
  },

  "GET /market-holidays": (ctx) => {
    requireAccessToken(ctx);
    const { from, to } = range(ctx);
    const market = ctx.query?.market ? String(ctx.query.market) : undefined;
    const data: Up<"MarketHoliday">[] = [];
    for (let year = Number(from.slice(0, 4)); year <= Number(to.slice(0, 4)); year += 1) {
      for (const h of holidaysForYear(year)) {
        if (h.date < from || h.date > to || (market && h.market !== market)) continue;
        data.push({
          date: h.date,
          name: h.name,
          market: h.market as Up<"MarketHoliday">["market"],
          substitute: h.substitute ?? false,
        });
      }
    }
    return ok({ data });
  },
};
