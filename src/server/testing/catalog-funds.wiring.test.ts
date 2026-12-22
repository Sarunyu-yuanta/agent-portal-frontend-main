// @vitest-environment node
/**
 * Mutual funds, http mode against mock mode: through the BFF routes and the
 * mock backend, the fund cards, themes, screener and tax planner have to come
 * out the way the catalogue fixture reads them.
 *
 * The exceptions are the ones agreed for http mode (contracts/product-catalog.md,
 * decision log): the backend lists each fund once (the fixture repeats funds
 * to fill a grid of 16) and in its own order (best 1-year return first on the
 * performers page, A–Z in the screener); the "ทั้งหมด", "ลดหย่อนภาษี" and
 * "อื่นๆ" tabs list every fund, every tax-saving fund and every fund outside
 * the other categories (the fixture lists only top performers, and nothing
 * under the last two); a category with no list in the fixture (Thai and
 * foreign fixed income, commodities) is empty — the fixture shows global
 * equity's list under it; a list is "as of" its latest NAV date.
 *
 * On a fund's page: the header is the fund's own NAV and 1-year return, and
 * its date is written by the portal; dates are written in the page's language
 * (the fixture writes "31 Mar 2026" and "1 ก.ค 63"); a foreign fund's currency
 * policy follows its `PARTIAL` hedge; the one hand-written fund (UGISFX-N)
 * takes its tags, policy rows, AMC and returns from its record, where the
 * fixture contradicts itself; the fee table drops ".00" on every row; the
 * prospectus row opens the fund's own `PROSPECTUS` document (the fixture opens
 * one sample file).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import { expectContract } from "@/server/testing/contract";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as fundsRoute from "@/app/api/v1/catalog/funds/route";
import * as fundRoute from "@/app/api/v1/catalog/funds/[fundId]/route";
import * as navRoute from "@/app/api/v1/catalog/funds/[fundId]/nav-history/route";
import * as themesRoute from "@/app/api/v1/catalog/fund-themes/route";
import * as themeRoute from "@/app/api/v1/catalog/fund-themes/[themeId]/route";
import * as optionsRoute from "@/app/api/v1/catalog/fund-filter-options/route";
import * as rulesRoute from "@/app/api/v1/catalog/tax-saving-rules/route";
import {
  MOBILE_FUND_GROUPS,
  MUTUAL_FUND_CATALOG,
  fundHasViewTag,
  getAllMutualFunds,
  getFundCategoryIds,
  getFundTaxSavingType,
  getMobileGroupFunds,
  getMutualFund,
  getNavHistory,
  getThemeDescription,
  getThemeHeroTitle,
  navSparkline,
  type MobileFundGroupId,
  type MutualFund,
  type MutualFundDetail,
  fundPeriodReturn,
  MOBILE_PERFORMANCE_PERIODS,
  TAX_SAVING_RULES,
} from "@/features/catalog/mutual-fund/lib/mutual-fund-data";
import {
  EMPTY_FILTER_STATE,
  applyMutualFundFilter,
  type MutualFundFilterState,
} from "@/features/catalog/mutual-fund/lib/mutual-fund-filter";

let cookie = "";
const none = { params: Promise.resolve({}) };
let bodies: { path: string; body: unknown }[] = [];

type Route = {
  GET: (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
};
const ROUTES: [RegExp, Route, string?][] = [
  [/^\/api\/v1\/catalog\/funds$/, fundsRoute as Route],
  [/^\/api\/v1\/catalog\/funds\/([^/]+)$/, fundRoute as Route, "fundId"],
  [/^\/api\/v1\/catalog\/funds\/([^/]+)\/nav-history$/, navRoute as Route, "fundId"],
  [/^\/api\/v1\/catalog\/fund-themes$/, themesRoute as Route],
  [/^\/api\/v1\/catalog\/fund-themes\/([^/]+)$/, themeRoute as Route, "themeId"],
  [/^\/api\/v1\/catalog\/fund-filter-options$/, optionsRoute as Route],
  [/^\/api\/v1\/catalog\/tax-saving-rules$/, rulesRoute as Route],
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
  const api = await import("@/features/catalog/api/funds.api");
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

/** A fixture fund as http mode writes it: tags spelled out, the sparkline carried. */
function expected(f: MutualFund): MutualFund {
  return {
    ...f,
    isView: fundHasViewTag(f),
    isHighlight: f.isPick,
    sparkline: navSparkline(getNavHistory(f.id)) ?? [],
    // Every period tab's figure, as mock mode works it out (`fundPeriodReturn`).
    periodReturns: Object.fromEntries(
      MOBILE_PERFORMANCE_PERIODS.map((period) => [period, fundPeriodReturn(f, period)]),
    ),
  };
}

