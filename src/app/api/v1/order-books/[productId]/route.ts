import { bffRoute, json } from "@/server/bff/handler";
import { getOrderBookView } from "@/server/bff/orders";

/** Everything the order book page shows (BFF contract `getOrderBookView`). */
export const GET = bffRoute<{ productId: string }>(async ({ params, upstream }) =>
  json(await getOrderBookView(upstream, params.productId)),
);
