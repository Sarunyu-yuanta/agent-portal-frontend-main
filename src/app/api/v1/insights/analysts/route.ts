import { listAnalysts } from "@/server/bff/insights";
import { bffRoute, json } from "@/server/bff/handler";

/** The analyst directory (BFF contract `listAnalysts`). */
export const GET = bffRoute(async ({ upstream }) => json(await listAnalysts(upstream)));
