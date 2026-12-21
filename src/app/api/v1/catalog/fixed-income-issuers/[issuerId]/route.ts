import { bffRoute, json } from "@/server/bff/handler";
import { getFixedIncomeIssuerView } from "@/server/bff/catalog";

/** A Thai bond issuer with its bonds (BFF contract `getFixedIncomeIssuer`). */
export const GET = bffRoute<{ issuerId: string }>(async ({ params, upstream }) =>
  json(await getFixedIncomeIssuerView(upstream, params.issuerId)),
);
