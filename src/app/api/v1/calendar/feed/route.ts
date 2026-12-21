import { getCalendarFeed } from "@/server/bff/calendar";
import { bffRoute, json } from "@/server/bff/handler";

/** Everything the calendar shows for a range, except notes (BFF contract `getCalendarFeed`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await getCalendarFeed(upstream, new URL(request.url).searchParams)),
);
