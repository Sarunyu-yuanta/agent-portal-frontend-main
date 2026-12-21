import { bffRoute, json } from "@/server/bff/handler";
import { getSecurityDepth } from "@/server/bff/catalog";

/** Order book, trades and volume by price (BFF contract `getSecurityDepth`). */
export const GET = bffRoute<{ symbol: string }>(async ({ params, upstream }) =>
  json(await getSecurityDepth(upstream, params.symbol)),
);
