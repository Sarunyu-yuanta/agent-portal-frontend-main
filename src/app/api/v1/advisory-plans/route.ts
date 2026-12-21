import { bffRoute, json } from "@/server/bff/handler";
import { listAdvisoryPlans } from "@/server/bff/catalog";

/** Robo / Definit plans, judged for a client (BFF contract `listAdvisoryPlans`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await listAdvisoryPlans(upstream, new URL(request.url).searchParams)),
);
