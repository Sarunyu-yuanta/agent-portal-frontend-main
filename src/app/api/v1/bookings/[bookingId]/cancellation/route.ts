import { bffRoute, json } from "@/server/bff/handler";
import { cancelBooking, idempotencyKey } from "@/server/bff/orders";

/** Cancel a booking (BFF contract `cancelBooking`). */
export const POST = bffRoute<{ bookingId: string }>(async ({ request, params, upstream }) =>
  json(await cancelBooking(upstream, params.bookingId, idempotencyKey(request))),
);
