import { sessionView } from "@/server/bff/auth";
import { bffRoute, json } from "@/server/bff/handler";

/** The current session (BFF contract `getSession`). 401 `SESSION_REQUIRED` when signed out. */
export const GET = bffRoute(async ({ session }) => json(sessionView(session!)));
