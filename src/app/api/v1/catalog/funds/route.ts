import { bffRoute, json } from "@/server/bff/handler";
import { listFunds } from "@/server/bff/catalog";

/** Mutual funds (BFF contract `listFunds`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await listFunds(upstream, new URL(request.url).searchParams)),
);
