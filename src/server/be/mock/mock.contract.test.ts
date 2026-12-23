// @vitest-environment node
import { describe, expect, it } from "vitest";
import { expectContract, expectSchema } from "@/server/testing/contract";
import { UpstreamError, type UpstreamRequest } from "@/server/be/types";
import { MOCK_EXPIRED_RESET_TOKEN, MOCK_LOCKED_EMPLOYEE_ID, MOCK_WRONG_PASSWORD } from "./auth";
import { mockUpstream } from "./index";

/**
 * Sign-in left the contract (Dev's central authentication system, 2026-12-23):
 * the mock's stand-in `/auth/*` is checked against its own shape (`sign-in-types`).
 */
function expectTokens(body: unknown) {
  expect(body).toEqual({
    accessToken: expect.any(String),
    tokenType: "Bearer",
    expiresIn: expect.any(Number),
    refreshToken: expect.any(String),
    refreshExpiresIn: expect.any(Number),
  });
}

const requestId = "test-request-0001";

async function call(request: Omit<UpstreamRequest, "requestId">) {
  return mockUpstream({ ...request, requestId });
}

async function signIn() {
  const res = await call({
    method: "POST",
    path: "/auth/token",
    body: { employeeId: "100234", password: "correct-horse" },
  });
  return res.body as { accessToken: string; refreshToken: string };
}

async function failure(request: Omit<UpstreamRequest, "requestId">): Promise<UpstreamError> {
  try {
    await call(request);
  } catch (error) {
    if (error instanceof UpstreamError) return error;
    throw error;
  }
  throw new Error("expected the call to fail");
}

/** Every route of the mock backend answers in the shape of the Upstream contract. */
describe("mock backend matches the Upstream contract", () => {
  it("POST /v1/auth/token, /refresh, /logout", async () => {
    const tokens = await signIn();
    expectTokens(tokens);

    const refreshed = await call({
      method: "POST",
      path: "/auth/token/refresh",
      body: { refreshToken: tokens.refreshToken },
    });
    expectTokens(refreshed.body);

    // Rotation: the old refresh token is spent.
    const reused = await failure({
      method: "POST",
      path: "/auth/token/refresh",
      body: { refreshToken: tokens.refreshToken },
    });
    expect(reused.code).toBe("AUTH_REFRESH_TOKEN_INVALID");

    const logout = await call({
      method: "POST",
      path: "/auth/logout",
      body: { refreshToken: (refreshed.body as { refreshToken: string }).refreshToken },
    });
    expect(logout.status).toBe(204);
  });

  it("auth error paths answer with the documented Problem", async () => {
    const wrong = await failure({
      method: "POST",
      path: "/auth/token",
      body: { employeeId: "100234", password: MOCK_WRONG_PASSWORD },
    });
    expect(wrong.status).toBe(401);
    expect(wrong.code).toBe("AUTH_INVALID_CREDENTIALS");
    expectSchema("upstream", "Problem", wrong.problem);

    const locked = await failure({
      method: "POST",
      path: "/auth/token",
      body: { employeeId: MOCK_LOCKED_EMPLOYEE_ID, password: "x" },
    });
    expect(locked.code).toBe("AUTH_ACCOUNT_LOCKED");
    expectSchema("upstream", "Problem", locked.problem);

    const reset = await failure({
      method: "POST",
      path: "/auth/password-resets",
      body: { token: MOCK_EXPIRED_RESET_TOKEN, newPassword: "long-enough" },
    });
    expect(reset.code).toBe("RESET_TOKEN_INVALID");

    const short = await failure({
      method: "POST",
      path: "/auth/password-resets",
      body: { token: "prt_ok", newPassword: "short" },
    });
    expect(short.code).toBe("PASSWORD_POLICY_VIOLATION");
    expectSchema("upstream", "Problem", short.problem);
  });

  it("GET /v1/me", async () => {
    const { accessToken } = await signIn();
    const me = await call({ method: "GET", path: "/me", accessToken });
    expectContract("upstream", { path: "/v1/me", method: "get", status: 200 }, me.body);
  });

  it("refuses calls without a valid access token", async () => {
    const error = await failure({ method: "GET", path: "/clients", accessToken: "nope" });
    expect(error.status).toBe(401);
    expect(error.code).toBe("AUTH_TOKEN_EXPIRED");
  });

  it("GET /v1/clients with include=allocation,contact, paged by cursor", async () => {
    const { accessToken } = await signIn();
    const first = await call({
      method: "GET",
      path: "/clients",
      accessToken,
      query: { include: "allocation,contact", limit: 3 },
    });
    expectContract("upstream", { path: "/v1/clients", method: "get", status: 200 }, first.body);
    const page = first.body as {
      data: { allocation?: unknown; contact?: unknown }[];
      page: { nextCursor: string | null; total?: number };
    };
    expect(page.data).toHaveLength(3);
    expect(page.data[0]?.allocation).toBeDefined();
    expect(page.data[0]?.contact).toBeDefined();
    expect(page.page.nextCursor).not.toBeNull();

    const second = await call({
      method: "GET",
      path: "/clients",
      accessToken,
      query: { limit: 3, cursor: page.page.nextCursor },
    });
    const rows = (second.body as { data: { allocation?: unknown }[] }).data;
    expect(rows[0]?.allocation).toBeUndefined();
  });

  it("GET /v1/kyc-reviews/due", async () => {
    const { accessToken } = await signIn();
    const res = await call({
      method: "GET",
      path: "/kyc-reviews/due",
      accessToken,
      query: { dueWithinDays: 365 },
    });
    expectContract(
      "upstream",
      { path: "/v1/kyc-reviews/due", method: "get", status: 200 },
      res.body,
    );
  });

  it("an unknown path is a 404 Problem, not a crash", async () => {
    const error = await failure({ method: "GET", path: "/nothing-here" });
    expect(error.status).toBe(404);
  });
});

describe("mock backend — structured products (Catalog)", () => {
  const list = (accessToken: string, query: UpstreamRequest["query"]) =>
    call({ method: "GET", path: "/structured-products", accessToken, query });
  type Page = {
    data: { productId: string; desk: string; couponPa: number; topPick?: boolean }[];
    page: { total: number };
  };

  it("GET /v1/structured-products per desk, numbered pages", async () => {
    const { accessToken } = await signIn();
    for (const desk of ["GLOBAL_STRUCTURED", "THAI_STRUCTURED"]) {
      const res = await list(accessToken, { desk, limit: 200 });
      expectContract(
        "upstream",
        { path: "/v1/structured-products", method: "get", status: 200 },
        res.body,
      );
      const body = res.body as Page;
      expect(body.data.length).toBe(body.page.total);
      expect(body.data.every((p) => p.desk === desk)).toBe(true);
    }
    const second = (await list(accessToken, { desk: "GLOBAL_STRUCTURED", limit: 5, offset: 5 }))
      .body as Page;
    const all = (await list(accessToken, { desk: "GLOBAL_STRUCTURED", limit: 200 })).body as Page;
    expect(second.data.map((p) => p.productId)).toEqual(
      all.data.slice(5, 10).map((p) => p.productId),
    );
  });

  it("filters by topPick, coupon band and ids (in the order asked)", async () => {
    const { accessToken } = await signIn();
    const picks = (await list(accessToken, { topPick: "true" })).body as Page;
    expect(picks.data.length).toBeGreaterThan(0);
    expect(picks.data.every((p) => p.topPick)).toBe(true);

    const band = (await list(accessToken, { couponMin: 15, couponMax: 30, limit: 200 }))
      .body as Page;
    expect(band.data.every((p) => p.couponPa >= 15 && p.couponPa < 30)).toBe(true);

    const ids = (await list(accessToken, { ids: "thai-chips,ko-wmt" })).body as Page;
    expect(ids.data.map((p) => p.productId)).toEqual(["thai-chips", "ko-wmt"]);
  });

  it("GET /v1/structured-products/{productId}, and its errors", async () => {
    const { accessToken } = await signIn();
    const one = await call({ method: "GET", path: "/structured-products/ko-wmt", accessToken });
    expectContract(
      "upstream",
      { path: "/v1/structured-products/{productId}", method: "get", status: 200 },
      one.body,
    );
    const missing = await failure({
      method: "GET",
      path: "/structured-products/nope",
      accessToken,
    });
    expect(missing.status).toBe(404);
    expect(missing.code).toBe("PRODUCT_NOT_FOUND");

    const badDesk = await failure({
      method: "GET",
      path: "/structured-products",
      accessToken,
      query: { desk: "X" },
    });
    expect(badDesk.status).toBe(400);
    const badLimit = await failure({
      method: "GET",
      path: "/structured-products",
      accessToken,
      query: { limit: 500 },
    });
    expect(badLimit.code).toBe("VALIDATION_FAILED");
  });
});

