import { listHouseViewEditions } from "@/server/bff/insights";
import { bffRoute, json } from "@/server/bff/handler";

/** House View editions, newest first (BFF contract `listHouseViewEditions`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await listHouseViewEditions(upstream, new URL(request.url).searchParams)),
);
