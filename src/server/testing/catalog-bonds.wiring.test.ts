// @vitest-environment node
/**
 * Bonds, http mode against mock mode: through the BFF routes and the mock
 * backend, every Thai bond, bond company and global bond issuer has to come
 * out the way the catalogue fixture reads it.
 *
 * The exceptions are the ones agreed for http mode (contracts/product-catalog.md,
 * decision log): a Thai bond's tenor, status tag and maturity are worked out
 * from its dates (the fixture writes them by hand, in three date formats);
 * "following" an issue is not in the contract; the global bond lists are the
 * issuers' own bonds (the fixture's Top pick and "all overseas" rows are
 * copies under other names); the issuer page's cards are the first
 * recommended issuers. The documents' download links exist only in http mode
 * (the fixture's buttons download nothing) and are checked elsewhere.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import { expectContract } from "@/server/testing/contract";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as fiListRoute from "@/app/api/v1/catalog/fixed-income-bonds/route";
import * as fiOneRoute from "@/app/api/v1/catalog/fixed-income-bonds/[bondId]/route";
import * as fiIssuersRoute from "@/app/api/v1/catalog/fixed-income-issuers/route";
import * as fiIssuerRoute from "@/app/api/v1/catalog/fixed-income-issuers/[issuerId]/route";
import * as gbListRoute from "@/app/api/v1/catalog/global-bonds/route";
import * as gbIssuersRoute from "@/app/api/v1/catalog/global-bond-issuers/route";
import * as gbIssuerRoute from "@/app/api/v1/catalog/global-bond-issuers/[issuerId]/route";
import {
  FIXED_INCOME_BONDS,
  getCompanyPrimaryBonds,
  getCompanySecondaryBonds,
  getFixedIncomeFilterCompanies,
  resolveFixedIncomeCompany,
  type FixedIncomeBond,
} from "@/features/catalog/fixed-income/lib/fixed-income-data";
import {
  GLOBAL_BOND_ISSUERS,
  RECOMMENDED_ISSUER_ROWS,
  type GlobalBondRow,
} from "@/features/catalog/global-bond/lib/global-bond-data";
import fixedIncomeRaw from "@/mocks/fixed-income.json";

let cookie = "";
const none = { params: Promise.resolve({}) };
let bodies: { path: string; body: unknown }[] = [];

type Route = {
  GET: (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
};
const ROUTES: [RegExp, Route, string?][] = [
  [/^\/api\/v1\/catalog\/fixed-income-bonds$/, fiListRoute as Route],
  [/^\/api\/v1\/catalog\/fixed-income-bonds\/([^/]+)$/, fiOneRoute as Route, "bondId"],
  [/^\/api\/v1\/catalog\/fixed-income-issuers$/, fiIssuersRoute as Route],
  [/^\/api\/v1\/catalog\/fixed-income-issuers\/([^/]+)$/, fiIssuerRoute as Route, "issuerId"],
  [/^\/api\/v1\/catalog\/global-bonds$/, gbListRoute as Route],
  [/^\/api\/v1\/catalog\/global-bond-issuers$/, gbIssuersRoute as Route],
  [/^\/api\/v1\/catalog\/global-bond-issuers\/([^/]+)$/, gbIssuerRoute as Route, "issuerId"],
];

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
  let response: Response | undefined;
  if (url.pathname === "/api/v1/session" && request.method === "POST") {
    response = await sessionRoute.POST(forward, none);
  } else {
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
  if (url.pathname.startsWith("/api/v1/catalog") && response.ok) {
    bodies.push({ path: url.pathname, body: await response.clone().json() });
  }
  return response;
}

async function loadFe() {
  vi.resetModules();
  const api = await import("@/features/catalog/api/bonds.api");
  const auth = await import("@/features/auth/api/auth.api");
  await auth.signIn({ identifier: "100234", password: "correct-horse" });
  return api;
}

beforeEach(() => {
  // A Thai bond's tenor and status tag count from today.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-09T03:00:00Z"));
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "http");
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "/api/v1");
  vi.stubGlobal("fetch", browserFetch);
  cookie = "";
  bodies = [];
  resetServerEnvForTests();
  resetSessionStoreForTests();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** The fields worked out from dates, and "following" — see the header. */
function asFixture({
  tenor: _t,
  maturity: _m,
  status: _s,
  statusLabel: _l,
  action: _a,
  ...rest
}: FixedIncomeBond) {
  // The download links are http mode's own (catalog-documents.wiring.test.ts).
  return { ...rest, documents: rest.documents.map(({ label }) => ({ label })) };
}

/** The fields an issuer's own bond rows do not carry in the fixture, and their download links. */
function asIssuerRow({
  issuerId: _i,
  ticker: _t,
  couponValue: _c,
  factsheetHref: _f,
  termSheetHref: _s,
  ...rest
}: GlobalBondRow) {
  return rest;
}

