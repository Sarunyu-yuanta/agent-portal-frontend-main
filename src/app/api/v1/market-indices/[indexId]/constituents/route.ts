import { bffRoute, json } from "@/server/bff/handler";
import { listIndexConstituents } from "@/server/bff/catalog";

/** Index page: the index and a page of its members (BFF contract `listIndexConstituents`). */
export const GET = bffRoute<{ indexId: string }>(async ({ request, params, upstream }) =>
  json(await listIndexConstituents(upstream, params.indexId, new URL(request.url).searchParams)),
);
