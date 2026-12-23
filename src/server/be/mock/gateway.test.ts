// @vitest-environment node
/**
 * The mock backend over HTTP (`/mock-be/v1/...`) and the Mock DB behind it:
 * - the Upstream contract on the wire (JSON, Problem JSON, 204, files, headers);
 * - the BFF calling it with `UPSTREAM_MODE=http` — the path the real backend will take;
 * - writes kept in `MOCK_DB_DIR` across a restart, and `POST /mock-be/reset`.
 */
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectContract } from "@/server/testing/contract";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as notesRoute from "@/app/api/v1/notes/route";
import * as mockBeRoute from "@/app/mock-be/v1/[...path]/route";
import * as resetRoute from "@/app/mock-be/reset/route";
import { dropMockDbFromMemoryForTests, flushMockDb, resetMockDb } from "./db";
import { store as ordersStore } from "./orders-state";
import { resetMockNotesForTests } from "./notes";

const BASE = "http://mock.test/mock-be/v1";
type Handler = (r: Request, c: { params: Promise<{ path: string[] }> }) => Promise<Response>;

/** One request to the route, as Next would hand it over. */
function call(method: string, pathname: string, init: RequestInit = {}) {
  const url = new URL(`${BASE}${pathname}`);
  const segments = url.pathname.replace("/mock-be/v1/", "").split("/").map(decodeURIComponent);
  const handler = (mockBeRoute as unknown as Record<string, Handler>)[method]!;
  return handler(new Request(url, { method, ...init }), {
    params: Promise.resolve({ path: segments }),
  });
}

async function token(): Promise<string> {
  const res = await call("POST", "/auth/token", {
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ employeeId: "100234", password: "correct-horse" }),
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { accessToken: string }).accessToken;
}

const json = (accessToken: string, extra: Record<string, string> = {}) => ({
  authorization: `Bearer ${accessToken}`,
  "content-type": "application/json",
  ...extra,
});

