import { bffRoute, json } from "@/server/bff/handler";
import { listOrderRecords } from "@/server/bff/orders";

/** Every order record in one table (BFF contract `listOrderRecords`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await listOrderRecords(upstream, new URL(request.url).searchParams)),
);
