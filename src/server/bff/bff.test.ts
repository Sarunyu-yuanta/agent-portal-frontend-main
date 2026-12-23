// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectContract, expectSchema } from "@/server/testing/contract";
import { resetServerEnvForTests } from "@/server/env";
import { setUpstreamForTests } from "@/server/be/upstream";
import { mockUpstream } from "@/server/be/mock";
import {
  expireAccessTokenForTests,
  MOCK_LOCKED_EMPLOYEE_ID,
  MOCK_WRONG_PASSWORD,
} from "@/server/be/mock/auth";
import { resetSessionStoreForTests, sessionStore } from "./session";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as meRoute from "@/app/api/v1/session/me/route";
import * as clientsRoute from "@/app/api/v1/clients/route";
import * as resetRequestRoute from "@/app/api/v1/password-reset-requests/route";
import * as resetRoute from "@/app/api/v1/password-resets/route";

/**
 * Sign-in left the contract (Dev's central authentication system, 2026-12-23):
 * the stand-in `/session` is checked against its own shape (`sign-in-types`).
 */
function expectSessionView(body: unknown) {
  expect(body).toEqual({
    ic: expect.objectContaining({
      name: expect.any(String),
      role: expect.any(String),
      team: expect.any(String),
      initials: expect.any(String),
    }),
    expiresAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
  });
}

const ORIGIN = "http://portal.test";
const noParams = { params: Promise.resolve({}) };

function request(path: string, init: RequestInit & { cookie?: string } = {}) {
  const headers = new Headers(init.headers);
  if (init.cookie) headers.set("cookie", init.cookie);
  if (init.method && init.method !== "GET" && !headers.has("origin")) headers.set("origin", ORIGIN);
  if (init.body !== undefined) headers.set("content-type", "application/json");
  return new Request(`${ORIGIN}/api/v1${path}`, { ...init, headers });
}

async function signIn(employeeId = "100234", password = "correct-horse") {
  const res = await sessionRoute.POST(
    request("/session", { method: "POST", body: JSON.stringify({ employeeId, password }) }),
    noParams,
  );
  const setCookie = res.headers.get("set-cookie") ?? "";
  return { res, setCookie, cookie: setCookie.split(";")[0] ?? "" };
}

beforeEach(() => {
  resetServerEnvForTests();
  resetSessionStoreForTests();
});

afterEach(() => {
  setUpstreamForTests(undefined);
  vi.unstubAllEnvs();
  resetServerEnvForTests();
});

