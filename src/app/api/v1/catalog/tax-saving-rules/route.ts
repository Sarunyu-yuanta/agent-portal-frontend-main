import { bffRoute, json } from "@/server/bff/handler";
import { listTaxSavingRules } from "@/server/bff/catalog";

/** Deduction caps per tax-saving fund type (BFF contract `listTaxSavingRules`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await listTaxSavingRules(upstream, new URL(request.url).searchParams)),
);