describe("mock backend — Top Idea & Investment Solution (Catalog)", () => {
  it("GET /v1/top-ideas and /{ideaId}, and its 404", async () => {
    const { accessToken } = await signIn();
    const list = await call({ method: "GET", path: "/top-ideas", accessToken });
    expectContract("upstream", { path: "/v1/top-ideas", method: "get", status: 200 }, list.body);
    const ideas = (list.body as { data: { ideaId: string; productIds: string[] }[] }).data;
    expect(ideas.map((i) => i.ideaId)).toEqual([
      "energy",
      "material",
      "industrials",
      "consumer-discretionary",
      "consumer-staples",
    ]);
    const one = await call({ method: "GET", path: "/top-ideas/energy", accessToken });
    expectContract(
      "upstream",
      { path: "/v1/top-ideas/{ideaId}", method: "get", status: 200 },
      one.body,
    );
    // Every id an idea lists is a product the catalogue answers for.
    const products = await call({
      method: "GET",
      path: "/structured-products",
      accessToken,
      query: { ids: ideas[0]!.productIds.join(","), limit: 50 },
    });
    expect(
      (products.body as { data: { productId: string }[] }).data.map((p) => p.productId),
    ).toEqual(ideas[0]!.productIds);
    const missing = await failure({ method: "GET", path: "/top-ideas/Energy", accessToken });
    expect(missing.status).toBe(404);
  });

  it("GET /v1/investment-solutions and /{solutionId}, and its 404", async () => {
    const { accessToken } = await signIn();
    const list = await call({ method: "GET", path: "/investment-solutions", accessToken });
    expectContract(
      "upstream",
      { path: "/v1/investment-solutions", method: "get", status: 200 },
      list.body,
    );
    const one = await call({
      method: "GET",
      path: "/investment-solutions/high-conviction",
      accessToken,
    });
    expectContract(
      "upstream",
      { path: "/v1/investment-solutions/{solutionId}", method: "get", status: 200 },
      one.body,
    );
    expect(one.body).toMatchObject({ couponRange: { min: 35, max: 40 }, tenorMonths: 6 });
    const missing = await failure({
      method: "GET",
      path: "/investment-solutions/nope",
      accessToken,
    });
    expect(missing.status).toBe(404);
  });
});

describe("mock backend — bonds (Catalog)", () => {
  type Page = {
    data: { bondId: string; issuerId: string; market?: string }[];
    page: { total: number };
  };

  it("GET /v1/fixed-income-bonds, its filters, and one bond", async () => {
    const { accessToken } = await signIn();
    const all = await call({
      method: "GET",
      path: "/fixed-income-bonds",
      accessToken,
      query: { limit: 200 },
    });
    expectContract(
      "upstream",
      { path: "/v1/fixed-income-bonds", method: "get", status: 200 },
      all.body,
    );
    const body = all.body as Page;
    expect(body.page.total).toBe(16);
    const primary = (
      await call({
        method: "GET",
        path: "/fixed-income-bonds",
        accessToken,
        query: { market: "PRIMARY", limit: 200 },
      })
    ).body as Page;
    expect(primary.page.total).toBe(14);
    const mqdc = (
      await call({
        method: "GET",
        path: "/fixed-income-bonds",
        accessToken,
        query: { issuerId: "MQDC", limit: 200 },
      })
    ).body as Page;
    expect(mqdc.data.every((b) => b.issuerId === "MQDC")).toBe(true);
    const po = (
      await call({
        method: "GET",
        path: "/fixed-income-bonds",
        accessToken,
        query: { offerType: "PO", limit: 200 },
      })
    ).body as { data: { offerTypes: string[] }[] };
    expect(po.data.every((b) => b.offerTypes.includes("PO"))).toBe(true);

    const one = await call({ method: "GET", path: "/fixed-income-bonds/mqdc482b-0", accessToken });
    expectContract(
      "upstream",
      { path: "/v1/fixed-income-bonds/{bondId}", method: "get", status: 200 },
      one.body,
    );
    expect(one.body).toMatchObject({
      maturityDate: "2029-02-10",
      issuerRating: { rating: "BBB+", outlook: "STABLE" },
      subscription: { start: "2026-03-16", end: "2026-03-18" },
      updatedAt: "2025-09-10T02:00:00Z",
    });
    const missing = await failure({ method: "GET", path: "/fixed-income-bonds/nope", accessToken });
    expect(missing.status).toBe(404);
  });

  it("GET /v1/fixed-income-issuers and one issuer", async () => {
    const { accessToken } = await signIn();
    const list = await call({ method: "GET", path: "/fixed-income-issuers", accessToken });
    expectContract(
      "upstream",
      { path: "/v1/fixed-income-issuers", method: "get", status: 200 },
      list.body,
    );
    expect((list.body as { data: unknown[] }).data.length).toBe(8);
    const one = await call({ method: "GET", path: "/fixed-income-issuers/TTA", accessToken });
    expectContract(
      "upstream",
      { path: "/v1/fixed-income-issuers/{issuerId}", method: "get", status: 200 },
      one.body,
    );
    const missing = await failure({
      method: "GET",
      path: "/fixed-income-issuers/nope",
      accessToken,
    });
    expect(missing.status).toBe(404);
  });

  it("GET /v1/global-bonds, /v1/global-bond-issuers and one issuer", async () => {
    const { accessToken } = await signIn();
    const all = await call({
      method: "GET",
      path: "/global-bonds",
      accessToken,
      query: { limit: 200 },
    });
    expectContract("upstream", { path: "/v1/global-bonds", method: "get", status: 200 }, all.body);
    const apple = (
      await call({
        method: "GET",
        path: "/global-bonds",
        accessToken,
        query: { issuerId: "apple" },
      })
    ).body as Page;
    expect(apple.data.map((b) => b.bondId)).toEqual(["a1", "a2", "a3", "a4", "a5"]);
    const picks = (
      await call({ method: "GET", path: "/global-bonds", accessToken, query: { topPick: "true" } })
    ).body as { data: { topPick: boolean }[] };
    expect(picks.data.length).toBeGreaterThan(0);
    expect(picks.data.every((b) => b.topPick)).toBe(true);

    const issuers = await call({
      method: "GET",
      path: "/global-bond-issuers",
      accessToken,
      query: { recommended: "true" },
    });
    expectContract(
      "upstream",
      { path: "/v1/global-bond-issuers", method: "get", status: 200 },
      issuers.body,
    );
    const one = await call({ method: "GET", path: "/global-bond-issuers/apple", accessToken });
    expectContract(
      "upstream",
      { path: "/v1/global-bond-issuers/{issuerId}", method: "get", status: 200 },
      one.body,
    );
    const missing = await failure({
      method: "GET",
      path: "/global-bond-issuers/nope",
      accessToken,
    });
    expect(missing.status).toBe(404);
  });
});

