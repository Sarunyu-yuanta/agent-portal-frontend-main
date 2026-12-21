import { bffRoute, json } from "@/server/bff/handler";
import { getFundFilterOptions } from "@/server/bff/catalog";

/** The fund screener's options (BFF contract `getFundFilterOptions`). */
export const GET = bffRoute(async ({ upstream }) => json(await getFundFilterOptions(upstream)));
