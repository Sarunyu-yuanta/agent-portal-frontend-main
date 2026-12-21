import { bffRoute, json } from "@/server/bff/handler";
import { getFixedIncomeBond } from "@/server/bff/catalog";

/** One Thai bond (BFF contract `getFixedIncomeBond`). */
export const GET = bffRoute<{ bondId: string }>(async ({ params, upstream }) =>
  json(await getFixedIncomeBond(upstream, params.bondId)),
);
