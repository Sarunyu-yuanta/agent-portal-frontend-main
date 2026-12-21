import { bffRoute, json } from "@/server/bff/handler";
import { getGlobalBondIssuerView } from "@/server/bff/catalog";

/** A global bond issuer with its bonds and the recommended issuers (BFF contract `getGlobalBondIssuer`). */
export const GET = bffRoute<{ issuerId: string }>(async ({ params, upstream }) =>
  json(await getGlobalBondIssuerView(upstream, params.issuerId)),
);
