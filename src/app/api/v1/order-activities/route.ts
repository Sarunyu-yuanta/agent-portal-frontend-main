import { bffRoute, json } from "@/server/bff/handler";
import { listOrderActivityViews } from "@/server/bff/orders";

/** Order rows of the notification bell (BFF contract `listOrderActivityViews`). */
export const GET = bffRoute(async ({ upstream }) => json(await listOrderActivityViews(upstream)));
