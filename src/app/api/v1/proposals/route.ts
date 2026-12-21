import type { Bff } from "@/server/contract";
import { bffRoute, json, readJson } from "@/server/bff/handler";
import { createProposals, idempotencyKey, listProposalViews } from "@/server/bff/orders";

/** Offers sent (BFF contract `listProposalViews`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await listProposalViews(upstream, new URL(request.url).searchParams)),
);

/** Send an offer (BFF contract `createProposals`). */
export const POST = bffRoute(async ({ request, upstream }) => {
  const body = await readJson<Bff<"CreateProposals">>(request);
  return json(await createProposals(upstream, body, idempotencyKey(request)), { status: 201 });
});
