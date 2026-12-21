import { bffRoute, json } from "@/server/bff/handler";
import { listTransactions } from "@/server/bff/orders";

/** Stock / TFEX / fund trades (BFF contract `listTransactions`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await listTransactions(upstream, new URL(request.url).searchParams)),
);
