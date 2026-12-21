import { bffRoute, json } from "@/server/bff/handler";
import { listFixedIncomeIssuers } from "@/server/bff/catalog";

/** Thai bond issuers (BFF contract `listFixedIncomeIssuers`). */
export const GET = bffRoute(async ({ upstream }) => json(await listFixedIncomeIssuers(upstream)));