describe("POST /api/v1/session", () => {
  it("signs in: Session body, HttpOnly cookie, no token in the body", async () => {
    const { res, setCookie } = await signIn();
    expect(res.status).toBe(200);
    const body = await res.json();
    expectSessionView(body);
    expect(body.ic).toMatchObject({
      name: "Thanakorn Wattana",
      team: "Bangna Branch (BGN1A01)",
      initials: "TW",
    });
    expect(JSON.stringify(body)).not.toMatch(/mock_at|mock_rt/);

    expect(setCookie).toMatch(/^ic_session=[\w-]{43};/);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Path=/");
    expect(res.headers.get("x-request-id")).toBeTruthy();
  });

  it("sets Secure on the cookie in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    resetServerEnvForTests();
    const { setCookie } = await signIn();
    expect(setCookie).toContain("Secure");
  });

  it("passes the backend's error code through", async () => {
    const wrong = await signIn("100234", MOCK_WRONG_PASSWORD);
    expect(wrong.res.status).toBe(401);
    expect(wrong.res.headers.get("content-type")).toBe("application/problem+json");
    const problem = await wrong.res.json();
    expectSchema("bff", "Problem", problem);
    expect(problem.code).toBe("AUTH_INVALID_CREDENTIALS");
    expect(wrong.setCookie).toBe("");

    const locked = await signIn(MOCK_LOCKED_EMPLOYEE_ID, "x");
    expect(locked.res.status).toBe(423);
    expect((await locked.res.json()).code).toBe("AUTH_ACCOUNT_LOCKED");
  });

  it("400 for a missing field", async () => {
    const res = await sessionRoute.POST(
      request("/session", { method: "POST", body: JSON.stringify({ employeeId: "1" }) }),
      noParams,
    );
    expect(res.status).toBe(400);
    const problem = await res.json();
    expectSchema("bff", "Problem", problem);
    expect(problem.errors[0].field).toBe("password");
  });

  it("refuses a cross-origin sign-in (Origin check)", async () => {
    const res = await sessionRoute.POST(
      request("/session", {
        method: "POST",
        headers: { origin: "https://evil.example" },
        body: JSON.stringify({ employeeId: "1", password: "x" }),
      }),
      noParams,
    );
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("ORIGIN_NOT_ALLOWED");
  });

  it("accepts the configured PORTAL_ORIGIN", async () => {
    vi.stubEnv("PORTAL_ORIGIN", "https://portal.example");
    resetServerEnvForTests();
    const res = await sessionRoute.POST(
      request("/session", {
        method: "POST",
        headers: { origin: "https://portal.example" },
        body: JSON.stringify({ employeeId: "1", password: "x" }),
      }),
      noParams,
    );
    expect(res.status).toBe(200);
  });

  it("always issues a new session id (no fixation)", async () => {
    const first = await signIn();
    const res = await sessionRoute.POST(
      request("/session", {
        method: "POST",
        cookie: first.cookie,
        body: JSON.stringify({ employeeId: "100234", password: "x" }),
      }),
      noParams,
    );
    const second = (res.headers.get("set-cookie") ?? "").split(";")[0];
    expect(second).not.toBe(first.cookie);
    expect(await sessionStore().get(first.cookie.split("=")[1] ?? "")).toBeUndefined();
  });
});

describe("GET /api/v1/session/me and DELETE /api/v1/session", () => {
  it("returns the session while signed in, 401 SESSION_REQUIRED after sign-out", async () => {
    const { cookie } = await signIn();
    const me = await meRoute.GET(request("/session/me", { cookie }), noParams);
    expect(me.status).toBe(200);
    expectSessionView(await me.json());

    const out = await sessionRoute.DELETE(
      request("/session", { method: "DELETE", cookie }),
      noParams,
    );
    expect(out.status).toBe(204);
    expect(out.headers.get("set-cookie")).toMatch(/^ic_session=;.*Max-Age=0/);

    const after = await meRoute.GET(request("/session/me", { cookie }), noParams);
    expect(after.status).toBe(401);
    const problem = await after.json();
    expectSchema("bff", "Problem", problem);
    expect(problem.code).toBe("SESSION_REQUIRED");
    expect(after.headers.get("set-cookie")).toMatch(/Max-Age=0/);
  });

  it("sign-out is idempotent", async () => {
    const res = await sessionRoute.DELETE(request("/session", { method: "DELETE" }), noParams);
    expect(res.status).toBe(204);
  });
});