describe("Thai fixed income: BFF ↔ catalogue fixture", () => {
  it("answers in the BFF contract's shape", async () => {
    const fe = await loadFe();
    await fe.fixedIncomeBondsEndpoint.fetch(["th"]);
    await fe.fixedIncomeBondEndpoint.fetch(["mqdc482b-0", "th"]);
    await fe.fixedIncomeFilterCompaniesEndpoint.fetch([]);
    await fe.fixedIncomeCompanyEndpoint.fetch(["MQDC", "th"]);
    const paths = [
      "/catalog/fixed-income-bonds",
      "/catalog/fixed-income-bonds/{bondId}",
      "/catalog/fixed-income-issuers",
      "/catalog/fixed-income-issuers/{issuerId}",
    ];
    expect(bodies.length).toBe(paths.length);
    paths.forEach((path, i) =>
      expectContract("bff", { path, method: "get", status: 200 }, bodies[i]!.body),
    );
    expect((bodies[3]!.body as { unavailable: string[] }).unavailable).toEqual([]);
  });

  it("writes every primary-market bond the way the fixture does", async () => {
    const fe = await loadFe();
    const bonds = await fe.fixedIncomeBondsEndpoint.fetch(["th"]);
    expect(bonds.map(asFixture)).toEqual(FIXED_INCOME_BONDS.map(asFixture));
  });

  it("works the tenor, maturity and status tag out from the bond's dates", async () => {
    const fe = await loadFe();
    const mqdc = await fe.fixedIncomeBondEndpoint.fetch(["mqdc482b-0", "th"]);
    expect(mqdc?.maturity).toBe("10 ก.พ. 2572");
    expect(mqdc?.tenor).toBe("2 ปี 8 เดือน 1 วัน");
    // Its sale opens on 13 June: four days from the faked today.
    const tmn = await fe.fixedIncomeBondEndpoint.fetch(["tmn934b-0", "th"]);
    expect(tmn).toMatchObject({ status: "upcoming", statusLabel: "อีก 4 วัน", action: "follow" });
    const en = await fe.fixedIncomeBondEndpoint.fetch(["mqdc482b-sec-0", "en"]);
    expect(en).toMatchObject({
      maturity: "15 Mar 2028",
      subscriptionPeriod: "Anytime",
      guarantee: "Secured",
      couponPeriod: "Every 6 months",
    });
  });

  it("writes every company page the way the fixture does", async () => {
    const fe = await loadFe();
    const named = new Set(fixedIncomeRaw.companies.map((c) => c.id));
    for (const id of fixedIncomeRaw.companyOrder) {
      const page = await fe.fixedIncomeCompanyEndpoint.fetch([id, "th"]);
      const fixture = resolveFixedIncomeCompany(id)!;
      // A company the fixture builds from its first bond takes that bond's stamp,
      // in the bond's format; the backend's company has its own.
      const { updatedAt: _u, ...company } = page.company!;
      const { updatedAt: _f, ...expected } = fixture;
      expect(company).toEqual(expected);
      if (named.has(id)) expect(page.company!.updatedAt).toBe(fixture.updatedAt);
      expect(page.primaryBonds.map(asFixture)).toEqual(getCompanyPrimaryBonds(id).map(asFixture));
      expect(page.secondaryBonds.map(asFixture)).toEqual(
        getCompanySecondaryBonds(id).map(asFixture),
      );
    }
    expect(await fe.fixedIncomeFilterCompaniesEndpoint.fetch([])).toEqual(
      expect.arrayContaining(getFixedIncomeFilterCompanies()),
    );
  });

  it("finds nothing for an unknown bond or company", async () => {
    const fe = await loadFe();
    expect(await fe.fixedIncomeBondEndpoint.fetch(["nope", "th"])).toBeUndefined();
    expect((await fe.fixedIncomeCompanyEndpoint.fetch(["nope", "th"])).company).toBeNull();
  });
});

describe("Global bonds: BFF ↔ catalogue fixture", () => {
  it("answers in the BFF contract's shape", async () => {
    const fe = await loadFe();
    await fe.overseasBondsEndpoint.fetch([]);
    await fe.recommendedIssuersEndpoint.fetch([]);
    await fe.globalBondIssuerEndpoint.fetch(["apple"]);
    const paths = [
      "/catalog/global-bonds",
      "/catalog/global-bond-issuers",
      "/catalog/global-bond-issuers/{issuerId}",
    ];
    paths.forEach((path, i) =>
      expectContract("bff", { path, method: "get", status: 200 }, bodies[i]!.body),
    );
  });

  it("writes every issuer page the way the fixture does", async () => {
    const fe = await loadFe();
    for (const fixture of Object.values(GLOBAL_BOND_ISSUERS)) {
      const page = await fe.globalBondIssuerEndpoint.fetch([fixture.id]);
      expect({ ...page!.issuer, bonds: page!.issuer.bonds.map(asIssuerRow) }).toEqual(fixture);
      expect(page!.issuer.bonds.every((b) => b.issuerId === fixture.id)).toBe(true);
      expect(page!.recommended.length).toBe(3);
    }
    expect(await fe.globalBondIssuerEndpoint.fetch(["nope"])).toBeNull();
  });

  it("lists the recommended issuers as the fixture does", async () => {
    const fe = await loadFe();
    const rows = await fe.recommendedIssuersEndpoint.fetch([]);
    // Each row also carries its issuer's update time (decision log 2026-12-21).
    expect(rows.map(({ asOf: _, ...row }) => row)).toEqual(RECOMMENDED_ISSUER_ROWS);
    expect(rows.every((r) => typeof r.asOf === "string")).toBe(true);
    expect(fe.recommendedUpdatedAt(rows)).toMatchObject({
      long: expect.stringMatching(/ - \d\d\.\d\d$/),
    });
  });

  it("lists the issuers' own bonds, Top pick the ones marked", async () => {
    const fe = await loadFe();
    const issuerRows = Object.values(GLOBAL_BOND_ISSUERS).flatMap((i) => i.bonds);
    const listing = await fe.overseasBondsEndpoint.fetch([]);
    expect(listing.bonds.map(asIssuerRow)).toEqual(issuerRows);
    expect(listing.updatedAt).toBe("25 August 2026 - 09.00");
    const picks = await fe.globalBondTopPicksEndpoint.fetch([]);
    expect(picks.map((b) => b.id)).toEqual(issuerRows.filter((r) => r.topPick).map((r) => r.id));
  });
});
