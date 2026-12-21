import type { Bff } from "@/server/contract";
import { bffRoute, json, readJson } from "@/server/bff/handler";
import { createBooking, idempotencyKey } from "@/server/bff/orders";

/** Book an order (BFF contract `createBooking`). */
export const POST = bffRoute(async ({ request, upstream }) => {
  const body = await readJson<Bff<"CreateBooking">>(request);
  return json(await createBooking(upstream, body, idempotencyKey(request)), { status: 201 });
});
