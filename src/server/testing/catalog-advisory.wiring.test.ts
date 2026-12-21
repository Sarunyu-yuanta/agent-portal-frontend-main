// @vitest-environment node
/**
 * Portfolio Advisory, http mode: the Robo Advisory and Definit plans read
 * through the BFF route and the mock backend, against the plan fixtures.
 *
 * Every card and sheet field must match the fixture, except (decision log
 * 2026-12-18, Catalog round 6d):
 * - the holding period is written one way ("3 - 5 ปี"; the fixture also has "3-5 ปี")
 * - plans carry the backend's `suitability` once a client is selected, and their files
 *   (`documents`) — neither exists in the fixture
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as plansRoute from "@/app/api/v1/advisory-plans/route";

let cookie = "";
let requested: string[] = [];
const none = { params: Promise.resolve({}) };

type Route = {
  GET: (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
};
const ROUTES: [RegExp, Route, string?][] = [[/^\/api\/v1\/advisory-plans$/, plansRoute as Route]];

async function browserFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(
    new URL(String(input instanceof Request ? input.url : input), "http://localhost"),
    init,
  );
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  if (cookie) headers.set("cookie", cookie);
  if (request.method !== "GET") headers.set("origin", "http://localhost");
  const forward = new Request(request.url, {
    method: request.method,
    headers,
    body: request.method === "GET" ? undefined : await request.text(),
  });
  let response: Response | undefined;
  if (url.pathname === "/api/v1/session" && request.method === "POST") {
    response = await sessionRoute.POST(forward, none);
  } else {
    requested.push(url.pathname);
    for (const [re, route, param] of ROUTES) {
      const m = re.exec(url.pathname);
      if (!m) continue;
      const params = param ? { [param]: decodeURIComponent(m[1]!) } : {};
      response = await route.GET(forward, { params: Promise.resolve(params) });
      break;
    }
  }
  if (!response) return new Response(null, { status: 404 });
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0] ?? "";
  return response;
}

async function signIn() {
  vi.resetModules();
  const auth = await import("@/features/auth/api/auth.api");
  await auth.signIn({ identifier: "100234", password: "correct-horse" });
  requested = [];
  return import("@/features/catalog/api/advisory.api");
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "http");
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "/api/v1");
  vi.stubGlobal("fetch", browserFetch);
  cookie = "";
  resetServerEnvForTests();
  resetSessionStoreForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

import {
  ROBO_ADVISORY_PLANS,
  type AdvisoryPlanExtras,
} from "@/features/catalog/robo-advisory/lib/robo-advisory-plan-data";
import { DEFINIT_PLANS } from "@/features/catalog/robo-advisory/lib/definit-plan-data";
import { planSuitability } from "@/features/catalog/robo-advisory/lib/portfolio-advisory-client";
import { mockClients } from "@/mocks/mock-data";

/** The http plan without what only the backend has, the holding period as the fixture's. */
function asFixture<T extends AdvisoryPlanExtras & { holdingPeriod: string }>(
  plan: T,
  fixture: { holdingPeriod: string },
) {
  const { suitability: _s, documents: _d, ...rest } = plan;
  return {
    ...rest,
    holdingPeriod:
      fixture.holdingPeriod.replace(/\s/g, "") === plan.holdingPeriod.replace(/\s/g, "")
        ? fixture.holdingPeriod
        : plan.holdingPeriod,
  };
}

describe("Portfolio Advisory — http mode against the fixtures", () => {
  it("Robo Advisory and Definit show the fixture's cards and sheets", async () => {
    const api = await signIn();
    const robo = await api.roboAdvisoryPlansEndpoint.fetch([null]);
    expect(robo.map((p, i) => asFixture(p, ROBO_ADVISORY_PLANS[i]!))).toEqual(ROBO_ADVISORY_PLANS);
    const definit = await api.definitPlansEndpoint.fetch([null]);
    expect(definit.map((p, i) => asFixture(p, DEFINIT_PLANS[i]!))).toEqual(DEFINIT_PLANS);
    expect(requested).toEqual(["/api/v1/advisory-plans", "/api/v1/advisory-plans"]);
    // No client yet: no verdict, the files are there.
    expect(robo.map((p) => [p.suitability, p.documents?.length])).toEqual([
      [undefined, 2],
      [undefined, 2],
    ]);
  });

  it("follows the contract where the fixture disagrees (logged)", async () => {
    const api = await signIn();
    const robo = await api.roboAdvisoryPlansEndpoint.fetch([null]);
    expect(robo.map((p) => p.holdingPeriod)).toEqual(["3 - 5 ปี", "3 - 5 ปี"]);
  });

  it("with a client, each plan carries the backend's verdict — the same as the portal's rule", async () => {
    const api = await signIn();
    for (const client of mockClients.slice(0, 3)) {
      const robo = await api.roboAdvisoryPlansEndpoint.fetch([client.id]);
      const definit = await api.definitPlansEndpoint.fetch([client.id]);
      for (const plan of [...robo, ...definit]) {
        expect(plan.suitability, `${client.id} ${plan.id}`).toBe(
          planSuitability(client, plan.riskTier),
        );
      }
    }
  });

  it("a client outside the book is refused", async () => {
    const api = await signIn();
    await expect(api.roboAdvisoryPlansEndpoint.fetch(["999999"])).rejects.toMatchObject({
      status: 403,
    });
  });
});
