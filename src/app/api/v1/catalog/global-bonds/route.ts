import { bffRoute, json } from "@/server/bff/handler";
import { listGlobalBonds } from "@/server/bff/catalog";

/** Global bonds (BFF contract `listGlobalBonds`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await listGlobalBonds(upstream, new URL(request.url).searchParams)),
);
