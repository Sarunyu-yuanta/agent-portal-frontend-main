import { bffRoute, json } from "@/server/bff/handler";
import { listSecurityCorporateActions } from "@/server/bff/catalog";

/** A stock's corporate actions in a date range (BFF contract `listSecurityCorporateActions`). */
export const GET = bffRoute<{ symbol: string }>(async ({ request, params, upstream }) =>
  json(
    await listSecurityCorporateActions(upstream, params.symbol, new URL(request.url).searchParams),
  ),
);