const byId = (a: MutualFund, b: MutualFund) => a.id.localeCompare(b.id);
const ids = (funds: MutualFund[]) => funds.map((f) => f.id).sort();
const unique = (funds: MutualFund[]) => [...new Map(funds.map((f) => [f.id, f])).values()];

/** Each fund's record: the catalogue's own (the theme's, for a fund written twice). */
const RECORD = new Map(getAllMutualFunds().map((f) => [f.id, f]));

describe("Mutual funds: BFF ↔ catalogue fixture", () => {
  it("answers in the BFF contract's shape", async () => {
    const fe = await loadFe();
    await fe.fundScreenerEndpoint.fetch(["all", JSON.stringify(EMPTY_FILTER_STATE)]);
    await fe.fundThemeEndpoint.fetch(["ai", "th"]);
    await fe.fundFilterOptionsEndpoint.fetch([]);
    await fe.taxSavingRulesEndpoint.fetch([]);
    const paths = [
      "/catalog/funds",
      "/catalog/fund-themes/{themeId}",
      "/catalog/fund-filter-options",
      "/catalog/tax-saving-rules",
    ];
    expect(bodies.length).toBe(paths.length);
    paths.forEach((path, i) =>
      expectContract("bff", { path, method: "get", status: 200 }, bodies[i]!.body),
    );
    bodies = [];
    await fe.fundThemesEndpoint.fetch([]);
    expectContract(
      "bff",
      { path: "/catalog/fund-themes", method: "get", status: 200 },
      bodies[0]!.body,
    );
    expect((bodies[0]!.body as { data: unknown[] }).data.length).toBe(5);
  });

  it("writes every fund card the way the fixture does", async () => {
    const fe = await loadFe();
    const funds = await fe.fundScreenerEndpoint.fetch(["all", JSON.stringify(EMPTY_FILTER_STATE)]);
    expect([...funds].sort(byId)).toEqual(getAllMutualFunds().map(expected).sort(byId));
    // A–Z by symbol, the backend's default order.
    const symbols = funds.map((f) => f.symbol);
    expect(symbols).toEqual([...symbols].sort((a, b) => a.localeCompare(b)));
  });

  it("lists each performers tab's funds once, best 1-year return first", async () => {
    const fe = await loadFe();
    const groups = MOBILE_FUND_GROUPS.map((g) => g.id).filter(
      (id): id is MobileFundGroupId => !["all", "tax-saving", "others"].includes(id),
    );
    for (const group of groups) {
      const { funds, asOf } = await fe.fundGroupGridEndpoint.fetch([group, "th"]);
      // A category with no list of its own: the fixture stands global equity
      // in for it; the backend has no fund in it.
      const listed = MOBILE_FUND_GROUPS.find((g) => g.id === group)!.categoryIds!.some(
        (c) => c in MUTUAL_FUND_CATALOG.topPerformers,
      );
      expect(ids(funds)).toEqual(listed ? ids(unique(getMobileGroupFunds(group))) : []);
      expect(funds).toEqual(funds.map((f) => expected(RECORD.get(f.id)!)));
      const returns = funds.map((f) => parseFloat(f.changePct));
      expect(returns).toEqual([...returns].sort((a, b) => b - a));
      if (funds.length > 0) expect(asOf).toBe("8 ก.ค. 2569");
    }
    // The catalog tab's box: that tab's top three.
    const box = await fe.fundGroupEndpoint.fetch(["foreign-equity"]);
    const grid = await fe.fundGroupGridEndpoint.fetch(["foreign-equity", "th"]);
    expect(box).toEqual(grid.funds.slice(0, 3));
  });

  it("fills the tabs the fixture leaves short: all, tax-saving, others", async () => {
    const fe = await loadFe();
    const all = await fe.fundGroupGridEndpoint.fetch(["all", "th"]);
    expect(ids(all.funds)).toEqual(ids(getAllMutualFunds()));
    const tax = await fe.fundGroupGridEndpoint.fetch(["tax-saving", "th"]);
    expect(ids(tax.funds)).toEqual(
      ids(getAllMutualFunds().filter((f) => getFundTaxSavingType(f.id) !== null)),
    );
    const others = await fe.fundGroupGridEndpoint.fetch(["others", "th"]);
    expect(ids(others.funds)).toEqual(
      ids(getAllMutualFunds().filter((f) => getFundCategoryIds(f.id)[0] === "others")),
    );
  });

  it("writes every theme and theme page the way the fixture does", async () => {
    const fe = await loadFe();
    const themes = await fe.fundThemesEndpoint.fetch([]);
    expect(themes).toEqual(
      MUTUAL_FUND_CATALOG.themes.map((t) => ({
        ...t,
        heroTitle: getThemeHeroTitle(t.id),
        description: getThemeDescription(t.id),
        funds: t.funds.map(expected),
      })),
    );
    for (const theme of themes) {
      const page = await fe.fundThemeEndpoint.fetch([theme.id, "th"]);
      expect(page!.theme).toEqual(theme);
      // Each fund once — the fixture repeats a theme's three to fill 16.
      expect(page!.funds).toEqual(theme.funds);
      expect(page!.asOf).toBe("8 ก.ค. 2569");
    }
    expect(await fe.fundThemeEndpoint.fetch(["nope", "th"])).toBeNull();
  });

  it("screens the funds the way the portal's filter does", async () => {
    const fe = await loadFe();
    const filters: Partial<MutualFundFilterState>[] = [
      { categories: ["foreign-equity"] },
      { categories: ["tax-saving", "thai-equity"] },
      { categories: ["others"] },
      { taxTypes: ["RMF", "TESG"] },
      { dividendPolicies: ["pay"] },
      { dividendPolicies: ["pay", "no-pay"], investmentPolicies: ["passive"] },
      { managementCompanies: ["kasset", "uobam", "scbam"] },
      { riskLevels: [4, 6] },
      { categories: ["foreign-equity"], riskLevels: [8, 9] },
    ];
    for (const partial of filters) {
      const filter = { ...EMPTY_FILTER_STATE, ...partial };
      const http = await fe.fundScreenerEndpoint.fetch(["all", JSON.stringify(filter)]);
      expect(ids(http)).toEqual(ids(applyMutualFundFilter(getAllMutualFunds(), filter)));
    }
    // A tax type's results: only that type, whatever the filter asks.
    const rmf = await fe.fundScreenerEndpoint.fetch(["RMF", JSON.stringify(EMPTY_FILTER_STATE)]);
    expect(rmf.every((f) => getFundTaxSavingType(f.id) === "RMF")).toBe(true);
    const none = { ...EMPTY_FILTER_STATE, taxTypes: ["TESG"] };
    expect(await fe.fundScreenerEndpoint.fetch(["RMF", JSON.stringify(none)])).toEqual([]);
  });

  it("offers the fixture's filter chips and caps the tax planner at the type's ceiling", async () => {
    const fe = await loadFe();
    const mockOptions = fe.fundFilterOptionsEndpoint;
    expect(await mockOptions.fetch([])).toEqual({
      categories: MOBILE_FUND_GROUPS.map((g) => g.id).filter((id) => id !== "all"),
      amcs: expect.any(Array),
    });
    const rules = await fe.taxSavingRulesEndpoint.fetch([]);
    // Both modes plan from the same table of caps (Q-PC-12).
    expect(rules).toEqual(
      Object.fromEntries(
        Object.entries(TAX_SAVING_RULES).map(([type, r]) => [
          type,
          { capPctOfIncome: r.capPctOfIncome, capAmount: r.capAmountThb },
        ]),
      ),
    );
    expect(rules.RMF).toEqual({ capPctOfIncome: 30, capAmount: 500_000 });
    // 30% of income until the ceiling.
    expect(fe.taxSavingMaxInvestment(1_000_000, rules.RMF)).toBe(300_000);
    expect(fe.taxSavingMaxInvestment(2_000_000, rules.RMF)).toBe(500_000);
    expect(fe.taxSavingMaxInvestment(2_000_000, rules.TESG)).toBe(300_000);
    const rmf = await fe.taxSavingFundsEndpoint.fetch(["RMF"]);
    expect(rmf.length).toBeGreaterThan(0);
    expect(rmf.every((f) => getFundTaxSavingType(f.id) === "RMF")).toBe(true);
  });

  it("answers a fund's page and NAV history in the BFF contract's shape", async () => {
    const fe = await loadFe();
    await fe.mutualFundEndpoint.fetch(["mf-ugisfx-n", "th"]);
    await fe.fundNavHistoryEndpoint.fetch(["mf-ugisfx-n"]);
    expectContract(
      "bff",
      { path: "/catalog/funds/{fundId}", method: "get", status: 200 },
      bodies[0]!.body,
    );
    expectContract(
      "bff",
      { path: "/catalog/funds/{fundId}/nav-history", method: "get", status: 200 },
      bodies[1]!.body,
    );
    expect(await fe.mutualFundEndpoint.fetch(["nope", "th"])).toBeUndefined();
    expect(await fe.fundNavHistoryEndpoint.fetch(["nope"])).toBeUndefined();
  });

  it("draws every fund's NAV history as the fixture does", async () => {
    const fe = await loadFe();
    for (const f of getAllMutualFunds()) {
      expect(await fe.fundNavHistoryEndpoint.fetch([f.id])).toEqual(getNavHistory(f.id));
    }
  });

  it("writes every generated fund's page the way the fixture does", async () => {
    const fe = await loadFe();
    /** What the portal writes itself, or the fixture writes in one language only — see the header. */
    const comparable = (d: MutualFundDetail) => {
      const {
        nav: _n,
        navDate: _d,
        changePct: _c,
        dividend: _v,
        dividendHistory,
        topHoldings,
        assetAllocation,
        fundInfo: { registrationDate: _r, currencyPolicy: _p, prospectusUrl: _u, ...info },
        isView: _iv,
        isHighlight: _ih,
        sparkline: _s,
        periodReturns: _pr,
        ...rest
      } = d;
      const plain = ({ label, percent }: { label: string; percent: number }) => ({
        label,
        percent,
      });
      return {
        ...rest,
        // The fixture drops ".00" on every fee row but the total; the portal on all.
        feeDetails: rest.feeDetails.map((r) => ({ ...r, actual: r.actual.replace(".00%", "%") })),
        dividendAmounts: dividendHistory.map((r) => r.amountPerUnit),
        topHoldings: topHoldings.map(plain),
        assetAllocation: assetAllocation.map(plain),
        fundInfo: info,
      };
    };
    for (const f of getAllMutualFunds().filter((f) => f.id !== "mf-ugisfx-n")) {
      const http = (await fe.mutualFundEndpoint.fetch([f.id, "th"]))!;
      const fixture = getMutualFund(f.id)!;
      expect(comparable(http)).toEqual(
        comparable({ ...RECORD.get(f.id)!, ...fixture } as MutualFundDetail),
      );
      expect(http.nav).toBe(fixture.nav);
      expect(http.fundInfo.prospectusUrl).toBe(
        `/api/v1/documents/doc-mf-${f.id}-prospectus?disposition=inline`,
      );
      expect(http.navDate).toBe("ราคาหน่วยลงทุน (NAV) ณ 8 ก.ค. 2569");
      expect(http.dividend).toEqual(http.dividendHistory[0]);
      if (fixture.fundInfo.foreignInvestment === "ไม่มี") {
        expect(http.fundInfo.currencyPolicy).toBe(fixture.fundInfo.currencyPolicy);
      }
    }
  });

  it("writes UGISFX-N from its record, in either language", async () => {
    const fe = await loadFe();
    const th = (await fe.mutualFundEndpoint.fetch(["mf-ugisfx-n", "th"]))!;
    expect(th).toMatchObject({
      nav: "10.3316",
      changePct: "+6.47%",
      fxRisk: "ความเสี่ยง FX: ป้องกันบางส่วน",
      acceptsCreditCard: true,
      fees: { frontEnd: "0.00%", backEnd: "1.00%", management: "0.75%" },
      tradingInfo: { purchaseCutoff: "ก่อน 15:30", redemptionCutoff: "ก่อน 15:30" },
      fundInfo: {
        // One AMC per fund — the one the screener files it under (the fixture's text says UOBAM).
        managementCompany: "KTAM",
        fundType: "ตลาดเงินทั่วไป",
        riskScore: 4,
        registrationDate: "11 ก.ค. 2567",
        netAssetValue: "2,932,246,830.39 บาท",
        minimumInvestment: "0.01 บาท",
      },
    });
    expect(th.dividendHistory[0]).toEqual({
      bookCloseDate: "31 มี.ค. 2569",
      paymentDate: "16 เม.ย. 2569",
      amountPerUnit: "0.2500",
    });
    expect(th.historicalReturns).toEqual(getMutualFund("mf-ugisfx-n")!.historicalReturns);
    const en = (await fe.mutualFundEndpoint.fetch(["mf-ugisfx-n", "en"]))!;
    expect(en).toMatchObject({
      navDate: "NAV as of 8 Jul 2026",
      fxRisk: "FX risk: partly hedged",
      tradingInfo: {
        minInitialPurchase: "0.01 THB",
        settlementDays: "T+3 (3 business days after redemption)",
      },
      fundInfo: { foreignInvestment: "Yes", managementFee: "0.75% per year" },
    });
  });
});
