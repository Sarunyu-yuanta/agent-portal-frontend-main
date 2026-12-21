import { bffRoute, json } from "@/server/bff/handler";
import { getFund } from "@/server/bff/catalog";

/** One mutual fund (BFF contract `getFund`). */
export const GET = bffRoute<{ fundId: string }>(async ({ params, upstream }) =>
  json(await getFund(upstream, params.fundId)),
);
