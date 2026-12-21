import "server-only";
import type { Problem } from "@/server/contract";

/**
 * An error the BFF answers with directly (RFC 9457, conventions §5). Thrown
 * anywhere inside a route; `bffRoute` turns it into the response.
 */
export class BffError extends Error {
  readonly status: number;
  readonly code: string;
  readonly title: string;
  readonly detail?: string;
  readonly errors?: Problem["errors"];

  constructor(
    status: number,
    code: string,
    title: string,
    options: { detail?: string; errors?: Problem["errors"] } = {},
  ) {
    super(`${code} (${status})`);
    this.name = "BffError";
    this.status = status;
    this.code = code;
    this.title = title;
    this.detail = options.detail;
    this.errors = options.errors;
  }
}

export const sessionRequired = () =>
  new BffError(401, "SESSION_REQUIRED", "Unauthorized", {
    detail: "Sign in to continue.",
  });

export const originNotAllowed = () =>
  new BffError(403, "ORIGIN_NOT_ALLOWED", "Forbidden", {
    detail: "State-changing requests must come from the portal origin.",
  });

export function validationFailed(field: string, code: string, message: string) {
  return new BffError(400, "VALIDATION_FAILED", "Validation failed", {
    errors: [{ field, code, message }],
  });
}

export function problemResponse(
  problem: Problem,
  requestId: string,
  headers?: HeadersInit,
): Response {
  const body: Problem = { ...problem, requestId: problem.requestId ?? requestId };
  const response = Response.json(body, { status: problem.status, headers });
  response.headers.set("Content-Type", "application/problem+json");
  response.headers.set("X-Request-Id", requestId);
  return response;
}
