// @vitest-environment node
/**
 * The FE's `http` implementations against the real BFF route handlers (mock
 * upstream): `fetch` is routed in-process, with a cookie jar like a browser's.
 * Proves the zod schemas and BFF → app-type mapping end to end.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import { MOCK_LOCKED_EMPLOYEE_ID, MOCK_WRONG_PASSWORD } from "@/server/be/mock/auth";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as meRoute from "@/app/api/v1/session/me/route";
import * as clientsRoute from "@/app/api/v1/clients/route";
import * as resetRoute from "@/app/api/v1/password-resets/route";

type Handler = (
  request: Request,
  context: { params: Promise<Record<string, never>> },
) => Promise<Response>;
const ROUTES: Record<string, Partial<Record<string, Handler>>> = {
  "/api/v1/session": sessionRoute,
  "/api/v1/session/me": meRoute,
  "/api/v1/clients": clientsRoute,
  "/api/v1/password-resets": resetRoute,
};

const ORIGIN = "http://localhost";
let cookie = "";

async function browserFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const handler = ROUTES[url.pathname]?.[request.method];
  if (!handler) return new Response(null, { status: 404 });
  const headers = new Headers(request.headers);
  if (cookie) headers.set("cookie", cookie);
  if (request.method !== "GET") headers.set("origin", ORIGIN);
  const body = request.method === "GET" ? undefined : await request.text();
  const response = await handler(
    new Request(request.url, { method: request.method, headers, body }),
    {
      params: Promise.resolve({}),
    },
  );
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) cookie = /Max-Age=0/.test(setCookie) ? "" : (setCookie.split(";")[0] ?? "");
  return response;
}

/** The FE modules read `NEXT_PUBLIC_API_MODE` at import, so load them after stubbing it. */
async function loadFe() {
  vi.resetModules();
  const auth = await import("@/features/auth/api/auth.api");
  const session = await import("@/features/auth/api/session.api");
  const clients = await import("@/features/clients/api/clients.api");
  const errors = await import("@/lib/api/errors");
  return { ...auth, ...session, ...clients, ...errors };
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

describe("FE http endpoints ↔ BFF", () => {
  it("signs in, reads the IC and the book, signs out", async () => {
    const fe = await loadFe();
    expect(fe.clientsEndpoint.isMock).toBe(false);

    await fe.signIn({ identifier: "100234", password: "correct-horse" });
    expect(cookie).toMatch(/^ic_session=/);

    expect(await fe.currentIcEndpoint.fetch([])).toEqual({
      name: "Thanakorn Wattana",
      role: "Senior RM",
      team: "Bangna Branch (BGN1A01)",
      initials: "TW",
    });

    const clients = await fe.clientsEndpoint.fetch([]);
    expect(clients).toHaveLength(8);
    // Same fields as the bundled mock row, apart from the two the contract
    // does not carry (aiScore, lastContact), plus what the list adds: the KYC
    // renewal date and the contact (Clients round 4).
    const { mockClients, mockKYCData } = await import("@/mocks/mock-data");
    const { getClientProfile } = await import("@/mocks/client-profiles");
    const { clientKycExpiry, kycExpiry } =
      await import("@/features/client-profile/lib/client-detail-data");
    for (const mock of mockClients) {
      const row = clients.find((c) => c.id === mock.id)!;
      const profile = getClientProfile(mock.id)!;
      expect(row, mock.id).toEqual({
        ...mock,
        aiScore: 0,
        lastContact: "",
        kycNextReview: mockKYCData.find((k) => k.clientId === mock.id)?.nextReview ?? null,
        contact: {
          accountNo: profile.accountNo,
          phone: profile.phone,
          email: profile.email,
          lineId: profile.lineId ?? null,
        },
      });
      // Every KYC surface counts down from this: the same days as mock mode.
      expect(clientKycExpiry(row), mock.id).toEqual(kycExpiry(mock.id));
    }

    await fe.signOut();
    expect(cookie).toBe("");
    const error = await fe.currentIcEndpoint.fetch([]).catch((e: unknown) => e);
    expect(fe.problemCode(error)).toBe("SESSION_REQUIRED");
  });

  it("maps refused sign-ins to SignInError", async () => {
    const fe = await loadFe();
    await expect(
      fe.signIn({ identifier: "100234", password: MOCK_WRONG_PASSWORD }),
    ).rejects.toMatchObject({
      name: "SignInError",
      reason: "credentials",
    });
    await expect(
      fe.signIn({ identifier: MOCK_LOCKED_EMPLOYEE_ID, password: "x" }),
    ).rejects.toMatchObject({
      reason: "locked",
    });
  });

  it("maps a bad reset link to ResetLinkError", async () => {
    const fe = await loadFe();
    await expect(fe.resetPassword("expired", "long-enough-1")).rejects.toBeInstanceOf(
      fe.ResetLinkError,
    );
    await expect(fe.resetPassword("prt_ok", "long-enough-1")).resolves.toBeUndefined();
  });
});