describe("mock backend — mutual funds (Catalog)", () => {
  type Page = {
    data: {
      fundId: string;
      category: string;
      taxSavingType: string | null;
      return1yPct: number | null;
      symbol: string;
      amc: { amcId: string };
    }[];
    page: { nextCursor: string | null; total: number };
  };
  const funds = async (accessToken: string, query: Record<string, string | number>) =>
    (await call({ method: "GET", path: "/funds", accessToken, query })).body as Page;

  it("GET /v1/funds — every fund once, its filters, sort and cursor", async () => {
    const { accessToken } = await signIn();
    const all = await call({ method: "GET", path: "/funds", accessToken, query: { limit: 200 } });
    expectContract("upstream", { path: "/v1/funds", method: "get", status: 200 }, all.body);
    const body = all.body as Page;
    expect(body.page.total).toBe(28);
    expect(new Set(body.data.map((f) => f.fundId)).size).toBe(28);
    const symbols = body.data.map((f) => f.symbol);
    expect(symbols).toEqual([...symbols].sort((a, b) => a.localeCompare(b)));

    const first = await funds(accessToken, { limit: 10 });
    expect(first.data.length).toBe(10);
    const second = await funds(accessToken, { limit: 10, cursor: first.page.nextCursor! });
    expect(second.data[0]!.fundId).toBe(body.data[10]!.fundId);

    const foreign = await funds(accessToken, { category: "FOREIGN_EQUITY", limit: 200 });
    expect(foreign.data.length).toBeGreaterThan(0);
    expect(foreign.data.every((f) => f.category === "FOREIGN_EQUITY")).toBe(true);
    const tax = await funds(accessToken, { category: "TAX_SAVING", limit: 200 });
    expect(tax.data.length).toBeGreaterThan(0);
    expect(tax.data.every((f) => f.taxSavingType !== null)).toBe(true);
    const rmf = await funds(accessToken, { taxSavingType: "RMF", limit: 200 });
    expect(rmf.data.every((f) => f.taxSavingType === "RMF")).toBe(true);
    const kasset = await funds(accessToken, { amcId: "kasset,uobam", limit: 200 });
    expect(kasset.data.every((f) => ["kasset", "uobam"].includes(f.amc.amcId))).toBe(true);

    const top = await funds(accessToken, { sort: "-return1y", limit: 200 });
    const returns = top.data.map((f) => f.return1yPct ?? -Infinity);
    expect(returns).toEqual([...returns].sort((a, b) => b - a));
    const ids = await funds(accessToken, { ids: "mf-kfin,mf-ugisfx-n" });
    expect(ids.data.map((f) => f.fundId)).toEqual(["mf-kfin", "mf-ugisfx-n"]);

    const bad = await failure({ method: "GET", path: "/funds", accessToken, query: { sort: "x" } });
    expect(bad.status).toBe(400);
  });

  it("GET /v1/fund-themes, one theme, filter options and tax-saving rules", async () => {
    const { accessToken } = await signIn();
    const themes = await call({ method: "GET", path: "/fund-themes", accessToken });
    expectContract(
      "upstream",
      { path: "/v1/fund-themes", method: "get", status: 200 },
      themes.body,
    );
    expect((themes.body as { data: { themeId: string }[] }).data.map((t) => t.themeId)).toEqual([
      "ai",
      "finance",
      "health",
      "energy",
      "tech",
    ]);
    const ai = await call({ method: "GET", path: "/fund-themes/ai", accessToken });
    expectContract(
      "upstream",
      { path: "/v1/fund-themes/{themeId}", method: "get", status: 200 },
      ai.body,
    );
    expect(ai.body).toMatchObject({ heroTitle: "Semiconductor & Memory", iconUrl: null });
    const missing = await failure({ method: "GET", path: "/fund-themes/nope", accessToken });
    expect(missing.status).toBe(404);

    const options = await call({ method: "GET", path: "/fund-filter-options", accessToken });
    expectContract(
      "upstream",
      { path: "/v1/fund-filter-options", method: "get", status: 200 },
      options.body,
    );
    expect((options.body as { amcs: unknown[] }).amcs.length).toBe(18);

    const rules = await call({
      method: "GET",
      path: "/tax-saving-rules",
      accessToken,
      query: { taxYear: 2026 },
    });
    expectContract(
      "upstream",
      { path: "/v1/tax-saving-rules", method: "get", status: 200 },
      rules.body,
    );
  });

  it("GET /v1/funds/{fundId} for every fund, and its NAV history", async () => {
    const { accessToken } = await signIn();
    const list = await funds(accessToken, { limit: 200 });
    for (const f of list.data) {
      const one = await call({ method: "GET", path: `/funds/${f.fundId}`, accessToken });
      expectContract(
        "upstream",
        { path: "/v1/funds/{fundId}", method: "get", status: 200 },
        one.body,
      );
    }
    const ugis = (await call({ method: "GET", path: "/funds/mf-ugisfx-n", accessToken }))
      .body as Record<string, unknown>;
    expect(ugis).toMatchObject({
      fxRiskPolicy: "PARTIAL",
      acceptsCreditCard: true,
      fees: { frontEndPct: 0, backEndPct: 1, managementPct: 0.75 },
      facts: { registrationDate: "2024-07-11", foreignInvestment: true },
      trading: { purchaseCutoff: "15:30", redemptionCutoff: "15:30", settlementDays: 3 },
    });
    const missing = await failure({ method: "GET", path: "/funds/nope", accessToken });
    expect(missing.status).toBe(404);

    const history = await call({
      method: "GET",
      path: "/funds/mf-ugisfx-n/nav-history",
      accessToken,
    });
    expectContract(
      "upstream",
      { path: "/v1/funds/{fundId}/nav-history", method: "get", status: 200 },
      history.body,
    );
    const points = (history.body as { points: [string, number][] }).points;
    expect(points.at(-1)).toEqual(["2026-07-08", 10.3208]);
    const recent = (
      await call({
        method: "GET",
        path: "/funds/mf-ugisfx-n/nav-history",
        accessToken,
        query: { from: "2026-01-01" },
      })
    ).body as { points: [string, number][] };
    expect(recent.points.every(([d]) => d >= "2026-01-01")).toBe(true);
    const generated = await call({
      method: "GET",
      path: "/funds/mf-kfin/nav-history",
      accessToken,
    });
    expect((generated.body as { points: unknown[] }).points.length).toBeGreaterThan(200);
  });
});

describe("mock backend — search and rankings (Catalog)", () => {
  type Hits = { data: { category: string; title: string; target: { type: string } }[] };

  it("GET /v1/product-search — a term, a category, browsing, and bad input", async () => {
    const { accessToken } = await signIn();
    const search = async (query: Record<string, string>) =>
      (await call({ method: "GET", path: "/product-search", accessToken, query })).body as Hits;

    const wmt = await search({ q: "aapl" });
    expectContract("upstream", { path: "/v1/product-search", method: "get", status: 200 }, wmt);
    expect(wmt.data.length).toBeGreaterThan(0);
    expect(wmt.data.length).toBeLessThanOrEqual(20);

    const thai = await search({ category: "THAI_STRUCTURED" });
    expect(thai.data.length).toBeGreaterThan(0);
    expect(new Set(thai.data.map((h) => h.category))).toEqual(new Set(["THAI_STRUCTURED"]));
    const titles = thai.data.map((h) => h.title);
    expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b, "en")));

    const types = new Set((await search({})).data.map((h) => h.target.type));
    expect(types.size).toBeGreaterThan(0);

    expect(
      (await failure({ method: "GET", path: "/product-search", accessToken, query: { q: "w" } }))
        .status,
    ).toBe(400);
    expect(
      (
        await failure({
          method: "GET",
          path: "/product-search",
          accessToken,
          query: { category: "STOCK" },
        })
      ).status,
    ).toBe(400);
  });

  it("GET /v1/product-rankings — every group, one category, and bad input", async () => {
    const { accessToken } = await signIn();
    const all = await call({ method: "GET", path: "/product-rankings", accessToken });
    expectContract(
      "upstream",
      { path: "/v1/product-rankings", method: "get", status: 200 },
      all.body,
    );
    const groups = (all.body as { data: { category: string; measure: string }[] }).data;
    expect(groups.map((g) => g.category)).toEqual([
      "STOCK",
      "MUTUAL_FUND",
      "GLOBAL_STRUCTURED",
      "THAI_STRUCTURED",
      "GLOBAL_BOND",
      "FIXED_INCOME",
    ]);
    const one = await call({
      method: "GET",
      path: "/product-rankings",
      accessToken,
      query: { category: "FIXED_INCOME" },
    });
    expect((one.body as { data: unknown[] }).data.length).toBe(1);
    expect(
      (
        await failure({
          method: "GET",
          path: "/product-rankings",
          accessToken,
          query: { category: "TFEX" },
        })
      ).status,
    ).toBe(400);
  });
});

describe("mock backend — documents", () => {
  const content = async (accessToken: string, id: string, headers?: Record<string, string>) =>
    call({ method: "GET", path: `/documents/${id}/content`, accessToken, binary: true, headers });

  it("GET /v1/structured-products/{id} lists the package; each file is served at its size", async () => {
    const { accessToken } = await signIn();
    const product = await call({ method: "GET", path: "/structured-products/ko-wmt", accessToken });
    expectContract(
      "upstream",
      { path: "/v1/structured-products/{productId}", method: "get", status: 200 },
      product.body,
    );
    const docs = (
      product.body as {
        documents: { documentId: string; sizeBytes: number; mediaType: string; fileName: string }[];
      }
    ).documents;
    expect(docs.map((d) => d.fileName)).toEqual([
      "FCN_Presentation_KO-WMT.pdf",
      "Term_Sheet_KO-WMT.pdf",
      "Prospectus_KO-WMT.pdf",
      "Risk_Disclosure_KO-WMT.pdf",
      "KFS_KO-WMT.pdf",
      "Subscription_Form_KO-WMT.xlsx",
    ]);
    for (const d of docs) {
      const res = await content(accessToken, d.documentId);
      const bytes = res.body as Uint8Array;
      expect(res.status).toBe(200);
      expect(bytes.length).toBe(d.sizeBytes);
      expect(res.headers?.["content-type"]).toBe(d.mediaType);
      expect(res.headers?.["content-length"]).toBe(String(d.sizeBytes));
      expect(res.headers?.["content-disposition"]).toBe(
        `attachment; filename*=UTF-8''${encodeURIComponent(d.fileName)}`,
      );
      const magic = Buffer.from(bytes.subarray(0, 4)).toString("latin1");
      expect(magic).toBe(d.mediaType === "application/pdf" ? "%PDF" : "PK\u0003\u0004");
    }
  });

  it("answers a Range with 206, and an unknown file with 404", async () => {
    const { accessToken } = await signIn();
    const id = "doc-sp-ko-wmt-term_sheet";
    const whole = (await content(accessToken, id)).body as Uint8Array;
    const part = await content(accessToken, id, { Range: "bytes=0-99" });
    expect(part.status).toBe(206);
    expect(part.headers?.["content-range"]).toBe(`bytes 0-99/${whole.length}`);
    expect(Buffer.from(part.body as Uint8Array)).toEqual(Buffer.from(whole.subarray(0, 100)));
    const missing = await failure({
      method: "GET",
      path: "/documents/doc-nope/content",
      accessToken,
      binary: true,
    });
    expect(missing.status).toBe(404);
    expect(missing.code).toBe("DOCUMENT_NOT_FOUND");
  });
});

