/**
 * The fictional backend (`UPSTREAM_MODE=mock`): answers the Upstream contract
 * from the data in src/mocks so the BFF can run before the real backend exists.
 *
 * Served two ways: in process (`UPSTREAM_MODE=mock`) or over HTTP at
 * `/mock-be/v1/...` (`MOCK_BE_ENABLED=true`, src/app/mock-be) so the BFF can
 * call it like the real backend (`UPSTREAM_MODE=http`). What callers change is
 * kept in the Mock DB (./db.ts).
 *
 * Add a domain: write `<domain>.ts` exporting a `MockRoutes` table (paths as in
 * docs/api/openapi/upstream, without `/v1`) and list it below. Every response
 * is checked against the contract by src/server/be/mock/mock.contract.test.ts.
 */

import type { UpstreamRequest, UpstreamResponse } from "@/server/be/types";
import { authRoutes } from "./auth";
import { calendarRoutes } from "./calendar";
import { catalogRoutes } from "./catalog";
import { commandCenterRoutes } from "./command-center";
import { catalogAdvisoryRoutes } from "./catalog-advisory";
import { catalogBondRoutes } from "./catalog-bonds";
import { catalogFundRoutes } from "./catalog-funds";
import { catalogMarketRoutes } from "./catalog-markets";
import { catalogSecurityRoutes } from "./catalog-securities";
import { catalogSearchRoutes } from "./catalog-search";
import { documentRoutes } from "./documents";
import { clientRoutes } from "./clients";
import { insightRoutes } from "./insights";
import { noteRoutes } from "./notes";
import { orderRoutes } from "./orders";
import { flushMockDb } from "./db";
import { compileRoutes, dispatch } from "./router";

export const MOCK_ROUTES = {
  ...authRoutes,
  ...clientRoutes,
  ...orderRoutes,
  ...catalogRoutes,
  ...catalogBondRoutes,
  ...catalogFundRoutes,
  ...catalogMarketRoutes,
  ...catalogAdvisoryRoutes,
  ...catalogSecurityRoutes,
  ...catalogSearchRoutes,
  ...documentRoutes,
  ...noteRoutes,
  ...calendarRoutes,
  ...commandCenterRoutes,
  ...insightRoutes,
};

const compiled = compileRoutes(MOCK_ROUTES);

export async function mockUpstream(request: UpstreamRequest): Promise<UpstreamResponse> {
  try {
    return await dispatch(compiled, request);
  } finally {
    // A write (even a refused one may have used an idempotency key) goes to the Mock DB.
    if (request.method !== "GET") flushMockDb();
  }
}
