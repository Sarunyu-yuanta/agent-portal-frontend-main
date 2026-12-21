import { bffRoute, json } from "@/server/bff/handler";
import { listProductRankings } from "@/server/bff/catalog";

/** Recommended tab and product-trending page (BFF contract `listProductRankings`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await listProductRankings(upstream, new URL(request.url).searchParams)),
);