describe("mock backend — market data (Catalog)", () => {
  type Quote = { symbol: string; changePct: number };
  type Board = {
    header: { indexId?: string; sectorId?: string };
    data: Quote[];
    page: { nextCursor: string | null; total: number };
  };

  it("GET /v1/markets/{market}/overview — both boards", async () => {
    const { accessToken } = await signIn();
    for (const market of ["TH", "US"]) {
      const res = await call({ method: "GET", path: `/markets/${market}/overview`, accessToken });
      expectContract(
        "upstream",
        { path: "/v1/markets/{market}/overview", method: "get", status: 200 },
        res.body,
      );
      const o = res.body as Record<string, unknown[] | undefined>;
      expect(o.indices!.length).toBeGreaterThan(0);
      // The Thai board has DR / ETF cards, the US board ETF movers.
      if (market === "TH") expect([o.drs!.length, o.etfGainers]).toEqual([5, undefined]);
      else expect([o.drs, o.etfGainers!.length]).toEqual([undefined, 5]);
    }
    expect(
      (await failure({ method: "GET", path: "/markets/HK/overview", accessToken })).status,
    ).toBe(400);
  });

  it("GET /v1/market-indices/{id}/constituents and /v1/market-sectors/{id}/constituents", async () => {
    const { accessToken } = await signIn();
    const board = async (path: string, query: Record<string, string | number> = {}) =>
      (await call({ method: "GET", path, accessToken, query })).body as Board;

    const set = await board("/market-indices/index-th-set/constituents");
    expectContract(
      "upstream",
      { path: "/v1/market-indices/{indexId}/constituents", method: "get", status: 200 },
      set,
    );
    expect(set.header.indexId).toBe("index-th-set");
    // One entry per symbol, A–Z by default.
    expect(set.data.map((q) => q.symbol)).toEqual(["ADVANC", "BBL", "BDMS", "KTB", "PTTEP"]);
    expect(set.page.total).toBe(5);

    const gain = await board("/market-indices/index-us-s-p-500/constituents", {
      sort: "-changePct",
    });
    const pcts = gain.data.map((q) => q.changePct);
    expect(pcts).toEqual([...pcts].sort((a, b) => b - a));

    const paged = await board("/market-sectors/resources/constituents", { limit: 4 });
    expectContract(
      "upstream",
      { path: "/v1/market-sectors/{sectorId}/constituents", method: "get", status: 200 },
      paged,
    );
    expect([paged.data.length, paged.page.total]).toEqual([4, 10]);
    const rest = await board("/market-sectors/resources/constituents", {
      limit: 20,
      cursor: paged.page.nextCursor!,
    });
    expect(rest.data.length).toBe(6);
    expect(rest.page.nextCursor).toBeNull();

    // US sector ids carry the `us-` prefix (`industrials` exists in both taxonomies).
    expect((await board("/market-sectors/us-industrials/constituents")).header.sectorId).toBe(
      "us-industrials",
    );

    for (const path of [
      "/market-indices/index-th-nope/constituents",
      "/market-sectors/BBL/constituents",
    ]) {
      expect((await failure({ method: "GET", path, accessToken })).status).toBe(404);
    }
    expect(
      (
        await failure({
          method: "GET",
          path: "/market-indices/index-th-set/constituents",
          accessToken,
          query: { sort: "price" },
        })
      ).status,
    ).toBe(400);
  });

  it("GET /v1/depositary-receipts and /v1/etfs — filters and paging", async () => {
    const { accessToken } = await signIn();
    for (const path of ["/depositary-receipts", "/etfs"]) {
      const res = await call({ method: "GET", path, accessToken });
      expectContract("upstream", { path: `/v1${path}`, method: "get", status: 200 }, res.body);
      const all = res.body as { data: { symbol: string; country: string }[] };
      expect(all.data.length).toBe(7);
      expect(new Set(all.data.map((p) => p.symbol)).size).toBe(7);
      const us = (await call({ method: "GET", path, accessToken, query: { country: "us" } }))
        .body as typeof all;
      expect(us.data.every((p) => p.country === "US")).toBe(true);
      const several = (
        await call({ method: "GET", path, accessToken, query: { country: "TW,VN" } })
      ).body as typeof all;
      expect(new Set(several.data.map((p) => p.country))).toEqual(new Set(["TW", "VN"]));
      const none = (await call({ method: "GET", path, accessToken, query: { issuerId: "ktb" } }))
        .body as typeof all & { facets: { countries: string[] } };
      expect(none.data).toEqual([]);
      // The choices cover the whole market, whatever was filtered.
      expect(none.facets.countries).toEqual(["SG", "TW", "US", "VN"]);
    }
  });
});

describe("mock backend — one stock's Market Info (Catalog)", () => {
  it("GET /v1/securities/{symbol} and /depth — a Thai and a US stock", async () => {
    const { accessToken } = await signIn();
    for (const symbol of ["CPALL", "AAPL"]) {
      const detail = await call({ method: "GET", path: `/securities/${symbol}`, accessToken });
      expectContract(
        "upstream",
        { path: "/v1/securities/{symbol}", method: "get", status: 200 },
        detail.body,
      );
      expect((detail.body as { symbol: string }).symbol).toBe(symbol);

      const depth = await call({ method: "GET", path: `/securities/${symbol}/depth`, accessToken });
      expectContract(
        "upstream",
        { path: "/v1/securities/{symbol}/depth", method: "get", status: 200 },
        depth.body,
      );
      const book = depth.body as { bids: unknown[]; offers: unknown[]; trades: unknown[] };
      expect([book.bids.length, book.offers.length]).toEqual([10, 10]);
      expect(book.trades.length).toBeGreaterThan(0);
    }
    const cpall = (await call({ method: "GET", path: "/securities/CPALL", accessToken })).body as {
      quote: { price: string; changePct: number };
      volume: number;
      tradingStatus: string;
    };
    // The Figma sample: 50.50, -0.98 %, 31.10M shares, an open market.
    expect([cpall.quote.price, cpall.quote.changePct, cpall.volume, cpall.tradingStatus]).toEqual([
      "50.50",
      -0.98,
      31_100_000,
      "OPEN",
    ]);
    for (const path of ["/securities/NOPE", "/securities/NOPE/depth"]) {
      expect((await failure({ method: "GET", path, accessToken })).status).toBe(404);
    }
  });

  it("GET /v1/securities/{symbol}/price-series — every range, and a bad one", async () => {
    const { accessToken } = await signIn();
    for (const range of ["1D", "5D", "1M", "6M", "YTD", "1Y", "5Y"]) {
      const res = await call({
        method: "GET",
        path: "/securities/CPALL/price-series",
        accessToken,
        query: { range },
      });
      expectContract(
        "upstream",
        { path: "/v1/securities/{symbol}/price-series", method: "get", status: 200 },
        res.body,
      );
      const { points } = res.body as { points: { t: string }[] };
      expect(points.length).toBeGreaterThan(1);
      const times = points.map((p) => Date.parse(p.t));
      expect(times).toEqual([...times].sort((a, b) => a - b));
    }
    const bad = await failure({
      method: "GET",
      path: "/securities/CPALL/price-series",
      accessToken,
      query: { range: "2W" },
    });
    expect(bad.status).toBe(400);
  });
});

