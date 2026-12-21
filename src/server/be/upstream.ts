import "server-only";
import { serverEnv } from "@/server/env";
import { httpUpstream } from "./http";
import { mockUpstream } from "./mock";
import type { UpstreamRequest, UpstreamResponse, UpstreamTransport } from "./types";

export {
  UpstreamError,
  unavailableProblem,
  type HttpMethod,
  type UpstreamRequest,
  type UpstreamResponse,
  type UpstreamTransport,
} from "./types";

let override: UpstreamTransport | undefined;

/** Tests only: answer upstream calls with `transport` (pass `undefined` to restore). */
export function setUpstreamForTests(transport: UpstreamTransport | undefined) {
  override = transport;
}

/**
 * The one way the BFF talks to the backend. `UPSTREAM_MODE` picks the real
 * backend (`http`) or the fictional one (`mock`); callers cannot tell them apart.
 * Non-2xx answers throw `UpstreamError`.
 */
export async function callUpstream<T>(request: UpstreamRequest): Promise<T> {
  return (await callUpstreamRaw(request)).body as T;
}

/** {@link callUpstream} with the status and headers kept — for files (`binary`). */
export async function callUpstreamRaw(request: UpstreamRequest): Promise<UpstreamResponse> {
  const transport = override ?? (serverEnv().upstreamMode === "http" ? httpUpstream : mockUpstream);
  return transport(request);
}
