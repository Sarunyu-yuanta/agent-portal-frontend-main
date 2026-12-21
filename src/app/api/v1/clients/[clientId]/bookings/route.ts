import { bffRoute, json } from "@/server/bff/handler";
import { listClientBookings } from "@/server/bff/orders";

/** One client's bookings (BFF contract `listClientBookings`). */
export const GET = bffRoute<{ clientId: string }>(async ({ params, upstream }) =>
  json(await listClientBookings(upstream, params.clientId)),
);