describe("mock backend — one stock's Related Product and Company tabs (Catalog)", () => {
  type Related = {
    drs: { symbol: string; issuedByYuanta: boolean }[];
    futures: unknown[];
    structuredProductIds: string[];
    fixedIncomeBondIds: string[];
    globalBondIds: string[];
    fundIds: string[];
  };

  it("GET /v1/securities/{symbol}/related-products — every category, DRs only, futures only", async () => {
    const { accessToken } = await signIn();
    const related = async (symbol: string) => {
      const res = await call({
        method: "GET",
        path: `/securities/${symbol}/related-products`,
        accessToken,
      });
      expectContract(
        "upstream",
        { path: "/v1/securities/{symbol}/related-products", method: "get", status: 200 },
        res.body,
      );
      return res.body as Related;
    };
    const count = (r: Related) => [
      r.drs.length,
      r.futures.length,
      r.structuredProductIds.length,
      r.fixedIncomeBondIds.length,
      r.globalBondIds.length,
      r.fundIds.length,
    ];
    const bbl = await related("BBL");
    expect(count(bbl)).toEqual([4, 4, 5, 3, 3, 3]);
    expect(bbl.drs.filter((d) => d.issuedByYuanta).map((d) => d.symbol)).toEqual(["XIAOMI19"]);
    expect(count(await related("ADVANC"))).toEqual([4, 0, 0, 0, 0, 0]);
    expect(count(await related("CPALL"))).toEqual([0, 4, 0, 0, 0, 0]);
    expect(
      (await failure({ method: "GET", path: "/securities/NOPE/related-products", accessToken }))
        .status,
    ).toBe(404);
  });

  it("the related ids resolve through the product lists, in the order asked", async () => {
    const { accessToken } = await signIn();
    const bbl = (
      await call({ method: "GET", path: "/securities/BBL/related-products", accessToken })
    ).body as Related;
    const list = async (path: string, ids: string[], extra: Record<string, string> = {}) =>
      (
        (await call({ method: "GET", path, accessToken, query: { ...extra, ids: ids.join(",") } }))
          .body as { data: Record<string, unknown>[] }
      ).data;
    const structured = await list("/structured-products", bbl.structuredProductIds, {
      status: "ALL",
    });
    expect(structured.map((p) => p.productId)).toEqual(bbl.structuredProductIds);
    const bonds = await list("/fixed-income-bonds", [...bbl.fixedIncomeBondIds].reverse());
    expect(bonds.map((b) => b.bondId)).toEqual([...bbl.fixedIncomeBondIds].reverse());
    const globalPage = await call({
      method: "GET",
      path: "/global-bonds",
      accessToken,
      query: { ids: bbl.globalBondIds.join(",") },
    });
    expectContract(
      "upstream",
      { path: "/v1/global-bonds", method: "get", status: 200 },
      globalPage.body,
    );
    const global = (globalPage.body as { data: Record<string, unknown>[] }).data;
    expect(global.map((b) => b.bondId)).toEqual(bbl.globalBondIds);
    const funds = await list("/funds", bbl.fundIds);
    expect(funds.map((f) => f.fundId)).toEqual(bbl.fundIds);
    const tooMany = Array.from({ length: 51 }, (_, i) => `id-${i}`).join(",");
    for (const path of ["/fixed-income-bonds", "/global-bonds"]) {
      expect(
        (await failure({ method: "GET", path, accessToken, query: { ids: tooMany } })).status,
      ).toBe(400);
    }
  });

  it("GET /v1/securities/{symbol}/corporate-actions — by ex-date range", async () => {
    const { accessToken } = await signIn();
    const actions = async (from: string, to: string) => {
      const res = await call({
        method: "GET",
        path: "/securities/BBL/corporate-actions",
        accessToken,
        query: { from, to },
      });
      expectContract(
        "upstream",
        { path: "/v1/securities/{symbol}/corporate-actions", method: "get", status: 200 },
        res.body,
      );
      return (res.body as { data: { type: string; exDate: string }[] }).data;
    };
    // The April 2026 grid (29 Mar – 9 May) holds all four of the Figma sample.
    expect((await actions("2026-03-29", "2026-05-09")).map((a) => `${a.type} ${a.exDate}`)).toEqual(
      ["XW 2026-04-02", "XT 2026-04-06", "XD 2026-04-29", "XT 2026-05-02"],
    );
    expect(await actions("2026-06-01", "2026-06-30")).toEqual([]);
    const xd = (await actions("2026-04-29", "2026-04-29"))[0] as Record<string, unknown>;
    expect([xd.recordDate, xd.paymentDate, xd.dividendPerShare]).toEqual([
      "2026-05-02",
      "2026-05-21",
      { amount: "0.70", currency: "THB" },
    ]);
    for (const query of [
      { from: "2026-04-01" },
      { from: "2026-05-01", to: "2026-04-01" },
      { from: "1/4/26", to: "2026-04-30" },
    ]) {
      expect(
        (
          await failure({
            method: "GET",
            path: "/securities/BBL/corporate-actions",
            accessToken,
            query,
          })
        ).status,
      ).toBe(400);
    }
  });
});

describe("mock backend — Portfolio Advisory (Catalog)", () => {
  type Plan = { planId: string; suitability?: string | null; documents?: { documentId: string }[] };
  const plans = async (accessToken: string, query: Record<string, string>) => {
    const res = await call({ method: "GET", path: "/advisory-plans", accessToken, query });
    expectContract(
      "upstream",
      { path: "/v1/advisory-plans", method: "get", status: 200 },
      res.body,
    );
    return (res.body as { data: Plan[] }).data;
  };

  it("GET /v1/advisory-plans — each kind, with and without a client", async () => {
    const { accessToken } = await signIn();
    const robo = await plans(accessToken, { type: "ROBO" });
    expect(robo.map((p) => [p.planId, p.suitability ?? null])).toEqual([
      ["alpha-wealth-growth", null],
      ["alpha-wealth-high-return", null],
    ]);
    expect((await plans(accessToken, { type: "DEFINIT" })).map((p) => p.planId)).toEqual([
      "dss",
      "dgs",
    ]);
    // Moderate clears a medium plan, not a high one; Conservative neither; Aggressive both.
    const verdicts = async (clientId: string) =>
      (await plans(accessToken, { type: "ROBO", clientId })).map((p) => p.suitability);
    expect(await verdicts("110002")).toEqual(["SUITABLE", "EXCEEDS_PROFILE"]);
    expect(await verdicts("110003")).toEqual(["EXCEEDS_PROFILE", "EXCEEDS_PROFILE"]);
    expect(await verdicts("110001")).toEqual(["SUITABLE", "SUITABLE"]);
  });

  it("rejects a missing type and a client outside the book; serves the plan files", async () => {
    const { accessToken } = await signIn();
    expect((await failure({ method: "GET", path: "/advisory-plans", accessToken })).status).toBe(
      400,
    );
    const outside = await failure({
      method: "GET",
      path: "/advisory-plans",
      accessToken,
      query: { type: "ROBO", clientId: "999999" },
    });
    expect([outside.status, outside.problem.code]).toEqual([403, "CLIENT_NOT_IN_BOOK"]);
    const [dss] = await plans(accessToken, { type: "DEFINIT" });
    const file = await call({
      method: "GET",
      path: `/documents/${dss!.documents![0]!.documentId}/content`,
      accessToken,
    });
    expect(file.status).toBe(200);
  });
});

