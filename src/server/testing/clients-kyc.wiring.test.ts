// @vitest-environment node
/**
 * Full Profile → KYC tab and Call Log, http mode: `GET /clients/{id}/kyc` and
 * `/call-logs` through the BFF routes and the mock backend, against the client
 * fixtures, for every client in the book.
 *
 * Every field must match the fixture, except (decision log 2026-12-18, Clients round 1):
 * - `age` is worked out from the birth date on today's date (the fixture's is typed in)
 * - the risk profile is the client's (`/v1/clients/{id}` → bucket), not the profile
 *   fixture's own label — they disagree for 110003, 110005, 110006
 * - a client with no KYC record (110008) has no risk profile and no important forms
 *   (mock mode shows the profile's label and the shared six forms)
 *
 * Account identities (account number + Thai name on Orders screens) come from the
 * client list in http mode and must match mock mode for every client in the book;
 * another desk's client is not in the list (decision log 2026-12-21).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as kycRoute from "@/app/api/v1/clients/[clientId]/kyc/route";
import * as callLogsRoute from "@/app/api/v1/clients/[clientId]/call-logs/route";
import * as clientsRoute from "@/app/api/v1/clients/route";
import { expectContract } from "@/server/testing/contract";

let cookie = "";
let requested: string[] = [];
const none = { params: Promise.resolve({}) };

type Route = {
  GET: (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
};
const ROUTES: [RegExp, Route, string?][] = [
  [/^\/api\/v1\/clients$/, clientsRoute as Route],
  [/^\/api\/v1\/clients\/([^/]+)\/kyc$/, kycRoute as Route, "clientId"],
  [/^\/api\/v1\/clients\/([^/]+)\/call-logs$/, callLogsRoute as Route, "clientId"],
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

import { mockClients, mockKYCData } from "@/mocks/mock-data";
import { getClientProfile } from "@/mocks/client-profiles";
import { getCallLogs } from "@/mocks/call-log-data";
import { IMPORTANT_FORMS } from "@/features/client-profile/lib/client-detail-data";

/** Whole years from a fixture birthday (`"12 Mar 1975"`) to today in Bangkok. */
function ageToday(birthday: string): number {
  const born = new Date(`${birthday} 12:00 UTC`);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const [ty, tm, td] = today.split("-").map(Number) as [number, number, number];
  const [by, bm, bd] = [born.getUTCFullYear(), born.getUTCMonth() + 1, born.getUTCDate()];
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

const RISK_LABEL = { Conservative: "Conservative", Moderate: "Moderate", Aggressive: "Aggressive" };

describe("Clients round 1 — KYC tab and Call Log in http mode", () => {
  it("the KYC tab matches the fixtures for every client", async () => {
    const api = await signIn();
    for (const client of mockClients) {
      const kyc = await api.clientKycEndpoint.fetch([client.id]);
      const fixture = getClientProfile(client.id)!;
      const record = mockKYCData.find((k) => k.clientId === client.id);
      expect(kyc.profile, client.id).toEqual({
        ...fixture,
        age: ageToday(fixture.birthday!),
        riskProfile: record ? RISK_LABEL[client.riskProfile] : null,
      });
      expect(kyc.nextReview, client.id).toBe(record?.nextReview ?? null);
      expect(kyc.forms, client.id).toEqual(record ? IMPORTANT_FORMS : []);
    }
  });

  it("the BFF answers in the contract's shape, without `kyc` when there is no record", async () => {
    await signIn();
    for (const id of ["110001", "110008"]) {
      const res = await fetch(`/api/v1/clients/${id}/kyc`);
      const body = (await res.json()) as { kyc?: unknown; forms: unknown[] };
      expectContract("bff", { path: "/clients/{clientId}/kyc", method: "get", status: 200 }, body);
      expect(body.kyc === undefined, id).toBe(id === "110008");
    }
  });

  it("an unknown client is 404 and another desk's is 403", async () => {
    await signIn();
    const unknown = await fetch("/api/v1/clients/999999/kyc");
    expect([unknown.status, ((await unknown.json()) as { code: string }).code]).toEqual([
      404,
      "CLIENT_NOT_FOUND",
    ]);
    const other = await fetch("/api/v1/clients/220101/call-logs");
    expect([other.status, ((await other.json()) as { code: string }).code]).toEqual([
      403,
      "CLIENT_NOT_IN_BOOK",
    ]);
  });

  it("the Call Log matches the fixtures for every client", async () => {
    const api = await signIn();
    for (const client of mockClients) {
      const calls = await api.clientCallLogsEndpoint.fetch([client.id]);
      expect(calls, client.id).toEqual(getCallLogs(client.id));
    }
    const res = await fetch("/api/v1/clients/110001/call-logs?limit=1");
    const page = await res.json();
    expectContract(
      "bff",
      { path: "/clients/{clientId}/call-logs", method: "get", status: 200 },
      page,
    );
    expect(page.page.nextCursor).toEqual(expect.any(String));
  });
});

describe("account identities in http mode", () => {
  it("match mock mode for every client in the book", async () => {
    const api = await signIn();
    const identities = await api.accountIdentitiesEndpoint.fetch([]);
    expect(requested).toEqual(["/api/v1/clients"]);
    const { getAccountIdentities } = await import("@/mocks/client-profiles");
    const mock = getAccountIdentities();
    expect(Object.keys(identities).sort()).toEqual(mockClients.map((c) => c.id).sort());
    for (const id of Object.keys(identities)) expect(identities[id], id).toEqual(mock[id]);
  });
});
