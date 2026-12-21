import { bffRoute, json } from "@/server/bff/handler";
import { listSectorConstituents } from "@/server/bff/catalog";

/** Sector page: the sector and a page of its members (BFF contract `listSectorConstituents`). */
export const GET = bffRoute<{ sectorId: string }>(async ({ request, params, upstream }) =>
  json(await listSectorConstituents(upstream, params.sectorId, new URL(request.url).searchParams)),
);
