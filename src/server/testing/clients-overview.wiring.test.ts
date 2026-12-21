// @vitest-environment node
/**
 * Full Profile → Overview, http mode: `GET /clients/{id}/overview` through the
 * BFF route and the mock backend, against `client-details.json`, for every
 * client in the book.
 *
 * Every card must match the fixture, except (decision log 2026-12-20, Clients round 2):
 * - the allocation is the client's own (`/allocation`, the same one the Client Hub reads):
 *   only 110001 has its own slices in the fixture; everyone else gets the Client Hub's
 *   default mix, where mock mode shows `allocationData` (a different, English-labelled set)
 * - Top Holdings come largest first, and each "% of portfolio" is of the client's AUM
 * - Recent Activity comes newest first, and its dot colour is the activity type's
 *   (the fixture picks one per entry)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as overviewRoute from "@/app/api/v1/clients/[clientId]/overview/route";
import { expectContract } from "@/server/testing/contract";

let cookie = "";
let requested: string[] = [];
const none = { params: Promise.resolve({}) };

type Route = {
  GET: (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
};
const ROUTES: [RegExp, Route, string?][] = [
  [/^\/api\/v1\/clients\/([^/]+)\/overview$/, overviewRoute as Route, "clientId"],
];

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
  return import("@/features/clients/api/clients.api");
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

import { mockClients } from "@/mocks/mock-data";
import { clientDetailById } from "@/features/client-profile/lib/client-detail-data";

/** `"฿ 85M"` → 85 (millions). */
const millions = (text: string) => Number(text.replace(/[^\d.-]/g, ""));
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayOf = (date: string) => {
  const [mon, day] = date.split(" ");
  return MONTHS.indexOf(mon!) * 100 + Number(day);
};

const DEFAULT_MIX = [
  ["เงินสด", 35],
  ["หุ้นไทย", 20],
  ["หุ้นต่างประเทศ", 20],
  ["หุ้นกู้ที่มีอนุพันธ์แฝง", 10],
  ["กองทุนรวม", 8],
  ["ตราสารหนี้", 6],
  ["อนุพันธ์", 3],
  ["ตราสารหนี้ต่างประเทศ", 1],
].map(([label, percent]) => ({ label, percent }));

describe("Clients round 2 — Overview in http mode", () => {
  it("matches the fixture for every client", async () => {
    const api = await signIn();
    for (const client of mockClients) {
      const view = await api.clientOverviewEndpoint.fetch([client.id]);
      const detail = clientDetailById[client.id]!;
      const ownSlices = detail.assetSummary?.allocationSlices;
      expect(view.allocationSlices, client.id).toEqual(
        ownSlices ? ownSlices.map(({ label, percent }) => ({ label, percent })) : DEFAULT_MIX,
      );
      const holdings = [...detail.topHoldings]
        .sort((a, b) => millions(b.value) - millions(a.value))
        .map((h) => ({
          ...h,
          pct: `${((millions(h.value) * 1_000_000 * 100) / client.aum).toFixed(1)}%`,
        }));
      expect(view.topHoldings, client.id).toEqual(holdings);
      const activity = [...detail.recentActivity]
        .sort((a, b) => dayOf(b.date) - dayOf(a.date))
        .map(({ label, description, date }) => ({ label, description, date }));
      expect(
        view.recentActivity!.map(({ label, description, date }) => ({ label, description, date })),
        client.id,
      ).toEqual(activity);
    }
  });

  it("answers in the contract's shape", async () => {
    await signIn();
    const res = await fetch("/api/v1/clients/110001/overview");
    const body = await res.json();
    expectContract(
      "bff",
      { path: "/clients/{clientId}/overview", method: "get", status: 200 },
      body,
    );
    expect(body).toMatchObject({
      client: { id: "110001", accountNo: "11000122", kycNextReviewDue: expect.any(String) },
      kyc: { status: "APPROVED" },
      portfolio: { netAssetValueThb: 450000000, changePct: 12.4 },
      unavailable: [],
    });
    const noKyc = await (await fetch("/api/v1/clients/110008/overview")).json();
    expect([noKyc.kyc, noKyc.client.kycNextReviewDue, noKyc.unavailable]).toEqual([
      undefined,
      null,
      [],
    ]);
  });

  it("an unknown client is 404", async () => {
    await signIn();
    const res = await fetch("/api/v1/clients/999999/overview");
    expect(res.status).toBe(404);
  });
});

describe("Overview — sections that fail", () => {
  it("are named in `unavailable`, left out, and come back as null cards", async () => {
    const { mockUpstream } = await import("@/server/be/mock");
    const { getClientOverview } = await import("@/server/bff/clients");
    const { problem } = await import("@/server/be/mock/router");
    const token = (
      await mockUpstream({
        method: "POST",
        path: "/auth/token",
        body: { employeeId: "100234", password: "correct-horse" },
        requestId: "t-1",
      })
    ).body as { accessToken: string };
    const failing = new Set(["/clients/110001/holdings", "/clients/110001/allocation"]);
    const upstream = (async (request: Parameters<typeof mockUpstream>[0]) => {
      if (failing.has(request.path)) {
        throw problem(503, "SERVICE_UNAVAILABLE", "Service unavailable", "t-2");
      }
      return (await mockUpstream({ ...request, requestId: "t-2", accessToken: token.accessToken }))
        .body;
    }) as never;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const view = await getClientOverview(upstream, "110001");
    expectContract(
      "bff",
      { path: "/clients/{clientId}/overview", method: "get", status: 200 },
      view,
    );
    expect([view.unavailable, view.topHoldings, view.client.allocation]).toEqual([
      ["allocation", "topHoldings"],
      undefined,
      [],
    ]);
    expect(view.recentActivity).toHaveLength(4);

    failing.add("/clients/110001");
    await expect(getClientOverview(upstream, "110001")).rejects.toMatchObject({ status: 503 });
  });
});
