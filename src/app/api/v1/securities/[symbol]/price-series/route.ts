import { bffRoute, json } from "@/server/bff/handler";
import { getSecurityPriceSeries } from "@/server/bff/catalog";

/** Price chart of one range (BFF contract `getSecurityPriceSeries`). */
export const GET = bffRoute<{ symbol: string }>(async ({ request, params, upstream }) =>
  json(await getSecurityPriceSeries(upstream, params.symbol, new URL(request.url).searchParams)),
);
