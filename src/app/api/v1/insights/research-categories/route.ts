import { listResearchCategories } from "@/server/bff/insights";
import { bffRoute, json } from "@/server/bff/handler";

/** The Research filter categories (BFF contract `listResearchCategories`). */
export const GET = bffRoute(async ({ upstream }) => json(await listResearchCategories(upstream)));
