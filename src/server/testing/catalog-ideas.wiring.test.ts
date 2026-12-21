// @vitest-environment node
/**
 * Top Idea and Investment Solution, http mode against mock mode: through the
 * BFF aggregates and the mock backend, each idea and package has to come out
 * the way the catalogue fixture reads it, with its products in the same order.
 *
 * The exception agreed for http mode (contracts/product-catalog.md, decision
 * log): the backend lists each idea once, where the fixture's home strip and
 * grid repeat sectors to fill the row.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import { expectContract } from "@/server/testing/contract";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as ideasRoute from "@/app/api/v1/catalog/top-ideas/route";
import * as ideaRoute from "@/app/api/v1/catalog/top-ideas/[ideaId]/route";
import * as solutionsRoute from "@/app/api/v1/catalog/investment-solutions/route";
import * as solutionRoute from "@/app/api/v1/catalog/investment-solutions/[solutionId]/route";
import {
  INVESTMENT_SOLUTION_DETAIL_PRODUCTS,
  TOP_IDEA_DETAIL_PRODUCTS,
} from "@/features/catalog/structured-product/lib/structured-product-data";
import { TOP_IDEA_LIST } from "@/features/catalog/top-idea/lib/top-idea-data";
import { INVESTMENT_SOLUTIONS } from "@/features/catalog/robo-advisory/lib/investment-solution-data";

let cookie = "";
const none = { params: Promise.resolve({}) };
let bodies: { path: string; body: unknown }[] = [];

async function browserFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  if (cookie) headers.set("cookie", cookie);
  if (request.method !== "GET") headers.set("origin", "http://localhost");
  const forward = new Request(request.url, {
    method: request.method,
    headers,
    body: request.method === "GET" ? undefined : await request.text(),
  });
  let response: Response;
  const idea = /^\/api\/v1\/catalog\/top-ideas\/([^/]+)$/.exec(url.pathname);
  const solution = /^\/api\/v1\/catalog\/investment-solutions\/([^/]+)$/.exec(url.pathname);
  if (url.pathname === "/api/v1/session" && request.method === "POST") {
    response = await sessionRoute.POST(forward, none);
  } else if (url.pathname === "/api/v1/catalog/top-ideas") {
    response = await ideasRoute.GET(forward, none);
  } else if (url.pathname === "/api/v1/catalog/investment-solutions") {
    response = await solutionsRoute.GET(forward, none);
  } else if (idea) {
    response = await ideaRoute.GET(forward, {
      params: Promise.resolve({ ideaId: decodeURIComponent(idea[1]!) }),
    });
  } else if (solution) {
    response = await solutionRoute.GET(forward, {
      params: Promise.resolve({ solutionId: decodeURIComponent(solution[1]!) }),
    });
  } else {
    return new Response(null, { status: 404 });
  }
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0] ?? "";
  if (url.pathname.startsWith("/api/v1/catalog") && response.ok) {
    bodies.push({ path: url.pathname, body: await response.clone().json() });
  }
  return response;
}

async function loadFe() {
  vi.resetModules();
  const api = await import("@/features/catalog/api/top-ideas.api");
  const auth = await import("@/features/auth/api/auth.api");
  await auth.signIn({ identifier: "100234", password: "correct-horse" });
  return api;
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "http");
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "/api/v1");
  vi.stubGlobal("fetch", browserFetch);
  cookie = "";
  bodies = [];
  resetServerEnvForTests();
  resetSessionStoreForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Top Idea: BFF ↔ catalogue fixture", () => {
  it("answers in the BFF contract's shape", async () => {
    const fe = await loadFe();
    await fe.topIdeasEndpoint.fetch(["home"]);
    await fe.topIdeaEndpoint.fetch(["energy", "th"]);
    expect(bodies.map((b) => b.path)).toEqual([
      "/api/v1/catalog/top-ideas",
      "/api/v1/catalog/top-ideas/energy",
    ]);
    expectContract(
      "bff",
      { path: "/catalog/top-ideas", method: "get", status: 200 },
      bodies[0]!.body,
    );
    expectContract(
      "bff",
      { path: "/catalog/top-ideas/{ideaId}", method: "get", status: 200 },
      bodies[1]!.body,
    );
    expect((bodies[1]!.body as { unavailable: string[] }).unavailable).toEqual([]);
  });

  it("writes every idea the way the fixture does, once each", async () => {
    const fe = await loadFe();
    expect(await fe.topIdeasEndpoint.fetch(["home"])).toEqual(TOP_IDEA_LIST);
    expect(await fe.topIdeasEndpoint.fetch(["all"])).toEqual(TOP_IDEA_LIST);
  });

  it("gives an idea's page its products in the fixture's order", async () => {
    const fe = await loadFe();
    for (const idea of TOP_IDEA_LIST) {
      const page = await fe.topIdeaEndpoint.fetch([idea.id, "th"]);
      expect(page?.idea).toEqual(idea);
      expect(page?.products.map((p) => p.id)).toEqual(TOP_IDEA_DETAIL_PRODUCTS.map((p) => p.id));
    }
  });

  it("finds nothing for an id the backend does not know", async () => {
    const fe = await loadFe();
    expect(await fe.topIdeaEndpoint.fetch(["nope", "th"])).toBeNull();
    // A sector name is not an id — the route redirects it before asking.
    expect(await fe.topIdeaEndpoint.fetch(["Energy", "th"])).toBeNull();
  });
});

describe("Investment Solution: BFF ↔ catalogue fixture", () => {
  it("answers in the BFF contract's shape", async () => {
    const fe = await loadFe();
    await fe.investmentSolutionsEndpoint.fetch(["th"]);
    await fe.investmentSolutionEndpoint.fetch(["secure-income", "th"]);
    expectContract(
      "bff",
      { path: "/catalog/investment-solutions", method: "get", status: 200 },
      bodies[0]!.body,
    );
    expectContract(
      "bff",
      { path: "/catalog/investment-solutions/{solutionId}", method: "get", status: 200 },
      bodies[1]!.body,
    );
  });

  it("writes every package the way the fixture does, with its products", async () => {
    const fe = await loadFe();
    expect(await fe.investmentSolutionsEndpoint.fetch(["th"])).toEqual(INVESTMENT_SOLUTIONS);
    for (const solution of INVESTMENT_SOLUTIONS) {
      const page = await fe.investmentSolutionEndpoint.fetch([solution.id, "th"]);
      expect(page?.solution).toEqual(solution);
      expect(page?.products.map((p) => p.id)).toEqual(
        INVESTMENT_SOLUTION_DETAIL_PRODUCTS.map((p) => p.id),
      );
    }
    expect(await fe.investmentSolutionEndpoint.fetch(["nope", "th"])).toBeNull();
  });

  it("writes the tenor in the language asked for", async () => {
    const fe = await loadFe();
    const page = await fe.investmentSolutionEndpoint.fetch(["secure-income", "en"]);
    expect(page?.solution.tenor).toBe("12 months");
  });
});
