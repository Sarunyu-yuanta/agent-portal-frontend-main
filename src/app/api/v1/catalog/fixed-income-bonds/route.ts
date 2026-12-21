import { bffRoute, json } from "@/server/bff/handler";
import { listFixedIncomeBonds } from "@/server/bff/catalog";

/** Thai bonds (BFF contract `listFixedIncomeBonds`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await listFixedIncomeBonds(upstream, new URL(request.url).searchParams)),
);
