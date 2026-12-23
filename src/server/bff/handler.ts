import "server-only";
import { randomUUID } from "node:crypto";
import { reportError } from "@/lib/report-error";
import {
  callUpstream,
  callUpstreamRaw,
  UpstreamError,
  type UpstreamRequest,
  type UpstreamResponse,
} from "@/server/be/upstream";
import { serverEnv } from "@/server/env";
import { BffError, originNotAllowed, problemResponse, sessionRequired } from "./problem";
import { clearedSessionCookie, readSessionId, sessionStore, type Session } from "./session";
import type { TokenResponse } from "@/server/bff/sign-in-types";

/** Refresh this long before the access token runs out, so a call never starts with a dead one. */
const REFRESH_LEEWAY_MS = 30_000;

const STATE_CHANGING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** An upstream call made on behalf of the request — token, request id and language filled in. */
export type UpstreamCall = <T>(
  request: Omit<UpstreamRequest, "requestId" | "accessToken" | "signal" | "acceptLanguage">,
) => Promise<T>;

/** {@link UpstreamCall} returning the whole answer — status, headers, and a file's bytes. */
export type UpstreamRawCall = (
  request: Omit<UpstreamRequest, "requestId" | "accessToken" | "signal" | "acceptLanguage">,
) => Promise<UpstreamResponse>;

export type BffContext<P> = {
  request: Request;
  params: P;
  requestId: string;
  acceptLanguage: "th" | "en";
  /** Present when the route was declared with `auth: true` (the default). */
  session: Session | undefined;
  upstream: UpstreamCall;
  /** Same call, whole answer (documents). */
  upstreamRaw: UpstreamRawCall;
};

type RouteOptions = {
  /** `false` for sign-in, password reset and the webhook (which has its own check). */
  auth?: boolean;
  /** `false` only for the webhook: the backend is not a browser and is checked by HMAC. */
  originCheck?: boolean;
};

type RouteHandler<P> = (ctx: BffContext<P>) => Promise<Response>;

/** Next passes dynamic segments as a promise (`params`). */
type NextRouteContext<P> = { params: Promise<P> };

function requestIdOf(request: Request): string {
  const given = request.headers.get("x-request-id");
  // Accept a caller's id only if it looks like one (no header injection, bounded length).
  return given && /^[\w-]{8,64}$/.test(given) ? given : randomUUID();
}

function languageOf(request: Request): "th" | "en" {
  return request.headers.get("accept-language")?.toLowerCase().startsWith("en") ? "en" : "th";
}

/** CSRF defence beside SameSite (conventions §7): state changes only from the portal's own pages. */
function checkOrigin(request: Request) {
  if (!STATE_CHANGING.has(request.method)) return;
  const origin = request.headers.get("origin");
  const allowed = serverEnv().portalOrigins;
  const own = new URL(request.url).origin;
  if (origin) {
    if (allowed.length ? allowed.includes(origin) : origin === own) return;
    throw originNotAllowed();
  }
  // Browsers send `Origin` on every non-GET fetch; fall back to Fetch Metadata.
  if (request.headers.get("sec-fetch-site") === "same-origin") return;
  throw originNotAllowed();
}

/** Single-flight refresh per session: concurrent calls wait for the same new token. */
const refreshing = new Map<string, Promise<Session>>();

async function refreshSession(session: Session, requestId: string): Promise<Session> {
  const pending = refreshing.get(session.id);
  if (pending) return pending;
  const work = (async () => {
    try {
      const tokens = await callUpstream<TokenResponse>({
        method: "POST",
        path: "/auth/token/refresh",
        body: { refreshToken: session.refreshToken },
        requestId,
      });
      const now = Date.now();
      const next: Session = {
        ...session,
        accessToken: tokens.accessToken,
        accessExpiresAt: now + tokens.expiresIn * 1000,
        refreshToken: tokens.refreshToken,
        expiresAt: now + tokens.refreshExpiresIn * 1000,
      };
      await sessionStore().set(next);
      return next;
    } catch (error) {
      // A refused refresh ends the session; the browser has to sign in again.
      if (error instanceof UpstreamError && error.status === 401) {
        await sessionStore().delete(session.id);
        throw sessionRequired();
      }
      throw error;
    } finally {
      refreshing.delete(session.id);
    }
  })();
  refreshing.set(session.id, work);
  return work;
}

