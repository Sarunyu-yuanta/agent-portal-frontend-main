// @vitest-environment node
/**
 * Assets tab, Client Hub side panel and Product drawer, http mode:
 * `GET /clients/{id}/assets?view=` and `GET /product-holdings` through the BFF
 * routes and the mock backend, for every client in the book.
 *
 * Matches mock mode for the summary and the liabilities. Differs on purpose
 * (decision log 2026-12-21, Clients round 3):
 * - accounts, products and holdings are the client's own (`/holdings`, the same
 *   positions the Overview reads); mock mode shows one shared set for everyone
 * - the allocation bar is worked out from those holdings
 * - the Product view has no change figures (mock mode shows a fixed "+1,234.00")
 * - the Product drawer lists the products the book really holds and each one's
 *   own holders (mock mode: `product-sub-data`, holders = the class's first N)
 * - "last updated" is the data's `asOf`
 * - account numbers are the client's own, hidden the same way (`11***122`)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as assetsRoute from "@/app/api/v1/clients/[clientId]/assets/route";
import * as productHoldingsRoute from "@/app/api/v1/product-holdings/route";
import { expectContract } from "@/server/testing/contract";
import { mockClients } from "@/mocks/mock-data";
import { parseAmount } from "@/lib/client-utils";
import type * as ClientsApi from "@/features/clients/api/clients.api";

let cookie = "";
let requested: string[] = [];
const none = { params: Promise.resolve({}) };

type Route = {
  GET: (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
};
const ROUTES: [RegExp, Route, string?][] = [
  [/^\/api\/v1\/clients\/([^/]+)\/assets$/, assetsRoute as Route, "clientId"],
  [/^\/api\/v1\/product-holdings$/, productHoldingsRoute as Route],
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

type Api = typeof ClientsApi;

/** The same endpoint answered from the fixtures (mock mode). */
async function mockApi(): Promise<Api> {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "mock");
  vi.resetModules();
  const api = await import("@/features/clients/api/clients.api");
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "http");
  return api;
}

const sum = (values: number[]) => Math.round(values.reduce((a, b) => a + b, 0) * 100) / 100;

describe("Clients round 3 — Assets in http mode", () => {
  it("summary and liabilities match mock mode for every client", async () => {
    const mock = await mockApi();
    const api = await signIn();
    for (const client of mockClients) {
      const want = mock.clientAssetsEndpoint.peek([client.id, "account", "th"])!;
      const got = await api.clientAssetsEndpoint.fetch([client.id, "account", "th"]);
      const FIGURES = [
        "netValue",
        "changeAmount",
        "changePercent",
        "changePositive",
        "lineAvailable",
        "cash",
      ] as const;
      const figures = (x: typeof got.summary) => FIGURES.map((k) => x[k]);
      expect(figures(got.summary), client.id).toEqual(figures(want.summary));
      expect(got.liabilitiesAmount, client.id).toBe(want.liabilitiesAmount);
      expect(got.liabilitiesDetail?.categories, client.id).toEqual(
        want.liabilitiesDetail?.categories,
      );
    }
  });

  it("every account and product adds up to its holdings, and the holdings to the bar", async () => {
    const api = await signIn();
    for (const client of mockClients) {
      for (const view of ["account", "product"] as const) {
        const got = await api.clientAssetsEndpoint.fetch([client.id, view, "th"]);
        const label = `${client.id} ${view}`;
        expect(got.items.length, label).toBeGreaterThan(0);
        for (const item of got.items) {
          const detail = got.details[api.assetItemKey(item)];
          const held = detail!.sections.flatMap((s) => s.items.map((h) => parseAmount(h.value)));
          expect(sum(held), `${label} ${item.name}`).toBe(parseAmount(item.value));
          if (view === "product") {
            expect(item.changeAmount, label).toBeUndefined();
            expect(item.accountNo, label).toMatch(/^\d+(\.\d)?%$/);
          } else {
            // Hidden on screen like the fixture's "12***6-3" (Q-CL-19).
            expect(item.accountNo, label).toMatch(/^\d{2}\*{3}.{3}$/);
          }
        }
        expect(sum(got.slices.map((s) => s.percent)), label).toBeCloseTo(100, 0);
      }
    }
  });

  it("answers in the contract's shape; an unknown view is 400", async () => {
    await signIn();
    for (const view of ["account", "product"]) {
      const res = await fetch(`/api/v1/clients/110001/assets?view=${view}`);
      expectContract(
        "bff",
        { path: "/clients/{clientId}/assets", method: "get", status: 200 },
        await res.json(),
      );
    }
    expect((await fetch("/api/v1/clients/110001/assets?view=desk")).status).toBe(400);
    expect((await fetch("/api/v1/clients/999999/assets")).status).toBe(404);
  });

  it("the Product drawer lists each product's own holders", async () => {
    const api = await signIn();
    const inBook = new Set(mockClients.map((c) => c.id));
    const labels = ["หุ้นไทย", "กองทุนรวม", "ตราสารหนี้", "หุ้นต่างประเทศ", "เงินสด"];
    let products = 0;
    for (const label of labels) {
      for (const p of await api.assetClassProductsEndpoint.fetch([label])) {
        products++;
        expect(p.holders?.length, p.name).toBe(p.clientCount);
        expect(sum(p.holders!.map((h) => h.amountThb)), p.name).toBe(p.totalAmountThb);
        for (const h of p.holders!) {
          expect(inBook.has(h.clientId), h.clientId).toBe(true);
          expect(h.clientName, h.clientId).not.toBe(h.clientId);
        }
      }
    }
    expect(products).toBeGreaterThan(labels.length);
    const res = await fetch("/api/v1/product-holdings?assetClass=MUTUAL_FUND");
    expectContract(
      "bff",
      { path: "/product-holdings", method: "get", status: 200 },
      await res.json(),
    );
    expect((await fetch("/api/v1/product-holdings")).status).toBe(400);
  });
});

describe("Assets — liabilities that fail", () => {
  it("are named in `unavailable` and come back as a null breakdown", async () => {
    const { mockUpstream } = await import("@/server/be/mock");
    const { getClientAssets } = await import("@/server/bff/clients");
    const { problem } = await import("@/server/be/mock/router");
    const token = (
      await mockUpstream({
        method: "POST",
        path: "/auth/token",
        body: { employeeId: "100234", password: "correct-horse" },
        requestId: "t-1",
      })
    ).body as { accessToken: string };
    const failing = new Set(["/clients/110001/liabilities"]);
    const upstream = (async (request: Parameters<typeof mockUpstream>[0]) => {
      if (failing.has(request.path)) {
        throw problem(503, "SERVICE_UNAVAILABLE", "Service unavailable", "t-2");
      }
      return (await mockUpstream({ ...request, requestId: "t-2", accessToken: token.accessToken }))
        .body;
    }) as never;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const view = await getClientAssets(upstream, "110001", new URLSearchParams());
    expectContract("bff", { path: "/clients/{clientId}/assets", method: "get", status: 200 }, view);
    expect([view.unavailable, view.liabilities]).toEqual([["liabilities"], undefined]);
    expect(view.groups.length).toBeGreaterThan(0);

    failing.add("/clients/110001/holdings");
    await expect(getClientAssets(upstream, "110001", new URLSearchParams())).rejects.toMatchObject({
      status: 503,
    });
  });
});