describe("mock backend — one client (Clients)", () => {
  const get = async (accessToken: string, path: string, query?: Record<string, string>) =>
    (await call({ method: "GET", path, accessToken, query })).body;

  it("GET /v1/clients/{id}, /profile, /kyc", async () => {
    const { accessToken } = await signIn();
    const client = await get(accessToken, "/clients/110001");
    expectContract(
      "upstream",
      { path: "/v1/clients/{clientId}", method: "get", status: 200 },
      client,
    );
    expect(client).toMatchObject({ clientId: "110001", riskProfile: { level: 4 } });

    const profile = await get(accessToken, "/clients/110001/profile");
    expectContract(
      "upstream",
      { path: "/v1/clients/{clientId}/profile", method: "get", status: 200 },
      profile,
    );
    expect(profile).toMatchObject({
      primaryAccountNo: "11000122",
      phone: "+66000000002",
      birthDate: "1975-03-12",
      nationality: "TH",
      relationshipSince: "2018-01-01",
      familyMembers: [
        { relation: "SPOUSE", name: "Wanida Wattana" },
        { relation: "SON", name: "Natthawut Wattana" },
      ],
    });

    const kyc = (await get(accessToken, "/clients/110001/kyc")) as {
      forms: { formType: string; status: string; updatedAt: string }[];
    };
    expectContract(
      "upstream",
      { path: "/v1/clients/{clientId}/kyc", method: "get", status: 200 },
      kyc,
    );
    expect(kyc.forms.map((f) => [f.formType, f.status])).toEqual([
      ["WEALTH_DECLARATION", "COMPLETED"],
      ["FATCA_CRS", "PENDING"],
      ["W8BEN", "COMPLETED"],
      ["KNOWLEDGE_ASSESSMENT", "NOT_STARTED"],
      ["BOND_KNOWLEDGE_TEST", "NOT_STARTED"],
      ["SUITABILITY_TEST", "DUE_SOON"],
    ]);
    expect(kyc.forms[0]!.updatedAt).toBe("2024-07-24T03:00:00.000Z");
  });

  it("404 for no KYC record or an unknown client, 403 for another desk's client", async () => {
    const { accessToken } = await signIn();
    const noKyc = await failure({ method: "GET", path: "/clients/110008/kyc", accessToken });
    expect([noKyc.status, noKyc.problem.code]).toEqual([404, "NOT_FOUND"]);
    const unknown = await failure({ method: "GET", path: "/clients/999999/profile", accessToken });
    expect([unknown.status, unknown.problem.code]).toEqual([404, "CLIENT_NOT_FOUND"]);
    const other = await failure({ method: "GET", path: "/clients/220101", accessToken });
    expect([other.status, other.problem.code]).toEqual([403, "CLIENT_NOT_IN_BOOK"]);
  });

  it("GET /v1/clients/{id}/call-logs — newest first, paged, filtered by time", async () => {
    const { accessToken } = await signIn();
    const path = "/clients/110001/call-logs";
    type Page = {
      data: { callId: string; clientId: string; startedAt: string; durationSeconds: number }[];
      page: { nextCursor: string | null; total: number };
    };
    const all = (await get(accessToken, path)) as Page;
    expectContract(
      "upstream",
      { path: "/v1/clients/{clientId}/call-logs", method: "get", status: 200 },
      all,
    );
    const times = all.data.map((c) => c.startedAt);
    expect(times).toEqual([...times].sort().reverse());
    expect(all.data[0]).toMatchObject({ clientId: "110001", durationSeconds: expect.any(Number) });

    const first = (await get(accessToken, path, { limit: "2" })) as Page;
    expect(first.data).toHaveLength(2);
    const second = (await get(accessToken, path, {
      limit: "2",
      cursor: first.page.nextCursor!,
    })) as Page;
    expect(second.data[0]!.callId).toBe(all.data[2]!.callId);

    const since = all.data[1]!.startedAt;
    const recent = (await get(accessToken, path, { from: since })) as Page;
    expect(recent.data.map((c) => c.callId)).toEqual(all.data.slice(0, 2).map((c) => c.callId));
    const bad = await failure({ method: "GET", path, accessToken, query: { from: "yesterday" } });
    expect(bad.status).toBe(400);
  });
});

describe("mock backend — one client's portfolio and activity (Clients)", () => {
  const get = async (accessToken: string, path: string, query?: Record<string, string>) =>
    (await call({ method: "GET", path, accessToken, query })).body;

  it("GET /v1/clients/{id}/portfolio-summary, /allocation, /holdings, /activities", async () => {
    const { accessToken } = await signIn();
    const base = "/clients/110001";
    const summary = await get(accessToken, `${base}/portfolio-summary`);
    expectContract(
      "upstream",
      { path: "/v1/clients/{clientId}/portfolio-summary", method: "get", status: 200 },
      summary,
    );
    expect(summary).toMatchObject({
      netAssetValue: { amount: "450000000.00" },
      change: { amount: { amount: "55800000.00" }, percent: 12.4 },
      cashBalance: { amount: "81000000.00" },
    });
    expectContract(
      "upstream",
      { path: "/v1/clients/{clientId}/allocation", method: "get", status: 200 },
      await get(accessToken, `${base}/allocation`),
    );

    const holdings = (await get(accessToken, `${base}/holdings`)) as {
      data: { symbol: string; assetClass: string; marketValue: { amount: string } }[];
    };
    expectContract(
      "upstream",
      { path: "/v1/clients/{clientId}/holdings", method: "get", status: 200 },
      holdings,
    );
    expect(holdings.data.map((h) => [h.symbol, h.assetClass])).toEqual([
      ["PTT-PCL", "THAI_EQUITY"],
      ["BBL-EQUITY-FUND", "MUTUAL_FUND"],
      ["THAI-GOV-BOND-2028", "FIXED_INCOME"],
      ["AAPL", "GLOBAL_EQUITY"],
      ["CASH-MMF", "CASH"],
    ]);
    const funds = (await get(accessToken, `${base}/holdings`, { assetClass: "MUTUAL_FUND" })) as {
      data: unknown[];
    };
    expect(funds.data).toHaveLength(1);

    const activity = (await get(accessToken, `${base}/activities`, { limit: "3" })) as {
      data: { type: string; title: string; occurredAt: string }[];
    };
    expectContract(
      "upstream",
      { path: "/v1/clients/{clientId}/activities", method: "get", status: 200 },
      activity,
    );
    expect(activity.data.map((a) => [a.type, a.occurredAt])).toEqual([
      ["CALL", "2026-05-26T03:00:00.000Z"],
      ["PROPOSAL_SENT", "2026-05-22T03:00:00.000Z"],
      ["KYC_REMINDER", "2026-05-20T03:00:00.000Z"],
    ]);
  });

  it("rejects an unknown asset class and an out-of-range limit", async () => {
    const { accessToken } = await signIn();
    const badClass = await failure({
      method: "GET",
      path: "/clients/110001/holdings",
      accessToken,
      query: { assetClass: "GOLD" },
    });
    expect(badClass.status).toBe(400);
    const badLimit = await failure({
      method: "GET",
      path: "/clients/110001/activities",
      accessToken,
      query: { limit: "51" },
    });
    expect(badLimit.status).toBe(400);
  });
});

describe("mock backend — accounts, liabilities and product holdings (Clients)", () => {
  const get = async (accessToken: string, path: string, query?: Record<string, string>) =>
    (await call({ method: "GET", path, accessToken, query })).body;

  it("GET /v1/clients/{id}/accounts and /liabilities", async () => {
    const { accessToken } = await signIn();
    const accounts = (await get(accessToken, "/clients/110001/accounts")) as {
      data: { accountNo: string }[];
    };
    expectContract(
      "upstream",
      { path: "/v1/clients/{clientId}/accounts", method: "get", status: 200 },
      accounts,
    );
    // Every holding sits in one of the client's accounts.
    const holdings = (await get(accessToken, "/clients/110001/holdings")) as {
      data: { accountNo: string }[];
    };
    const numbers = new Set(accounts.data.map((a) => a.accountNo));
    expect(holdings.data.every((h) => numbers.has(h.accountNo))).toBe(true);

    expectContract(
      "upstream",
      { path: "/v1/clients/{clientId}/liabilities", method: "get", status: 200 },
      await get(accessToken, "/clients/110001/liabilities"),
    );
  });

  it("GET /v1/product-holdings sums one asset class across the book, page by page", async () => {
    const { accessToken } = await signIn();
    type Page = {
      data: { symbol: string; clientCount: number; holders: unknown[] }[];
      page: { nextCursor: string | null };
    };
    const all = (await get(accessToken, "/product-holdings", {
      assetClass: "MUTUAL_FUND",
    })) as Page;
    expectContract("upstream", { path: "/v1/product-holdings", method: "get", status: 200 }, all);
    expect(all.data.length).toBeGreaterThan(1);
    for (const p of all.data) expect(p.clientCount, p.symbol).toBe(p.holders.length);

    const first = (await get(accessToken, "/product-holdings", {
      assetClass: "MUTUAL_FUND",
      limit: "1",
    })) as Page;
    expect(first.data.map((p) => p.symbol)).toEqual([all.data[0]!.symbol]);
    const second = (await get(accessToken, "/product-holdings", {
      assetClass: "MUTUAL_FUND",
      limit: "1",
      cursor: first.page.nextCursor!,
    })) as Page;
    expect(second.data.map((p) => p.symbol)).toEqual([all.data[1]!.symbol]);

    const missing = await failure({ method: "GET", path: "/product-holdings", accessToken });
    expect(missing.status).toBe(400);
  });
});

