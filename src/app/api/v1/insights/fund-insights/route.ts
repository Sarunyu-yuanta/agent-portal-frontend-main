import { listFundInsights } from "@/server/bff/insights";
import { bffRoute, json } from "@/server/bff/handler";

/** Mutual-fund insight cards, newest first (BFF contract `listFundInsights`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await listFundInsights(upstream, new URL(request.url).searchParams)),
);
