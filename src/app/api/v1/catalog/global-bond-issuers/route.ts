import { bffRoute, json } from "@/server/bff/handler";
import { listGlobalBondIssuers } from "@/server/bff/catalog";

/** Global bond issuers (BFF contract `listGlobalBondIssuers`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await listGlobalBondIssuers(upstream, new URL(request.url).searchParams)),
);
