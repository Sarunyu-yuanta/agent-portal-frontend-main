import { bffRoute, json } from "@/server/bff/handler";
import { listStructuredProducts } from "@/server/bff/catalog";

/** FCN list, Global or Thai (BFF contract `listStructuredProducts`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await listStructuredProducts(upstream, new URL(request.url).searchParams)),
);
