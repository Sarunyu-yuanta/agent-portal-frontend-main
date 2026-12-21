import { getClientAssets } from "@/server/bff/clients";
import { bffRoute, json } from "@/server/bff/handler";

/** Assets tab / Client Hub side panel (BFF contract `getClientAssets`). */
export const GET = bffRoute<{ clientId: string }>(async ({ request, params, upstream }) =>
  json(await getClientAssets(upstream, params.clientId, new URL(request.url).searchParams)),
);
