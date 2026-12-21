import { bffRoute, json } from "@/server/bff/handler";
import { getFundNavHistory } from "@/server/bff/catalog";

/** A fund's NAV history (BFF contract `getFundNavHistory`). */
export const GET = bffRoute<{ fundId: string }>(async ({ request, params, upstream }) =>
  json(await getFundNavHistory(upstream, params.fundId, new URL(request.url).searchParams)),
);
