import { listClients } from "@/server/bff/clients";
import { bffRoute, json } from "@/server/bff/handler";

/** The IC's whole book (BFF contract `listClients`). */
export const GET = bffRoute(async ({ upstream }) => json(await listClients(upstream)));
