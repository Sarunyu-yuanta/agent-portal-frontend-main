import { getClientOverview } from "@/server/bff/clients";
import { bffRoute, json } from "@/server/bff/handler";

/** Full Profile header + Overview tab (BFF contract `getClientOverview`). */
export const GET = bffRoute<{ clientId: string }>(async ({ params, upstream }) =>
  json(await getClientOverview(upstream, params.clientId)),
);
