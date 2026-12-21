/**
 * Calendar feed (BFF contract `getCalendarFeed`): the three upstream calendar
 * lists for one range in parallel. A list that fails is named in
 * `unavailable` and sent empty; the rest still arrive.
 */

import type { Bff, Up } from "@/server/contract";
import { settle } from "./aggregate";
import type { UpstreamCall } from "./handler";
import { validationFailed } from "./problem";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGE_DAYS = 400;

/** `GET /api/v1/calendar/feed?from=&to=&clientId=`. */
export async function getCalendarFeed(
  upstream: UpstreamCall,
  search: URLSearchParams,
): Promise<Bff<"CalendarFeedView">> {
  const from = search.get("from") ?? "";
  const to = search.get("to") ?? "";
  if (!DATE.test(from)) throw validationFailed("from", "REQUIRED", "give from as YYYY-MM-DD");
  if (!DATE.test(to)) throw validationFailed("to", "REQUIRED", "give to as YYYY-MM-DD");
  // Checked here too: the upstream would refuse all three lists, and that is
  // the caller's mistake (400), not three parts being unavailable.
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (!(days >= 0 && days <= MAX_RANGE_DAYS)) {
    throw validationFailed("to", "OUT_OF_RANGE", `to must be 0–${MAX_RANGE_DAYS} days after from`);
  }
  const clientId = search.get("clientId");
  const range = { from, to, ...(clientId && { clientId }) };
  const get = <T>(path: string, query: Record<string, string>) =>
    upstream<{ data: T[] }>({ method: "GET", path, query }).then((r) => r.data);
  const { values, unavailable } = await settle({
    corporateActions: get<Up<"CorporateActionItem">>("/calendar/corporate-actions", range),
    events: get<Up<"MarketEvent">>("/calendar/market-events", range),
    holidays: get<Up<"MarketHoliday">>("/market-holidays", { from, to }),
  });
  return {
    from,
    to,
    corporateActions: values.corporateActions ?? [],
    events: values.events ?? [],
    holidays: values.holidays ?? [],
    unavailable,
  };
}
