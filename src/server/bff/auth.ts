import "server-only";
import { callUpstream, UpstreamError } from "@/server/be/upstream";
import type { Up } from "@/server/contract";
import { reportError } from "@/lib/report-error";
import { validationFailed } from "./problem";
import {
  clearedSessionCookie,
  newSessionId,
  readSessionId,
  sessionCookie,
  sessionStore,
  type Session,
} from "./session";
import type {
  CurrentIc,
  SessionView,
  SignInRequest,
  TokenResponse,
} from "@/server/bff/sign-in-types";

/** Upstream `Ic` → the `CurrentIc` the screens show (contract: BFF `Session.ic`). */
export function toCurrentIc(ic: Up<"Ic">): CurrentIc {
  const words = ic.displayName.trim().split(/\s+/).filter(Boolean);
  const initials = [words[0], words.length > 1 ? words[words.length - 1] : undefined]
    .map((word) => word?.[0] ?? "")
    .join("")
    .toUpperCase();
  return {
    name: ic.displayName,
    nameTh: ic.displayNameTh ?? null,
    role: ic.role.name,
    team: `${ic.branch.name} (${ic.branch.code})`,
    initials,
    permissions: ic.permissions ?? [],
  };
}

export function sessionView(session: Session): SessionView {
  return { ic: session.ic, expiresAt: new Date(session.expiresAt).toISOString() };
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw validationFailed(field, "REQUIRED", `${field} is required`);
  }
  return value;
}

/**
 * `POST /api/v1/session`: exchange credentials for tokens, keep them here,
 * hand the browser an HttpOnly cookie. Always a NEW session id — never reuse
 * one the browser brought (session fixation).
 */
export async function signIn(request: Request, body: Partial<SignInRequest>, requestId: string) {
  const employeeId = requireString(body.employeeId, "employeeId");
  const password = requireString(body.password, "password");

  const tokens = await callUpstream<TokenResponse>({
    method: "POST",
    path: "/auth/token",
    body: { employeeId, password },
    requestId,
  });
  const ic = await callUpstream<Up<"Ic">>({
    method: "GET",
    path: "/me",
    accessToken: tokens.accessToken,
    requestId,
  });

  const previous = readSessionId(request);
  if (previous) await sessionStore().delete(previous);

  const now = Date.now();
  const session: Session = {
    id: newSessionId(),
    icId: ic.icId,
    ic: toCurrentIc(ic),
    accessToken: tokens.accessToken,
    accessExpiresAt: now + tokens.expiresIn * 1000,
    refreshToken: tokens.refreshToken,
    expiresAt: now + tokens.refreshExpiresIn * 1000,
  };
  await sessionStore().set(session);
  return { session, setCookie: sessionCookie(session.id, session.expiresAt) };
}

/** `DELETE /api/v1/session`: idempotent; revokes upstream, forgets the session, clears the cookie. */
export async function signOut(request: Request, requestId: string) {
  const id = readSessionId(request);
  const session = id ? await sessionStore().get(id) : undefined;
  if (session) {
    await sessionStore().delete(session.id);
    try {
      await callUpstream({
        method: "POST",
        path: "/auth/logout",
        body: { refreshToken: session.refreshToken },
        accessToken: session.accessToken,
        requestId,
      });
    } catch (error) {
      // Signing out must still clear the browser even if the backend is down.
      if (!(error instanceof UpstreamError)) throw error;
      reportError("[bff] upstream logout failed", error);
    }
  }
  return { setCookie: clearedSessionCookie() };
}
