import type { Problem } from "@/server/contract";
import {
  UpstreamError,
  type HttpMethod,
  type UpstreamRequest,
  type UpstreamResponse,
} from "@/server/be/types";

/** What a mock handler gets: the request plus the `{name}` segments of its path. */
export type MockContext = UpstreamRequest & { params: Record<string, string> };

export type MockHandler = (ctx: MockContext) => UpstreamResponse | Promise<UpstreamResponse>;

/** `"GET /clients/{clientId}"` → handler. Paths are the Upstream contract's, without `/v1`. */
export type MockRoutes = Record<`${HttpMethod} /${string}`, MockHandler>;

type CompiledRoute = { method: string; pattern: RegExp; names: string[]; handler: MockHandler };

export function compileRoutes(routes: MockRoutes): CompiledRoute[] {
  return Object.entries(routes).map(([key, handler]) => {
    const [method, path] = key.split(" ") as [string, string];
    const names: string[] = [];
    const source = path
      .replace(/[.*+?^$()|[\]\\]/g, "\\$&")
      .replace(/\{(\w+)\}/g, (_match, name: string) => {
        names.push(name);
        return "([^/]+)";
      });
    return { method, pattern: new RegExp(`^${source}$`), names, handler };
  });
}

export function problem(
  status: number,
  code: string,
  title: string,
  requestId: string,
  extra?: Partial<Problem>,
): UpstreamError {
  return new UpstreamError(status, {
    type: "about:blank",
    title,
    status,
    code,
    requestId,
    ...extra,
  });
}

export function ok(
  body: unknown,
  status = 200,
  headers?: Record<string, string>,
): UpstreamResponse {
  return headers ? { status, body, headers } : { status, body };
}

export function noContent(): UpstreamResponse {
  return { status: 204, body: undefined };
}

/** Dispatches to the first route whose method and path match; 404 otherwise. */
export function dispatch(compiled: CompiledRoute[], request: UpstreamRequest) {
  const path = request.path.split("?")[0] ?? request.path;
  for (const route of compiled) {
    if (route.method !== request.method) continue;
    const match = route.pattern.exec(path);
    if (!match) continue;
    const params = Object.fromEntries(
      route.names.map((name, i) => [name, decodeURIComponent(match[i + 1] ?? "")]),
    );
    return route.handler({ ...request, params });
  }
  throw problem(404, "NOT_FOUND", "Not found", request.requestId, {
    detail: `The mock backend has no ${request.method} /v1${path} yet.`,
  });
}

/** Opaque cursor over a list — `offset` encoded so callers treat it as a token. */
export function encodeCursor(offset: number): string {
  return Buffer.from(`o:${offset}`).toString("base64url");
}

export function decodeCursor(cursor: unknown): number {
  if (typeof cursor !== "string" || !cursor) return 0;
  const raw = Buffer.from(cursor, "base64url").toString();
  const offset = Number(raw.startsWith("o:") ? raw.slice(2) : NaN);
  return Number.isInteger(offset) && offset >= 0 ? offset : 0;
}

/** One cursor page of `rows` (`limit` 1–200, default 50 — conventions §4). */
export function cursorPage<T>(
  rows: readonly T[],
  query: UpstreamRequest["query"],
  requestId: string,
) {
  const limit = query?.limit === undefined ? 50 : Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw problem(400, "VALIDATION_FAILED", "Validation failed", requestId, {
      errors: [
        { field: "limit", code: "OUT_OF_RANGE", message: "limit must be between 1 and 200" },
      ],
    });
  }
  const offset = decodeCursor(query?.cursor);
  const data = rows.slice(offset, offset + limit);
  const next = offset + limit < rows.length ? encodeCursor(offset + limit) : null;
  return { data, page: { nextCursor: next, total: rows.length } };
}