function toResponse(error: unknown, requestId: string, instance: string): Response {
  if (error instanceof BffError) {
    return problemResponse(
      {
        type: "about:blank",
        title: error.title,
        status: error.status,
        code: error.code,
        instance,
        ...(error.detail && { detail: error.detail }),
        ...(error.errors && { errors: error.errors }),
      },
      requestId,
      error.code === "SESSION_REQUIRED" ? { "Set-Cookie": clearedSessionCookie() } : undefined,
    );
  }
  if (error instanceof UpstreamError) {
    // Pass the backend's code on; the screen decides from `code` (conventions §5).
    return problemResponse({ ...error.problem, instance }, requestId);
  }
  reportError("[bff] unexpected error", error);
  return problemResponse(
    {
      type: "about:blank",
      title: "Internal server error",
      status: 500,
      code: "INTERNAL_ERROR",
      instance,
    },
    requestId,
  );
}

/**
 * Wraps a BFF route handler: request id, language, Origin check, session,
 * token refresh and Problem Details for every error.
 *
 * ```ts
 * export const GET = bffRoute(async ({ upstream }) => Response.json(await listClients(upstream)));
 * ```
 */
export function bffRoute<P = Record<string, never>>(
  handler: RouteHandler<P>,
  options: RouteOptions = {},
): (request: Request, context: NextRouteContext<P>) => Promise<Response> {
  const { auth = true, originCheck = true } = options;

  return async (request, context) => {
    const requestId = requestIdOf(request);
    const instance = new URL(request.url).pathname;
    try {
      if (originCheck) checkOrigin(request);

      let session: Session | undefined;
      if (auth) {
        const id = readSessionId(request);
        session = id ? await sessionStore().get(id) : undefined;
        if (!session) throw sessionRequired();
        if (session.accessExpiresAt - REFRESH_LEEWAY_MS <= Date.now()) {
          session = await refreshSession(session, requestId);
        }
      }

      const acceptLanguage = languageOf(request);
      const upstreamRaw: UpstreamRawCall = async (call) => {
        const send = (token: string | undefined) =>
          callUpstreamRaw({
            ...call,
            requestId,
            acceptLanguage,
            signal: request.signal,
            accessToken: token,
          });
        try {
          return await send(session?.accessToken);
        } catch (error) {
          // The token died between our check and the backend's: refresh once and retry.
          if (session && error instanceof UpstreamError && error.code === "AUTH_TOKEN_EXPIRED") {
            session = await refreshSession(session, requestId);
            return await send(session.accessToken);
          }
          throw error;
        }
      };
      const upstream: UpstreamCall = async <T>(call: Parameters<UpstreamCall>[0]) =>
        (await upstreamRaw(call)).body as T;

      const params = (await context?.params) ?? ({} as P);
      const response = await handler({
        request,
        params,
        requestId,
        acceptLanguage,
        session,
        upstream,
        upstreamRaw,
      });
      response.headers.set("X-Request-Id", requestId);
      return response;
    } catch (error) {
      return toResponse(error, requestId, instance);
    }
  };
}

/** `200` JSON response. Private, never cached by a shared cache: it is per-IC data. */
export function json(body: unknown, init: ResponseInit = {}): Response {
  const response = Response.json(body, init);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export function noContent(init: ResponseInit = {}): Response {
  return new Response(null, { ...init, status: init.status ?? 204 });
}

/** The request body as JSON; 400 `VALIDATION_FAILED` when it is not. */
export async function readJson<T>(request: Request): Promise<Partial<T>> {
  try {
    const value: unknown = await request.json();
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error();
    return value as Partial<T>;
  } catch (_error) {
    throw new BffError(400, "VALIDATION_FAILED", "Validation failed", {
      detail: "The request body must be a JSON object.",
    });
  }
}
