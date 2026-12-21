import { listRiskAlerts } from "@/server/bff/command-center";
import { bffRoute, json } from "@/server/bff/handler";

/** Open risk alerts for the IC's book, with client names (BFF contract `listRiskAlerts`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await listRiskAlerts(upstream, new URL(request.url).searchParams)),
);
