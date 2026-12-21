import { listClientCallLogs } from "@/server/bff/clients";
import { bffRoute, json } from "@/server/bff/handler";

/** One client's calls, newest first (BFF contract `listClientCallLogs`). */
export const GET = bffRoute<{ clientId: string }>(async ({ request, params, upstream }) =>
  json(await listClientCallLogs(upstream, params.clientId, new URL(request.url).searchParams)),
);