describe("token refresh", () => {
  it("refreshes an expired access token once, even for concurrent calls", async () => {
    const { cookie } = await signIn();
    const id = cookie.split("=")[1] ?? "";
    const before = await sessionStore().get(id);
    expireAccessTokenForTests(before!.accessToken);

    const refreshCalls = vi.fn();
    setUpstreamForTests(async (req) => {
      if (req.path === "/auth/token/refresh") refreshCalls();
      return mockUpstream(req);
    });

    const results = await Promise.all([
      clientsRoute.GET(request("/clients", { cookie }), noParams),
      clientsRoute.GET(request("/clients", { cookie }), noParams),
      meRoute.GET(request("/session/me", { cookie }), noParams),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(refreshCalls).toHaveBeenCalledTimes(1);
    const after = await sessionStore().get(id);
    expect(after!.accessToken).not.toBe(before!.accessToken);
  });

  it("ends the session when the refresh token is refused", async () => {
    const { cookie } = await signIn();
    const id = cookie.split("=")[1] ?? "";
    const session = await sessionStore().get(id);
    await sessionStore().set({ ...session!, accessExpiresAt: 0, refreshToken: "revoked" });

    const res = await clientsRoute.GET(request("/clients", { cookie }), noParams);
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe("SESSION_REQUIRED");
    expect(await sessionStore().get(id)).toBeUndefined();
  });
});

describe("GET /api/v1/clients", () => {
  it("returns the whole book in the BFF shape", async () => {
    const { cookie } = await signIn();
    const res = await clientsRoute.GET(request("/clients", { cookie }), noParams);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const body = await res.json();
    expectContract("bff", { path: "/clients", method: "get", status: 200 }, body);
    expect(body.page).toEqual({ nextCursor: null, total: 8 });

    const first = body.data.find((c: { id: string }) => c.id === "110001");
    expect(first).toMatchObject({
      name: "Thanakorn Wattana",
      nameTh: "ธนากร วัฒนา",
      segment: "UHNW",
      membershipTier: "ELITE",
      riskProfile: "AGGRESSIVE",
      aumThb: 450000000,
      cashThb: 81000000,
      cashIdlePct: 18,
      accountNo: "11000122",
      phone: "+66000000002",
    });
    expect(first.allocation).toContainEqual({ assetClass: "CASH", valueThb: 157500000, pct: 35 });
    expect(first.kycNextReviewDue).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("follows upstream cursors to the end", async () => {
    const { cookie } = await signIn();
    const pages: unknown[] = [];
    setUpstreamForTests(async (req) => {
      if (req.path === "/clients") {
        pages.push(req.query?.cursor ?? null);
        // Force tiny pages so the BFF has to walk them.
        return mockUpstream({ ...req, query: { ...req.query, limit: 3 } });
      }
      return mockUpstream(req);
    });
    const res = await clientsRoute.GET(request("/clients", { cookie }), noParams);
    const body = await res.json();
    expect(body.data).toHaveLength(8);
    expect(pages).toHaveLength(3);
  });

  it("401 without a session", async () => {
    const res = await clientsRoute.GET(request("/clients"), noParams);
    expect(res.status).toBe(401);
    expectContract("bff", { path: "/clients", method: "get", status: 401 }, await res.json());
  });

  it("503 UPSTREAM_UNAVAILABLE when the backend is down", async () => {
    const { cookie } = await signIn();
    vi.stubEnv("UPSTREAM_MODE", "http");
    vi.stubEnv("UPSTREAM_BASE_URL", "http://127.0.0.1:9/v1");
    vi.stubEnv("UPSTREAM_TIMEOUT_MS", "500");
    resetServerEnvForTests();
    const res = await clientsRoute.GET(request("/clients", { cookie }), noParams);
    expect(res.status).toBe(503);
    const problem = await res.json();
    expectContract("bff", { path: "/clients", method: "get", status: 503 }, problem);
    expect(problem.code).toBe("UPSTREAM_UNAVAILABLE");
  });
});

describe("password reset", () => {
  it("202 for any email, 400 RESET_TOKEN_INVALID for a bad link", async () => {
    const ask = await resetRequestRoute.POST(
      request("/password-reset-requests", {
        method: "POST",
        body: JSON.stringify({ email: "ic.user@example.com" }),
      }),
      noParams,
    );
    expect(ask.status).toBe(202);

    const bad = await resetRoute.POST(
      request("/password-resets", {
        method: "POST",
        body: JSON.stringify({ token: "expired", newPassword: "long-enough-1" }),
      }),
      noParams,
    );
    expect(bad.status).toBe(400);
    const problem = await bad.json();
    expectSchema("bff", "Problem", problem);
    expect(problem.code).toBe("RESET_TOKEN_INVALID");

    const good = await resetRoute.POST(
      request("/password-resets", {
        method: "POST",
        body: JSON.stringify({ token: "prt_ok", newPassword: "long-enough-1" }),
      }),
      noParams,
    );
    expect(good.status).toBe(204);
  });
});
