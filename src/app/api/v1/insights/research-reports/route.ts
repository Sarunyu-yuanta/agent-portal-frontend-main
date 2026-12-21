import { listResearchReports } from "@/server/bff/insights";
import { bffRoute, json } from "@/server/bff/handler";

/** Research reports, newest first (BFF contract `listResearchReports`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await listResearchReports(upstream, new URL(request.url).searchParams)),
);
