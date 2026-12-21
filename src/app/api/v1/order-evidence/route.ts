import { bffRoute, json } from "@/server/bff/handler";
import { idempotencyKey, uploadOrderEvidence } from "@/server/bff/orders";

/** Attach proof of the client's instruction (BFF contract `uploadOrderEvidence`). */
export const POST = bffRoute(async ({ request, upstream }) =>
  json(await uploadOrderEvidence(upstream, request, idempotencyKey(request)), { status: 201 }),
);
