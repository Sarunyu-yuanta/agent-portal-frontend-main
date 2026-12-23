/**
 * The mock backend over HTTP: turns a real request on `/mock-be/v1/...` into
 * the same call the BFF makes in process, and the answer back into HTTP — the
 * Upstream contract on the wire (headers, Problem JSON, files, 204s).
 *
 * Off unless `MOCK_BE_ENABLED=true`: it serves fictional data and writes to the
 * Mock DB, so it is opened on purpose (local dev, a demo deployment).
 */

import { randomUUID } from "node:crypto";
import { reportError } from "@/lib/report-error";
import { UpstreamError, type HttpMethod, type UpstreamRequest } from "@/server/be/types";
import { resetMockDb } from "./db";
import { mockUpstream } from "./index";

export function isMockBackendEnabled(): boolean {
  return process.env.MOCK_BE_ENABLED === "true";
}

/** Request headers the handlers read as they are (a document's `Range`, a patch's type). */
const PASSED_HEADERS = ["range", "content-type"] as const;

function problemResponse(status: number, body: object, requestId: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/problem+json", "X-Request-Id": requestId },
  });
}

function notFound(): Response {
  return new Response("Not found", { status: 404 });
}

async function readBody(request: Request): Promise<unknown> {
  const type = request.headers.get("content-type") ?? "";
  if (type.startsWith("multipart/form-data")) return request.formData();
  const text = await request.text();
  if (!text) return undefined;
  return JSON.parse(text) as unknown;
}

function queryOf(url: URL): UpstreamRequest["query"] {
  const query: Record<string, string> = {};
  for (const key of new Set(url.searchParams.keys())) {
    // A repeated parameter arrives as the comma list the BFF would have sent.
    query[key] = url.searchParams.getAll(key).join(",");
  }
  return query;
}

/** One `/mock-be/v1/<path>` request → the mock backend → HTTP response. */
export async function serveMockBackend(request: Request, segments: string[]): Promise<Response> {
  if (!isMockBackendEnabled()) return notFound();

  const requestId = request.headers.get("x-request-id") || randomUUID();
  const auth = request.headers.get("authorization") ?? "";
  const headers: Record<string, string> = {};
  for (const name of PASSED_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) headers[name === "range" ? "Range" : "Content-Type"] = value;
  }

  let body: unknown;
  try {
    body = await readBody(request);
  } catch (_error) {
    return problemResponse(
      400,
      {
        type: "about:blank",
        title: "Validation failed",
        status: 400,
        code: "VALIDATION_FAILED",
        requestId,
        detail: "The body is not valid JSON.",
      },
      requestId,
    );
  }

  const language = request.headers.get("accept-language");
  const upstreamRequest: UpstreamRequest = {
    method: request.method as HttpMethod,
    // Segments arrive decoded; the router decodes its parameters again.
    path: `/${segments.map(encodeURIComponent).join("/")}`,
    query: queryOf(new URL(request.url)),
    body,
    accessToken: auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : undefined,
    requestId,
    idempotencyKey: request.headers.get("idempotency-key") ?? undefined,
    acceptLanguage: language === "en" || language === "th" ? language : undefined,
    headers,
  };

  try {
    const answer = await mockUpstream(upstreamRequest);
    const out = new Headers({ "X-Request-Id": requestId });
    for (const [name, value] of Object.entries(answer.headers ?? {})) out.set(name, value);
    if (answer.status === 204 || answer.body === undefined) {
      return new Response(null, { status: answer.status, headers: out });
    }
    if (answer.body instanceof Uint8Array || answer.body instanceof ReadableStream) {
      return new Response(answer.body as BodyInit, { status: answer.status, headers: out });
    }
    out.set("Content-Type", "application/json");
    return new Response(JSON.stringify(answer.body), { status: answer.status, headers: out });
  } catch (error) {
    if (error instanceof UpstreamError) {
      return problemResponse(error.status, { ...error.problem, requestId }, requestId);
    }
    reportError("[mock-be] handler failed", error);
    return problemResponse(
      500,
      {
        type: "about:blank",
        title: "Internal error",
        status: 500,
        code: "INTERNAL_ERROR",
        requestId,
      },
      requestId,
    );
  }
}

/** `POST /mock-be/reset`: every Mock DB table back to the seed. */
export function resetMockBackend(): Response {
  if (!isMockBackendEnabled()) return notFound();
  resetMockDb();
  return new Response(null, { status: 204 });
}
