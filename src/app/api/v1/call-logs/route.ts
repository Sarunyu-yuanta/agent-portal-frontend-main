import { listCallLogs } from "@/server/bff/command-center";
import { bffRoute, json } from "@/server/bff/handler";

/** Calls across the IC's whole book, newest first (BFF contract `listIcCallLogs`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await listCallLogs(upstream, new URL(request.url).searchParams)),
);
