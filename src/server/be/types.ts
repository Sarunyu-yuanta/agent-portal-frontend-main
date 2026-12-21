import type { Problem } from "@/server/contract";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** One call to the backend (Upstream contract, `/v1/...`). */
export type UpstreamRequest = {
  method: HttpMethod;
  /** Path under `/v1`, starting with `/`, e.g. `/clients/110001`. */
  path: string;
  query?: Record<string, string | number | boolean | null | undefined>;
  /** Serialized as JSON. */
  body?: unknown;
  /** Bearer access token; omitted for `/auth/*` calls made before sign-in. */
  accessToken?: string;
  /** Echoed by the backend and logged on both sides (conventions §6). */
  requestId: string;
  idempotencyKey?: string;
  acceptLanguage?: "th" | "en";
  signal?: AbortSignal;
  /** Extra request headers passed through as they are (`Range` on a document). */
  headers?: Record<string, string>;
  /**
   * The answer is a file, not JSON: on 2xx the body comes back as bytes (a
   * stream from the real backend, a `Uint8Array` from the mock) with
   * {@link UpstreamResponse.headers}. Errors are still Problem JSON.
   */
  binary?: boolean;
};

export type UpstreamResponse = {
  status: number;
  /** Parsed JSON — or, for a `binary` request, `ReadableStream<Uint8Array> | Uint8Array`. */
  body: unknown;
  /** Response headers, lower-case names (set for `binary` requests). */
  headers?: Record<string, string>;
};

/** Answers an {@link UpstreamRequest}; 2xx resolves, anything else throws {@link UpstreamError}. */
export type UpstreamTransport = (request: UpstreamRequest) => Promise<UpstreamResponse>;

/**
 * The backend said no (non-2xx), or could not be reached. Carries the
 * backend's Problem so the BFF can pass its `code` on to the screen.
 */
export class UpstreamError extends Error {
  readonly status: number;
  readonly problem: Problem;

  constructor(status: number, problem: Problem) {
    super(`${problem.code} (${status})`);
    this.name = "UpstreamError";
    this.status = status;
    this.problem = problem;
  }

  get code(): string {
    return this.problem.code;
  }
}

/** A Problem for failures that never got a backend answer (timeout, refused, bad body). */
export function unavailableProblem(requestId: string, detail?: string): Problem {
  return {
    type: "about:blank",
    title: "Service unavailable",
    status: 503,
    code: "UPSTREAM_UNAVAILABLE",
    requestId,
    ...(detail && { detail }),
  };
}
