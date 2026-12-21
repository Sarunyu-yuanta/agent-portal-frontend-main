import { bffRoute, json } from "@/server/bff/handler";
import { listTopIdeas } from "@/server/bff/catalog";

/** Every Top Idea theme (BFF contract `listTopIdeas`). */
export const GET = bffRoute(async ({ upstream }) => json(await listTopIdeas(upstream)));
