import { bffRoute, json } from "@/server/bff/handler";
import { getSecurityRelatedProducts } from "@/server/bff/catalog";

/** Products that reference a stock, as cards (BFF contract `getSecurityRelatedProducts`). */
export const GET = bffRoute<{ symbol: string }>(async ({ params, upstream }) =>
  json(await getSecurityRelatedProducts(upstream, params.symbol)),
);
