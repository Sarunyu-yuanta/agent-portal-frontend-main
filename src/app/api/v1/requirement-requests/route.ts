import type { Bff } from "@/server/contract";
import { bffRoute, json, readJson } from "@/server/bff/handler";
import { createRequirementRequest, idempotencyKey } from "@/server/bff/orders";

/** Send a client to complete their forms (BFF contract `createRequirementRequest`). */
export const POST = bffRoute(async ({ request, upstream }) => {
  const body = await readJson<Bff<"CreateRequirementRequest">>(request);
  return json(await createRequirementRequest(upstream, body, idempotencyKey(request)), {
    status: 201,
  });
});
