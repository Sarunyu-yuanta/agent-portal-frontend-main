/**
 * The market side of the calendar for one month — `GET /calendar/feed` in http
 * mode, `mock-market-feed` in mock mode.
 *
 * Asked for the month's six-week grid (`monthGrid`), because a holiday is drawn
 * on every day the grid shows; corporate actions and desk events are kept to
 * the month itself, which is what every screen has always placed (the grid's
 * spill-over days come from the neighbouring month's own request).
 *
 * The screens keep the feed's own types (`market-feed`): kebab-case asset
 * classes and categories, a catalog `href` rather than the contract's
 * `ProductRef`, holiday ids worked out from the day.
 */

import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { apiFetch } from "@/lib/api/http";
import { reportError } from "@/lib/report-error";
import { monthGrid } from "@/features/calendar/lib/calendar-grid";
import { holidaysByDay, marketFeed } from "@/features/calendar/lib/mock-market-feed";
import type {
  CorporateActionFeedItem,
  MarketCalendarFeed,
  MarketEventFeedItem,
  MarketHoliday,
} from "@/features/calendar/lib/market-feed";

/** One month of the market feed, plus the holidays on its grid. */
export type MonthFeed = MarketCalendarFeed & {
  holidays: MarketHoliday[];
  /** http mode: the parts the BFF could not read (`corporateActions`, `events`,
   *  `holidays`) — shown empty, and the calendar says so (Q-NC-11). */
  unavailable?: string[];
};

export const EMPTY_MONTH_FEED: MonthFeed = { corporateActions: [], events: [], holidays: [] };

const pad = (n: number) => String(n).padStart(2, "0");
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** `"2026-12"` — the month a `Date` falls in (local), the endpoint's argument. */
export const monthKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

function monthOf(key: string): Date {
  const [y, m] = key.split("-").map(Number) as [number, number];
  return new Date(y, m - 1, 1);
}

/** First and last day of the month's six-week grid. */
function gridRange(month: Date): { from: string; to: string } {
  const days = monthGrid(month);
  return { from: isoDay(days[0]!), to: isoDay(days[days.length - 1]!) };
}

// ── Mock mode ───────────────────────────────────────────────────────────────

/** Built once per month, so every read of a month hands back the same objects. */
const mockMonths = new Map<string, MonthFeed>();

function mockMonth(key: string): MonthFeed {
  let feed = mockMonths.get(key);
  if (!feed) {
    const month = monthOf(key);
    const { from, to } = gridRange(month);
    feed = {
      ...marketFeed(month),
      holidays: [...holidaysByDay(month).values()].filter((h) => h.date >= from && h.date <= to),
    };
    mockMonths.set(key, feed);
  }
  return feed;
}

// ── Http mode ───────────────────────────────────────────────────────────────

const labelValue = z.object({ label: z.string(), value: z.string() });

const feedSchema = z.object({
  corporateActions: z.array(
    z.object({
      id: z.string(),
      date: z.string(),
      assetClass: z.string(),
      kind: z.string(),
      symbol: z.string(),
      name: z.string().nullish(),
      detail: z.string().nullish(),
      product: z.object({ type: z.string(), id: z.string() }).nullish(),
      record: z.array(z.array(labelValue)),
      clientIds: z.array(z.string()),
    }),
  ),
  events: z.array(
    z.object({
      id: z.string(),
      date: z.string(),
      category: z.string(),
      title: z.string(),
      detail: z.string().nullish(),
      facts: z.array(labelValue),
      clientIds: z.array(z.string()),
    }),
  ),
  holidays: z.array(
    z.object({
      date: z.string(),
      name: z.string(),
      market: z.string(),
      substitute: z.boolean(),
    }),
  ),
  unavailable: z.array(z.string()),
});

type FeedWire = z.infer<typeof feedSchema>;

/** `EQUITY` → `equity`, `QUARTERLY_BRIEFING` → `quarterly-briefing`. Unknown codes the same way. */
const kebab = (code: string) => code.toLowerCase().replace(/_/g, "-");

/** The catalog page a `ProductRef` opens, for the kinds the calendar links to. */
function hrefOf(ref: FeedWire["corporateActions"][number]["product"]): string | undefined {
  if (!ref) return undefined;
  const id = encodeURIComponent(ref.id);
  switch (ref.type) {
    case "FIXED_INCOME_BOND":
      return `/product-catalog/fixed-income/bond/${id}`;
    case "STRUCTURED_PRODUCT":
      return `/product-catalog/product/${id}`;
    case "FUND":
      return `/product-catalog/mutual-fund/${id}`;
    case "GLOBAL_BOND_ISSUER":
      return `/product-catalog/global-bond/${id}`;
    default:
      // A stock or a single global bond has no calendar link yet: shown, not linked.
      return undefined;
  }
}

function toAction(a: FeedWire["corporateActions"][number]): CorporateActionFeedItem {
  const item: CorporateActionFeedItem = {
    id: a.id,
    date: a.date,
    assetClass: kebab(a.assetClass),
    kind: a.kind,
    symbol: a.symbol,
    record: a.record,
  };
  const href = hrefOf(a.product);
  if (href) item.href = href;
  if (a.name) item.name = a.name;
  if (a.detail) item.detail = a.detail;
  if (a.clientIds.length) item.clientIds = a.clientIds;
  return item;
}

function toEvent(e: FeedWire["events"][number]): MarketEventFeedItem {
  const item: MarketEventFeedItem = {
    id: e.id,
    date: e.date,
    category: kebab(e.category),
    title: e.title,
  };
  if (e.detail) item.detail = e.detail;
  if (e.facts.length) item.facts = e.facts;
  if (e.clientIds.length) item.clientIds = e.clientIds;
  return item;
}

function toHoliday(h: FeedWire["holidays"][number]): MarketHoliday {
  const holiday: MarketHoliday = {
    id: `hol:${h.date}:${h.substitute ? "sub" : h.market}`,
    date: h.date,
    name: h.name,
    market: h.market,
  };
  if (h.substitute) holiday.substitute = true;
  return holiday;
}

/**
 * One holiday a day, the first listed — a SET closure and a bank closure on
 * the same day are one shut day to the grid (the rule `holidaysByDay` has).
 */
function firstPerDay(holidays: MarketHoliday[]): MarketHoliday[] {
  const seen = new Set<string>();
  return holidays.filter((h) => !seen.has(h.date) && seen.add(h.date));
}

/** One month of the market feed (`key` from {@link monthKey}). */
export const calendarMonthEndpoint = defineEndpoint("calendar-month", {
  mock: (key: string): MonthFeed => mockMonth(key),
  http: async (signal, key: string): Promise<MonthFeed> => {
    const feed = await apiFetch("/calendar/feed", {
      query: gridRange(monthOf(key)),
      schema: feedSchema,
      signal,
    });
    const inMonth = (date: string) => date.startsWith(key);
    const month: MonthFeed = {
      corporateActions: feed.corporateActions.filter((a) => inMonth(a.date)).map(toAction),
      events: feed.events.filter((e) => inMonth(e.date)).map(toEvent),
      holidays: firstPerDay(feed.holidays.map(toHoliday)),
    };
    if (feed.unavailable.length) {
      // That part stays empty; `CalendarFeedNotice` says it is missing.
      reportError("calendar feed: parts unavailable", feed.unavailable.join(", "));
      month.unavailable = feed.unavailable;
    }
    return month;
  },
});
