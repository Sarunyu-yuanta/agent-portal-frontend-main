/**
 * Named access to the generated contract types (`*.d.ts` beside this file,
 * from docs/api/openapi via `npm run api:types`).
 *
 *   type Row = Bff<"ClientListItem">;      // BFF → browser
 *   type Raw = Up<"ClientSummary">;        // Backend → BFF
 */

import type { components as BffComponents } from "./bff";
import type { components as UpstreamComponents } from "./upstream";

export type Bff<K extends keyof BffComponents["schemas"]> = BffComponents["schemas"][K];
export type Up<K extends keyof UpstreamComponents["schemas"]> = UpstreamComponents["schemas"][K];

/** RFC 9457 Problem Details — the body of every 4xx/5xx in both contracts. */
export type Problem = Up<"Problem">;