describe("mock backend — notes (Notes)", () => {
  const notesSpec = (method: string, status: number, path = "/v1/notes") => ({
    path,
    method,
    status,
  });

  it("lists, creates (idempotently), patches and deletes a note", async () => {
    const { resetMockNotesForTests } = await import("./notes");
    resetMockNotesForTests();
    const { accessToken } = await signIn();

    const list = (await call({ method: "GET", path: "/notes", accessToken })).body as {
      data: { id: string }[];
      page: { total: number };
    };
    expectContract("upstream", notesSpec("get", 200), list);
    expect(list.page.total).toBe(list.data.length);

    const draft = {
      clientIds: ["110001"],
      title: "Call back",
      body: "",
      reminderDate: "2026-12-30",
    };
    const created = await call({
      method: "POST",
      path: "/notes",
      accessToken,
      idempotencyKey: "key-note-0001",
      body: draft,
    });
    expect(created.status).toBe(201);
    expectContract("upstream", notesSpec("post", 201), created.body);
    const again = await call({
      method: "POST",
      path: "/notes",
      accessToken,
      idempotencyKey: "key-note-0001",
      body: draft,
    });
    const id = (created.body as { id: string }).id;
    expect((again.body as { id: string }).id).toBe(id);

    const patched = await call({
      method: "PATCH",
      path: `/notes/${id}`,
      accessToken,
      body: { body: "Discussed bonds", reminderDate: null },
    });
    expectContract("upstream", notesSpec("patch", 200, "/v1/notes/{noteId}"), patched.body);
    expect(patched.body).toMatchObject({
      title: "Call back",
      body: "Discussed bonds",
      reminderDate: null,
    });

    const byClient = (
      await call({ method: "GET", path: "/notes", accessToken, query: { clientId: "110001" } })
    ).body as { data: { id: string }[] };
    expect(byClient.data.map((n) => n.id)).toEqual([id]);

    expect((await call({ method: "DELETE", path: `/notes/${id}`, accessToken })).status).toBe(204);
    expect((await call({ method: "DELETE", path: `/notes/${id}`, accessToken })).status).toBe(204);
    expect((await failure({ method: "DELETE", path: "/notes/nt-nope", accessToken })).status).toBe(
      404,
    );
  });

  it("refuses an empty note, a client outside the book and a bad date", async () => {
    const { accessToken } = await signIn();
    const empty = await failure({
      method: "POST",
      path: "/notes",
      accessToken,
      body: { clientIds: [], title: " ", body: "" },
    });
    expect([empty.status, empty.problem.code]).toEqual([422, "NOTE_EMPTY"]);
    const outside = await failure({
      method: "POST",
      path: "/notes",
      accessToken,
      body: { clientIds: ["220101"], title: null, body: "x" },
    });
    expect([outside.status, outside.problem.code]).toEqual([403, "CLIENT_NOT_IN_BOOK"]);
    const badDate = await failure({
      method: "GET",
      path: "/notes",
      accessToken,
      query: { reminderFrom: "30/12/2026" },
    });
    expect(badDate.status).toBe(400);
  });
});

describe("mock backend — calendar feeds (Calendar)", () => {
  const range = { from: "2026-12-01", to: "2026-12-31" };

  it("answers the three lists in the contract's shape", async () => {
    const { accessToken } = await signIn();
    const actions = (
      await call({ method: "GET", path: "/calendar/corporate-actions", accessToken, query: range })
    ).body as { data: { assetClass: string; clientIds: string[]; product: unknown }[] };
    expectContract(
      "upstream",
      { path: "/v1/calendar/corporate-actions", method: "get", status: 200 },
      actions,
    );
    expect(actions.data.length).toBeGreaterThan(0);
    expect(actions.data.some((a) => a.product)).toBe(true);
    const events = (
      await call({ method: "GET", path: "/calendar/market-events", accessToken, query: range })
    ).body as { data: unknown[] };
    expectContract(
      "upstream",
      { path: "/v1/calendar/market-events", method: "get", status: 200 },
      events,
    );
    expect(events.data.length).toBeGreaterThan(0);
    const holidays = (
      await call({ method: "GET", path: "/market-holidays", accessToken, query: range })
    ).body as { data: { date: string; market: string }[] };
    expectContract(
      "upstream",
      { path: "/v1/market-holidays", method: "get", status: 200 },
      holidays,
    );
    expect(holidays.data.length).toBeGreaterThan(0);
    expect(holidays.data.every((h) => h.date >= range.from && h.date <= range.to)).toBe(true);
  });

  it("filters by asset class, client and market", async () => {
    const { accessToken } = await signIn();
    const all = (
      await call({ method: "GET", path: "/calendar/corporate-actions", accessToken, query: range })
    ).body as { data: { assetClass: string; clientIds: string[] }[] };
    const bonds = (
      await call({
        method: "GET",
        path: "/calendar/corporate-actions",
        accessToken,
        query: { ...range, assetClass: "FIXED_INCOME" },
      })
    ).body as typeof all;
    expect(bonds.data.length).toBeGreaterThan(0);
    expect(bonds.data.every((a) => a.assetClass === "FIXED_INCOME")).toBe(true);
    const clientId = all.data.find((a) => a.clientIds[0])!.clientIds[0]!;
    const mine = (
      await call({
        method: "GET",
        path: "/calendar/corporate-actions",
        accessToken,
        query: { ...range, clientId },
      })
    ).body as typeof all;
    expect(mine.data.length).toBeGreaterThan(0);
    expect(mine.data.every((a) => a.clientIds.includes(clientId))).toBe(true);
    const yearHolidays = (
      await call({
        method: "GET",
        path: "/market-holidays",
        accessToken,
        query: { from: "2026-01-01", to: "2026-12-31" },
      })
    ).body as { data: { market: string }[] };
    const market = yearHolidays.data[0]!.market;
    const oneMarket = (
      await call({
        method: "GET",
        path: "/market-holidays",
        accessToken,
        query: { from: "2026-01-01", to: "2026-12-31", market },
      })
    ).body as typeof yearHolidays;
    expect(oneMarket.data.length).toBeGreaterThan(0);
    expect(oneMarket.data.every((h) => h.market === market)).toBe(true);
  });

  it("refuses a bad or too-long range and an unsigned call", async () => {
    const { accessToken } = await signIn();
    for (const query of [
      { from: "2026-12-01" },
      { from: "2026-12-31", to: "2026-12-01" },
      { from: "2026-01-01", to: "2027-03-01" },
    ]) {
      const error = await failure({
        method: "GET",
        path: "/calendar/market-events",
        accessToken,
        query,
      });
      expect([error.status, error.problem.code]).toEqual([400, "VALIDATION_FAILED"]);
    }
    expect((await failure({ method: "GET", path: "/market-holidays", query: range })).status).toBe(
      401,
    );
  });
});

