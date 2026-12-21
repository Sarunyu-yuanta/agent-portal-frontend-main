import { bffRoute, json } from "@/server/bff/handler";
import { listListedProducts } from "@/server/bff/catalog";

/** ETF list, `/stock/etf` (BFF contract `listEtfs`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await listListedProducts(upstream, "etfs", new URL(request.url).searchParams)),
);
