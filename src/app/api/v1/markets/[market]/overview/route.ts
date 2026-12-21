import { bffRoute, json } from "@/server/bff/handler";
import { getMarketOverview } from "@/server/bff/catalog";

/** Stock tab of one market (BFF contract `getMarketOverview`). */
export const GET = bffRoute<{ market: string }>(async ({ params, upstream }) =>
  json(await getMarketOverview(upstream, params.market)),
);
