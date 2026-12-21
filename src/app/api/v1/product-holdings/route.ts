import { listProductHoldings } from "@/server/bff/clients";
import { bffRoute, json } from "@/server/bff/handler";

/** Products of one asset class held across the book (BFF contract `listProductHoldings`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await listProductHoldings(upstream, new URL(request.url).searchParams)),
);
