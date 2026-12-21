import { bffRoute, json } from "@/server/bff/handler";
import { getStructuredProduct } from "@/server/bff/catalog";

/** One FCN's term sheet (BFF contract `getStructuredProduct`). */
export const GET = bffRoute<{ productId: string }>(async ({ params, upstream }) =>
  json(await getStructuredProduct(upstream, params.productId)),
);