/** `[id, title]` of every note the token's IC has. */
async function titles(accessToken: string): Promise<[string, string][]> {
  const res = await call("GET", "/notes?limit=200", {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { data: { id: string; title: string }[] }).data.map((n) => [
    n.id,
    n.title,
  ]);
}

let dbDir: string | undefined;

beforeEach(() => {
  vi.stubEnv("MOCK_BE_ENABLED", "true");
  resetMockDb();
  resetMockNotesForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetServerEnvForTests();
  resetMockDb();
  if (dbDir) rmSync(dbDir, { recursive: true, force: true });
  dbDir = undefined;
});

describe("/mock-be/v1 — the mock backend over HTTP", () => {
  it("is off unless MOCK_BE_ENABLED=true", async () => {
    vi.stubEnv("MOCK_BE_ENABLED", "");
    expect((await call("GET", "/me")).status).toBe(404);
    expect((await resetRoute.POST()).status).toBe(404);
  });

  it("answers JSON in the contract's shape and echoes X-Request-Id", async () => {
    const accessToken = await token();
    const res = await call("GET", "/me", {
      headers: { authorization: `Bearer ${accessToken}`, "x-request-id": "req-1" },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-request-id")).toBe("req-1");
    expectContract("upstream", { path: "/v1/me", method: "get", status: 200 }, await res.json());
  });

  it("takes the fixed `mock-token` (Swagger Authorize) as IC 100234", async () => {
    const res = await call("GET", "/me", { headers: { authorization: "Bearer mock-token" } });
    expect(res.status).toBe(200);
    expect((await res.json()).employeeId).toBe("100234");
  });

  it("answers errors as Problem JSON", async () => {
    const noToken = await call("GET", "/me");
    expect(noToken.status).toBe(401);
    expect(noToken.headers.get("content-type")).toBe("application/problem+json");
    expect((await noToken.json()).code).toBe("AUTH_TOKEN_EXPIRED");

    const accessToken = await token();
    const unknown = await call("GET", "/no-such-thing", {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(unknown.status).toBe(404);

    const badJson = await call("POST", "/notes", {
      headers: json(accessToken, { "idempotency-key": "k-bad" }),
      body: "{",
    });
    expect(badJson.status).toBe(400);
    expect((await badJson.json()).code).toBe("VALIDATION_FAILED");
  });

  it("does CRUD on notes: 201, merge patch, list, 204", async () => {
    const accessToken = await token();
    const created = await call("POST", "/notes", {
      headers: json(accessToken, { "idempotency-key": "k-1" }),
      body: JSON.stringify({
        clientIds: ["110001"],
        title: "Call back",
        body: "",
        reminderDate: null,
      }),
    });
    expect(created.status).toBe(201);
    const note = (await created.json()) as { id: string };
    expectContract("upstream", { path: "/v1/notes", method: "post", status: 201 }, note);

    const patched = await call("PATCH", `/notes/${note.id}`, {
      headers: json(accessToken, { "content-type": "application/merge-patch+json" }),
      body: JSON.stringify({ title: "Call back Monday" }),
    });
    expect(patched.status).toBe(200);
    expect((await patched.json()).title).toBe("Call back Monday");

    const list = await call("GET", "/notes?limit=200", {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    const ids = ((await list.json()) as { data: { id: string }[] }).data.map((n) => n.id);
    expect(ids).toContain(note.id);

    const removed = await call("DELETE", `/notes/${note.id}`, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(removed.status).toBe(204);
    expect(await removed.text()).toBe("");
  });

  it("serves files with their headers, and Range as 206", async () => {
    const accessToken = await token();
    const whole = await call("GET", "/documents/doc-rr-r24/content", {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(whole.status).toBe(200);
    expect(whole.headers.get("content-type")).toBe("application/pdf");
    const bytes = new Uint8Array(await whole.arrayBuffer());
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe("%PDF-");

    const part = await call("GET", "/documents/doc-rr-r24/content", {
      headers: { authorization: `Bearer ${accessToken}`, range: "bytes=0-9" },
    });
    expect(part.status).toBe(206);
    expect((await part.arrayBuffer()).byteLength).toBe(10);
  });
});

describe("BFF with UPSTREAM_MODE=http → /mock-be/v1", () => {
  it("signs in and creates a note over HTTP, as it will with the real backend", async () => {
    vi.stubEnv("UPSTREAM_MODE", "http");
    vi.stubEnv("UPSTREAM_BASE_URL", BASE);
    resetServerEnvForTests();
    resetSessionStoreForTests();

    const seen: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      seen.push(`${request.method} ${url.pathname}`);
      const segments = url.pathname.replace("/mock-be/v1/", "").split("/").map(decodeURIComponent);
      const handler = (mockBeRoute as unknown as Record<string, Handler>)[request.method]!;
      return handler(request, { params: Promise.resolve({ path: segments }) });
    });

    const origin = "http://portal.test";
    const signIn = await sessionRoute.POST(
      new Request(`${origin}/api/v1/session`, {
        method: "POST",
        headers: { "content-type": "application/json", origin },
        body: JSON.stringify({ employeeId: "100234", password: "correct-horse" }),
      }),
      { params: Promise.resolve({}) },
    );
    expect(signIn.status).toBe(200);
    const cookie = (signIn.headers.get("set-cookie") ?? "").split(";")[0]!;

    const created = await notesRoute.POST(
      new Request(`${origin}/api/v1/notes`, {
        method: "POST",
        headers: { "content-type": "application/json", origin, cookie, "idempotency-key": "k-2" },
        body: JSON.stringify({ clientIds: [], title: "Over HTTP", body: "", reminderAt: null }),
      }),
      { params: Promise.resolve({}) },
    );
    expect(created.status).toBe(201);
    expect(seen).toEqual([
      "POST /mock-be/v1/auth/token",
      "GET /mock-be/v1/me",
      "POST /mock-be/v1/notes",
    ]);
  });
});

describe("Mock DB — MOCK_DB_DIR", () => {
  it("keeps writes across a restart; reset goes back to the seed", async () => {
    dbDir = mkdtempSync(path.join(tmpdir(), "mock-db-"));
    vi.stubEnv("MOCK_DB_DIR", dbDir);

    const accessToken = await token();
    const created = await call("POST", "/notes", {
      headers: json(accessToken, { "idempotency-key": "k-3" }),
      body: JSON.stringify({ clientIds: [], title: "Kept", body: "", reminderDate: null }),
    });
    const { id } = (await created.json()) as { id: string };
    expect(existsSync(path.join(dbDir, "notes.json"))).toBe(true);

    // A restart: memory is gone, the files are not — the token and the note come back.
    dropMockDbFromMemoryForTests();
    expect(await titles(accessToken)).toContainEqual([id, "Kept"]);

    expect((await resetRoute.POST()).status).toBe(204);
    expect(existsSync(path.join(dbDir, "notes.json"))).toBe(false);
    const fresh = await token();
    expect((await titles(fresh)).map(([noteId]) => noteId)).not.toContain(id);
  });

  it("writes the orders store (Maps included) and reads it back the same", () => {
    dbDir = mkdtempSync(path.join(tmpdir(), "mock-db-"));
    vi.stubEnv("MOCK_DB_DIR", dbDir);
    const snapshot = () => {
      const { timers: _timers, ...rest } = ordersStore();
      return { ...rest, evidence: [...rest.evidence], bookVersions: [...rest.bookVersions] };
    };
    ordersStore().bookVersions.set("probe", 3);
    const before = snapshot();
    flushMockDb();
    dropMockDbFromMemoryForTests();
    expect(snapshot()).toEqual(before);
    expect(ordersStore().bookVersions).toBeInstanceOf(Map);
    expect(ordersStore().timers).toBeInstanceOf(Set);
  });
});
