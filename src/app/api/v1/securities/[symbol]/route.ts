import { bffRoute, json } from "@/server/bff/handler";
import { getSecurity } from "@/server/bff/catalog";

/** One stock's header, quote and statistics (BFF contract `getSecurity`). */
export const GET = bffRoute<{ symbol: string }>(async ({ params, upstream }) =>
  json(await getSecurity(upstream, params.symbol)),
);
