import { bffRoute, json } from "@/server/bff/handler";
import { listListedProducts } from "@/server/bff/catalog";

/** DR list, `/stock/dr` (BFF contract `listDepositaryReceipts`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(
    await listListedProducts(upstream, "depositary-receipts", new URL(request.url).searchParams),
  ),
);
