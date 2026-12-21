import { bffRoute, json } from "@/server/bff/handler";
import { listOrderReadiness } from "@/server/bff/orders";

/** The four checks per client for one product (BFF contract `listOrderReadiness`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await listOrderReadiness(upstream, new URL(request.url).searchParams.get("productId"))),
);
