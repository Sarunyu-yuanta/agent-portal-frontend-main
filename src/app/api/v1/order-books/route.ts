import { bffRoute, json } from "@/server/bff/handler";
import { listOrderBooks } from "@/server/bff/orders";

/** A desk's books (BFF contract `listOrderBooks`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await listOrderBooks(upstream, new URL(request.url).searchParams.get("desk"))),
);