describe("mock backend — risk alerts and the book's call log (Command Center)", () => {
  it("lists alerts, records an acknowledgement and lists it back", async () => {
    const { resetMockRiskAlertsForTests } = await import("./command-center");
    resetMockRiskAlertsForTests();
    const { accessToken } = await signIn();
    const list = (await call({ method: "GET", path: "/risk-alerts", accessToken })).body as {
      data: { id: string; category: string; acknowledgement: unknown }[];
    };
    expectContract("upstream", { path: "/v1/risk-alerts", method: "get", status: 200 }, list);
    expect(list.data.length).toBe(12);
    expect(list.data.every((a) => a.acknowledgement === null)).toBe(true);

    const ack = await call({
      method: "POST",
      path: "/risk-alerts/ra-02/acknowledgements",
      accessToken,
      body: { severity: "WARNING", dueZone: "TOMORROW" },
    });
    expect(ack.status).toBe(201);
    expectContract(
      "upstream",
      { path: "/v1/risk-alerts/{alertId}/acknowledgements", method: "post", status: 201 },
      ack.body,
    );
    const after = (await call({ method: "GET", path: "/risk-alerts", accessToken })).body as {
      data: { id: string; acknowledgement: { severity: string; dueZone: string } | null }[];
    };
    expect(after.data.find((a) => a.id === "ra-02")?.acknowledgement).toMatchObject({
      severity: "WARNING",
      dueZone: "TOMORROW",
    });

    const margin = (
      await call({
        method: "GET",
        path: "/risk-alerts",
        accessToken,
        query: { category: "MARGIN" },
      })
    ).body as typeof list;
    expect(margin.data.length).toBeGreaterThan(0);
    expect(margin.data.every((a) => a.category === "MARGIN")).toBe(true);
  });

  it("refuses to acknowledge an unknown, undismissible or badly described alert", async () => {
    const { accessToken } = await signIn();
    const body = { severity: "CRITICAL", dueZone: "TODAY" };
    const unknown = await failure({
      method: "POST",
      path: "/risk-alerts/ra-99/acknowledgements",
      accessToken,
      body,
    });
    expect([unknown.status, unknown.problem.code]).toEqual([404, "ALERT_NOT_FOUND"]);
    const locked = await failure({
      method: "POST",
      path: "/risk-alerts/ra-01/acknowledgements",
      accessToken,
      body,
    });
    expect([locked.status, locked.problem.code]).toEqual([422, "ALERT_NOT_DISMISSIBLE"]);
    const bad = await failure({
      method: "POST",
      path: "/risk-alerts/ra-02/acknowledgements",
      accessToken,
      body: { severity: "WARNING", dueZone: "SOON" },
    });
    expect(bad.status).toBe(400);
  });

  it("pages the book's call log by offset, newest first, and filters by client", async () => {
    const { accessToken } = await signIn();
    const first = (
      await call({ method: "GET", path: "/call-logs", accessToken, query: { limit: 10 } })
    ).body as { data: { startedAt: string; clientId: string }[]; page: { total: number } };
    expectContract("upstream", { path: "/v1/call-logs", method: "get", status: 200 }, first);
    expect(first.data.length).toBe(10);
    const rest = (
      await call({
        method: "GET",
        path: "/call-logs",
        accessToken,
        query: { limit: 10, offset: 10 },
      })
    ).body as typeof first;
    const all = [...first.data, ...rest.data];
    expect(all.length).toBe(first.page.total);
    expect(all.map((c) => c.startedAt)).toEqual([...all.map((c) => c.startedAt)].sort().reverse());
    const clientId = all[0]!.clientId;
    const mine = (
      await call({
        method: "GET",
        path: "/call-logs",
        accessToken,
        query: { clientId, limit: 100 },
      })
    ).body as typeof first;
    expect(mine.data.length).toBeGreaterThan(0);
    expect(mine.data.every((c) => c.clientId === clientId)).toBe(true);

    const outside = await failure({
      method: "GET",
      path: "/call-logs",
      accessToken,
      query: { clientId: "220101" },
    });
    expect([outside.status, outside.problem.code]).toEqual([403, "CLIENT_NOT_IN_BOOK"]);
    expect(
      (await failure({ method: "GET", path: "/call-logs", accessToken, query: { limit: 7 } }))
        .status,
    ).toBe(400);
  });
});

describe("mock backend — House View and analysts (Insights)", () => {
  it("lists editions, one edition, one article and the analysts in the contract's shape", async () => {
    const { accessToken } = await signIn();
    const list = (await call({ method: "GET", path: "/house-view-editions", accessToken }))
      .body as { data: { id: string; strategies: { id: string; category: string }[] }[] };
    expectContract(
      "upstream",
      { path: "/v1/house-view-editions", method: "get", status: 200 },
      list,
    );
    expect(list.data.map((e) => e.id)).toEqual([
      "hv-2026-07",
      "hv-2026-06-22",
      "hv-2026-06",
      "hv-2026-06-16",
      "hv-2026-05",
    ]);
    expect(list.data.flatMap((e) => e.strategies).length).toBe(30);

    const edition = await call({
      method: "GET",
      path: "/house-view-editions/hv-2026-07",
      accessToken,
    });
    expectContract(
      "upstream",
      { path: "/v1/house-view-editions/{editionId}", method: "get", status: 200 },
      edition.body,
    );
    const article = (await call({ method: "GET", path: "/house-view-strategies/s1", accessToken }))
      .body as { editionId: string; relatedProducts: unknown[]; sections: { imageUrl: string }[] };
    expectContract(
      "upstream",
      { path: "/v1/house-view-strategies/{strategyId}", method: "get", status: 200 },
      article,
    );
    expect(article.editionId).toBe("hv-2026-07");
    expect(article.relatedProducts.length).toBeGreaterThan(0);
    expect(article.sections[0]!.imageUrl).toBe("/insights/s1-profitability.svg");

    const analysts = await call({ method: "GET", path: "/analysts", accessToken });
    expectContract("upstream", { path: "/v1/analysts", method: "get", status: 200 }, analysts.body);

    const pdf = await call({
      method: "GET",
      path: "/documents/doc-hv-hv-2026-07/content",
      accessToken,
    });
    expect(pdf.status).toBe(200);
  });

  it("filters by cadence and category, and an unknown article is 404", async () => {
    const { accessToken } = await signIn();
    const weekly = (
      await call({
        method: "GET",
        path: "/house-view-editions",
        accessToken,
        query: { period: "WEEKLY" },
      })
    ).body as { data: { period: string; strategies: { category: string }[] }[] };
    expect(weekly.data.length).toBe(2);
    expect(weekly.data.every((e) => e.period === "WEEKLY")).toBe(true);
    const buy = (
      await call({
        method: "GET",
        path: "/house-view-editions",
        accessToken,
        query: { category: "BUY_LIST" },
      })
    ).body as typeof weekly;
    expect(buy.data.flatMap((e) => e.strategies).every((s) => s.category === "BUY_LIST")).toBe(
      true,
    );
    const missing = await failure({
      method: "GET",
      path: "/house-view-strategies/s99",
      accessToken,
    });
    expect([missing.status, missing.problem.code]).toEqual([404, "CONTENT_NOT_FOUND"]);
  });
});

describe("mock backend — Research and fund insights (Insights)", () => {
  it("lists categories, reports and fund insights in the contract's shape", async () => {
    const { accessToken } = await signIn();
    const categories = (await call({ method: "GET", path: "/research-categories", accessToken }))
      .body as { data: { id: string; name: string }[] };
    expectContract(
      "upstream",
      { path: "/v1/research-categories", method: "get", status: 200 },
      categories,
    );
    expect(categories.data.length).toBe(20);
    expect(categories.data[4]).toEqual({ id: "stock-report", name: "บทวิเคราะห์หุ้นรายตัว" });
    expect(categories.data[0]!.id).toBe("wealth-designs-daily");

    const reports = (await call({ method: "GET", path: "/research-reports", accessToken }))
      .body as {
      data: { id: string; publishedDate: string; symbols: string[]; pdf: { documentId: string } }[];
      page: { nextCursor: string | null };
    };
    expectContract(
      "upstream",
      { path: "/v1/research-reports", method: "get", status: 200 },
      reports,
    );
    expect(reports.data[0]).toMatchObject({
      id: "r24",
      publishedDate: "2026-08-03",
      symbols: ["BDMS"],
      pdf: { documentId: "doc-rr-r24" },
    });
    expect(reports.page.nextCursor).toBeNull();

    const pdf = await call({ method: "GET", path: "/documents/doc-rr-r24/content", accessToken });
    expect(pdf.status).toBe(200);

    const funds = (
      await call({
        method: "GET",
        path: "/fund-insights",
        accessToken,
        query: { limit: "8", offset: "8" },
      })
    ).body as {
      data: { strategyId: string; publishedDate: string; recommendedFunds: { fundId: string }[] }[];
      page: { total: number };
    };
    expectContract("upstream", { path: "/v1/fund-insights", method: "get", status: 200 }, funds);
    expect(funds.data.length).toBe(8);
    expect(funds.page.total).toBe(80);
    expect(funds.data[0]).toMatchObject({ strategyId: "s26", publishedDate: "2026-08-02" });
  });

  it("filters reports, pages them by cursor and rejects bad input", async () => {
    const { accessToken } = await signIn();
    const get = async (query: Record<string, string>) =>
      (await call({ method: "GET", path: "/research-reports", accessToken, query })).body as {
        data: { id: string; categoryId: string; publishedDate: string; symbols: string[] }[];
        page: { nextCursor: string | null };
      };
    expect((await get({ symbol: "BDMS" })).data.every((r) => r.symbols.includes("BDMS"))).toBe(
      true,
    );
    expect((await get({ categoryId: "stock-report" })).data.length).toBeGreaterThan(0);
    expect(
      (await get({ date: "2026-08-03" })).data.every((r) => r.publishedDate === "2026-08-03"),
    ).toBe(true);
    expect((await get({ q: "bdms" })).data.map((r) => r.id)).toContain("r24");

    const first = await get({ limit: "5" });
    expect(first.data.length).toBe(5);
    const second = await get({ limit: "5", cursor: first.page.nextCursor! });
    expect(second.data[0]!.id).not.toBe(first.data[0]!.id);

    for (const query of [{ q: "b" }, { date: "03/08/2569" }]) {
      const error = await failure({ method: "GET", path: "/research-reports", accessToken, query });
      expect([error.status, error.problem.code]).toEqual([400, "VALIDATION_FAILED"]);
    }
    const error = await failure({
      method: "GET",
      path: "/fund-insights",
      accessToken,
      query: { limit: "51" },
    });
    expect(error.status).toBe(400);
  });
});
