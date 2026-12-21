import "server-only";
import type { Problem } from "@/server/contract";
import { serverEnv } from "@/server/env";
import {
  UpstreamError,
  unavailableProblem,
  type UpstreamRequest,
  type UpstreamResponse,
} from "./types";

function buildUrl(base: string, path: string, query: UpstreamRequest["query"]): string {
  const url = new URL(path.replace(/^\//, ""), base.replace(/\/?$/, "/"));
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== null && value !== undefined) url.searchParams.set(key, String(value));
  }
  return url.toString();
}

function isProblem(value: unknown): value is Problem {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Problem).code === "string" &&
    typeof (value as Problem).status === "number"
  );
}

/** The headers a file answer keeps (the rest describe the backend's own connection). */
const PASSED_HEADERS = [
  "content-type",
  "content-length",
  "content-range",
  "content-disposition",
  "accept-ranges",
  "etag",
] as const;

/** Calls the real backend at `UPSTREAM_BASE_URL`. */
export async function httpUpstream(request: UpstreamRequest): Promise<UpstreamResponse> {
  const env = serverEnv();
  const timeout = AbortSignal.timeout(env.upstreamTimeoutMs);
  const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;

  // Multipart (evidence upload) goes as-is; fetch sets its boundary header.
  const multipart = request.body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(buildUrl(env.upstreamBaseUrl, request.path, request.query), {
      method: request.method,
      signal,
      cache: "no-store",
      headers: {
        ...request.headers,
        Accept: request.binary ? "*/*" : "application/json",
        "X-Request-Id": request.requestId,
        // A merge patch says so (`application/merge-patch+json`); everything else is JSON.
        ...(request.body !== undefined &&
          !multipart && {
            "Content-Type": request.headers?.["Content-Type"] ?? "application/json",
          }),
        ...(request.accessToken && { Authorization: `Bearer ${request.accessToken}` }),
        ...(request.idempotencyKey && { "Idempotency-Key": request.idempotencyKey }),
        ...(request.acceptLanguage && { "Accept-Language": request.acceptLanguage }),
      },
      body:
        request.body === undefined
          ? undefined
          : multipart
            ? (request.body as FormData)
            : JSON.stringify(request.body),
    });
  } catch (_error) {
    // Timeout, DNS, refused connection — the backend never answered.
    throw new UpstreamError(
      503,
      unavailableProblem(
        request.requestId,
        timeout.aborted ? "The backend did not answer in time." : undefined,
      ),
    );
  }

  // A file streams straight through; only an error answer is read as JSON.
  if (request.binary && response.ok) {
    const headers: Record<string, string> = {};
    for (const name of PASSED_HEADERS) {
      const value = response.headers.get(name);
      if (value !== null) headers[name] = value;
    }
    return { status: response.status, body: response.body ?? new Uint8Array(), headers };
  }

  const text = await response.text();
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch (_error) {
    throw new UpstreamError(503, unavailableProblem(request.requestId));
  }

  if (!response.ok) {
    throw new UpstreamError(
      response.status,
      isProblem(body)
        ? { ...body, requestId: body.requestId ?? request.requestId }
        : {
            type: "about:blank",
            title: response.statusText || "Upstream error",
            status: response.status,
            code: response.status >= 500 ? "UPSTREAM_UNAVAILABLE" : "INTERNAL_ERROR",
            requestId: request.requestId,
          },
    );
  }
  return { status: response.status, body };
}
