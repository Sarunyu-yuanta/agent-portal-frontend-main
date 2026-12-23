import { sessionView, signIn, signOut } from "@/server/bff/auth";
import { bffRoute, json, noContent, readJson } from "@/server/bff/handler";
import type { SignInRequest } from "@/server/bff/sign-in-types";

/** Sign in (BFF contract `signIn`). */
export const POST = bffRoute(
  async ({ request, requestId }) => {
    const body = await readJson<SignInRequest>(request);
    const { session, setCookie } = await signIn(request, body, requestId);
    return json(sessionView(session), { headers: { "Set-Cookie": setCookie } });
  },
  { auth: false },
);

/** Sign out (BFF contract `signOut`) — 204 even without a session. */
export const DELETE = bffRoute(
  async ({ request, requestId }) => {
    const { setCookie } = await signOut(request, requestId);
    return noContent({ headers: { "Set-Cookie": setCookie } });
  },
  { auth: false },
);
