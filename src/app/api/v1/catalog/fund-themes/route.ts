import { bffRoute, json } from "@/server/bff/handler";
import { listFundThemes } from "@/server/bff/catalog";

/** Fund themes (BFF contract `listFundThemes`). */
export const GET = bffRoute(async ({ upstream }) => json(await listFundThemes(upstream)));
