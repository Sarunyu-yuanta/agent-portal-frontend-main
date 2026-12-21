import { bffRoute, json } from "@/server/bff/handler";
import { searchProducts } from "@/server/bff/catalog";

/** Catalog search box (BFF contract `searchProducts`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await searchProducts(upstream, new URL(request.url).searchParams)),
);
