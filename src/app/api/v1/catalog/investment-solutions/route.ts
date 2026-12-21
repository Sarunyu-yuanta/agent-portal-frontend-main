import { bffRoute, json } from "@/server/bff/handler";
import { listInvestmentSolutions } from "@/server/bff/catalog";

/** Every Investment Solution package (BFF contract `listInvestmentSolutions`). */
export const GET = bffRoute(async ({ upstream }) => json(await listInvestmentSolutions(upstream)));
