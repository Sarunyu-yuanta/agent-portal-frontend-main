/**
 * Mock backend — Product Catalog, mutual funds (docs/api/openapi/upstream/paths/catalog.yaml):
 * `/funds`, `/fund-themes`, `/fund-filter-options`, `/tax-saving-rules`.
 *
 * Built from the catalogue fixture (src/mocks/mutual-funds.json), turned into
 * the contract's shape: NAV and its change as decimal strings, returns as
 * numbers, risk, category and tags as values. The fixture models no
 * category per fund beyond the top-performer list it sits in, and no tax type,
 * dividend policy, investment style or AMC at all; those come from the same
 * stable per-fund helpers the portal's filter uses, so both answer alike.
 *
 * One record per fund. Three funds are written twice in the fixture (a top
 * performer and a theme fund, with different tags or risk); the record is the
 * one the fund's own page uses — the theme's (decision log, product-catalog.md).
 */

import type { Up } from "@/server/contract";
import th from "@/i18n/dictionaries/th";
import { offeredProductId } from "@/features/orders/lib/offered-products";
import {
  FUND_GROUP_CATEGORY,
  FUND_MANAGEMENT_COMPANIES,
  MOBILE_FUND_GROUPS,
  MOCK_LATEST_NAV_DATE,
  MUTUAL_FUND_CATALOG,
  fundHasViewTag,
  getAllMutualFunds,
  getFundCategoryIds,
  getFundDividendPolicy,
  getFundInvestmentPolicy,
  getFundManagementCompanyId,
  getFundTaxSavingType,
  getMutualFund,
  getNavHistory,
  getThemeDescription,
  getThemeHeroTitle,
  navSparkline,
  type MutualFund,
} from "@/features/catalog/mutual-fund/lib/mutual-fund-data";
import { monthNames } from "@/i18n/format";
import { requireAccessToken } from "./auth";
import { fundDocuments } from "./document-refs";
import { cursorPage, ok, problem, type MockContext, type MockRoutes } from "./router";

type Fund = Up<"FundSummary">;
type FundCategory = Up<"FundCategory">;
type FundTheme = Up<"FundTheme">;
type FundDetail = Up<"FundDetail">;
type Money = Up<"FundDetail">["trading"]["minInitialPurchase"];

// ── Fixture → contract ──────────────────────────────────────────────────────

/** The fund's category: the tab its first top-performer list falls under; a theme-only fund is `OTHERS`. */
function category(fundId: string): FundCategory {
  const fine = getFundCategoryIds(fundId)[0];
  const group = MOBILE_FUND_GROUPS.find((g) => g.categoryIds?.some((c) => c === fine));
  if (!group || group.id === "all") return "OTHERS";
  return FUND_GROUP_CATEGORY[group.id];
}

/** "+0.0548" · "0.0000" · "+0.71%" → the number, sign kept. */
const num = (text: string) => Number(text.replace(/[+%]/g, ""));

const decimal = (value: number, places: number) => value.toFixed(places);

/** The period tabs a card's figures are sent for. */
const CARD_PERIODS = ["1W", "1M", "3M", "6M", "YTD", "1Y"] as const;

function fundSummary(f: MutualFund): Fund {
  const nav = num(f.price);
  const change = num(f.changeAbs);
  const previous = nav - change;
  const amcId = getFundManagementCompanyId(f.id);
  const amc = FUND_MANAGEMENT_COMPANIES.find((c) => c.id === amcId)!;
  const tags: Fund["tags"] = [];
  if (f.isPick) tags.push("PICK");
  if (fundHasViewTag(f)) tags.push("VIEW");
  // The portal's "Highlight" is the house pick; the fixture sets nothing else.
  if (f.isPick) tags.push("HIGHLIGHT");
  return {
    fundId: f.id,
    productId: offeredProductId("mutual-fund", f.symbol),
    symbol: f.symbol,
    name: f.name,
    riskLevel: (f.risk >= 9 ? "8+" : String(f.risk)) as Fund["riskLevel"],
    nav: decimal(nav, 4),
    currency: f.currency,
    navDate: MOCK_LATEST_NAV_DATE,
    navChange: decimal(change, 4),
    navChangePct: previous > 0 ? Number(((change / previous) * 100).toFixed(2)) : 0,
    // The card's figure (Q-PC-10).
    return1yPct: num(f.changePct),
    // The period tabs: the fund's detail page returns (the 1D tab is `navChangePct`).
    periodReturns: CARD_PERIODS.map((period) => {
      const value = getMutualFund(f.id)?.historicalReturns.find((r) => r.period === period)?.value;
      return { period, returnPct: value === undefined ? null : num(value) };
    }),
    sparkline: navSparkline(getNavHistory(f.id)) ?? [],
    tags,
    category: category(f.id),
    taxSavingType: getFundTaxSavingType(f.id),
    dividendPolicy: getFundDividendPolicy(f.id) === "pay" ? "PAY" : "NO_PAY",
    investmentStyle: getFundInvestmentPolicy(f.id) === "active" ? "ACTIVE" : "PASSIVE",
    amc: { amcId, name: amc.label },
  };
}

let funds: Fund[] | undefined;
/** Every fund, in the catalogue's order. */
export function allFunds(): Fund[] {
  funds ??= getAllMutualFunds().map(fundSummary);
  return funds;
}

function themes(): FundTheme[] {
  return MUTUAL_FUND_CATALOG.themes.map((t) => ({
    themeId: t.id,
    title: t.title,
    description: getThemeDescription(t.id),
    // The portal draws each theme's icon itself (decision log).
    iconUrl: null,
    fundIds: t.funds.map((f) => f.id),
    heroTitle: getThemeHeroTitle(t.id),
  }));
}

/** The labels the portal's own Thai filter shows. */
const CATEGORY_LABELS: Record<FundCategory, string> = Object.fromEntries(
  Object.entries(FUND_GROUP_CATEGORY).map(([group, code]) => [
    code,
    th.fund.groups[group as keyof typeof FUND_GROUP_CATEGORY],
  ]),
) as Record<FundCategory, string>;

/** Deduction caps per type, as the Revenue Department sets them — fictional figures for the mock. */
const TAX_SAVING_CAPS: Record<Up<"TaxSavingType">, number> = {
  RMF: 500_000,
  TESG: 300_000,
  TESGX: 300_000,
};

// ── One fund's record ───────────────────────────────────────────────────────
//
// The fixture writes a fund's detail as screen text ("+2.82%", "0.01 บาท",
// "ก่อน 15.30", "11 ก.ค 67", "31 Mar 2026"); this reads it back into values.

const EN_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const TH_MONTHS = monthNames("th", "short").map((m) => m.replace(/\./g, ""));
const pad = (n: number) => String(n).padStart(2, "0");

/** "31 Mar 2026" · "11 ก.ค 67" (Buddhist, two digits) → ISO, or null (the fixture has a "16 Apl"). */
function fixtureDate(text: string): string | null {
  const m = /^(\d{1,2})\s+(\S+)\s+(\d{2,4})$/.exec(text.trim());
  if (!m) return null;
  const en = EN_MONTHS.indexOf(m[2]!);
  const th = TH_MONTHS.indexOf(m[2]!.replace(/\./g, ""));
  const month = en >= 0 ? en : th;
  if (month < 0) return null;
  let year = Number(m[3]);
  if (year < 100) year += 2500;
  if (year > 2400) year -= 543;
  return `${year}-${pad(month + 1)}-${pad(Number(m[1]))}`;
}

/** "+2.82%" · "1%" · "-" → the number, or null. */
function pct(text: string | undefined): number | null {
  const v = (text ?? "").trim();
  if (!v || v === "-") return null;
  const n = Number(v.replace(/[+%,\s]/g, ""));
  return Number.isFinite(n) ? n : null;
}

/** "0.01 บาท" · "2,932,246,830.39 บาท" → Money (THB), or null for "-". */
function money(text: string): Money | null {
  const n = Number(text.replace(/[^\d.]/g, ""));
  if (!/\d/.test(text) || !Number.isFinite(n)) return null;
  return { amount: n.toFixed(4), currency: "THB" };
}

/** "ก่อน 15.30" → "15:30" */
function cutoff(text: string): string {
  const m = /(\d{1,2})[:.](\d{2})/.exec(text);
  return m ? `${pad(Number(m[1]))}:${m[2]}` : "15:30";
}

const PERIODS = ["1W", "1M", "3M", "6M", "YTD", "1Y", "3Y", "5Y", "SI"] as const;

/** A domestic fund carries no currency risk; the fixture hedges foreign ones in part. */
const isForeign = (category: FundCategory) =>
  category !== "THAI_EQUITY" && category !== "FIXED_INCOME";

function fundDetail(summary: Fund): FundDetail | null {
  const d = getMutualFund(summary.fundId);
  if (!d) return null;
  const foreign = isForeign(summary.category);
  // The overview tiles (1W–1Y) are what the NAV history is built to agree
  // with; the performance table adds 3Y, 5Y, since inception and the risk figures.
  const returns = PERIODS.flatMap((period) => {
    const tile = d.historicalReturns.find((r) => r.period === period);
    const row = d.performanceReturns.find((r) => r.period === period);
    if (!tile && !row) return [];
    return [
      {
        period,
        returnPct: pct(tile?.value ?? row?.return),
        volatilityPct: pct(row?.volatility),
        maxDrawdownPct: pct(row?.maxDrawdown),
      },
    ];
  });
  const minInitial = money(d.tradingInfo.minInitialPurchase)!;
  return {
    ...summary,
    fxRiskPolicy: foreign ? "PARTIAL" : "NOT_APPLICABLE",
    acceptsCreditCard: d.acceptsCreditCard,
    investmentPolicy: d.investmentPolicy,
    fees: {
      frontEndPct: pct(d.fees.frontEnd) ?? 0,
      backEndPct: pct(d.fees.backEnd) ?? 0,
      managementPct: pct(d.fees.management) ?? 0,
    },
    feeTable: d.feeDetails.map((f) => ({
      label: f.label,
      actualPct: pct(f.actual),
      maxPct: pct(f.maximum),
    })),
    returns,
    dividends: d.dividendHistory.flatMap((v) => {
      const bookCloseDate = fixtureDate(v.bookCloseDate);
      const paymentDate = fixtureDate(v.paymentDate);
      return bookCloseDate && paymentDate
        ? [{ bookCloseDate, paymentDate, amountPerUnit: Number(v.amountPerUnit).toFixed(4) }]
        : [];
    }),
    topHoldings: d.topHoldings.map((h) => ({ label: h.label, pct: h.percent })),
    assetAllocation: d.assetAllocation.map((h) => ({ label: h.label, pct: h.percent })),
    facts: {
      fundType: d.fundInfo.fundType,
      foreignInvestment: foreign,
      registrationDate: fixtureDate(d.fundInfo.registrationDate) ?? MOCK_LATEST_NAV_DATE,
      netAssetValue: money(d.fundInfo.netAssetValue) ?? { amount: "0.0000", currency: "THB" },
      // The fixture's hand-written fund writes "-": its first purchase stands in.
      minimumInvestment: money(d.fundInfo.minimumInvestment) ?? minInitial,
    },
    trading: {
      minInitialPurchase: minInitial,
      minSubsequentPurchase: money(d.tradingInfo.minSubsequentPurchase) ?? minInitial,
      minRedemption: money(d.tradingInfo.minRedemption) ?? { amount: "0.0000", currency: "THB" },
      purchaseCutoff: cutoff(d.tradingInfo.purchaseCutoff),
      redemptionCutoff: cutoff(d.tradingInfo.redemptionCutoff),
      settlementDays: Number(/T\+(\d+)/.exec(d.tradingInfo.settlementDays)?.[1] ?? 3),
    },
    documents: fundDocuments(summary.fundId, summary.symbol),
  };
}

/** Every fund's files — what `documents.ts` serves. */
export function fundFileRefs(): Up<"DocumentRef">[] {
  return allFunds().flatMap((f) => fundDocuments(f.fundId, f.symbol));
}

// ── Query helpers ────────────────────────────────────────────────────────────

function invalidQuery(ctx: MockContext, field: string, message: string) {
  return problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
    errors: [{ field, code: "INVALID", message }],
  });
}

function listParam(ctx: MockContext, name: string): string[] | undefined {
  const raw = ctx.query?.[name];
  if (raw === undefined || raw === null || raw === "") return undefined;
  return String(raw)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function oneOf<T extends string>(ctx: MockContext, name: string, values: readonly T[]) {
  const raw = ctx.query?.[name];
  if (raw === undefined || raw === null || raw === "") return undefined;
  if (!values.includes(String(raw) as T)) {
    throw invalidQuery(ctx, name, `${name} must be one of ${values.join(", ")}`);
  }
  return String(raw) as T;
}

// ── Routes ───────────────────────────────────────────────────────────────────

export const catalogFundRoutes: MockRoutes = {
  "GET /funds": (ctx) => {
    requireAccessToken(ctx);
    const q = String(ctx.query?.q ?? "")
      .trim()
      .toLowerCase();
    const ids = listParam(ctx, "ids");
    const categories = listParam(ctx, "category");
    const taxTypes = listParam(ctx, "taxSavingType");
    const dividendPolicy = oneOf(ctx, "dividendPolicy", ["PAY", "NO_PAY"] as const);
    const investmentStyle = oneOf(ctx, "investmentStyle", ["ACTIVE", "PASSIVE"] as const);
    const amcIds = listParam(ctx, "amcId");
    const risks = listParam(ctx, "riskLevel");
    const tags = listParam(ctx, "tag");
    const sort = oneOf(ctx, "sort", ["symbol", "-return1y"] as const) ?? "symbol";

    let rows = allFunds().filter(
      (f) =>
        (!q || f.symbol.toLowerCase().includes(q) || f.name.toLowerCase().includes(q)) &&
        (!categories ||
          categories.some((c) =>
            c === "TAX_SAVING" ? f.taxSavingType !== null : f.category === c,
          )) &&
        (!taxTypes || (f.taxSavingType != null && taxTypes.includes(f.taxSavingType))) &&
        (!dividendPolicy || f.dividendPolicy === dividendPolicy) &&
        (!investmentStyle || f.investmentStyle === investmentStyle) &&
        (!amcIds || amcIds.includes(f.amc.amcId)) &&
        (!risks || risks.includes(f.riskLevel)) &&
        (!tags || tags.some((t) => (f.tags as string[]).includes(t))),
    );
    if (ids) {
      // In the order asked for.
      const byId = new Map(rows.map((f) => [f.fundId, f]));
      rows = ids.flatMap((id) => byId.get(id) ?? []);
    } else if (sort === "-return1y") {
      rows = [...rows].sort((a, b) => (b.return1yPct ?? -Infinity) - (a.return1yPct ?? -Infinity));
    } else {
      rows = [...rows].sort((a, b) => a.symbol.localeCompare(b.symbol));
    }
    return ok(cursorPage(rows, ctx.query, ctx.requestId));
  },

  "GET /funds/{fundId}": (ctx) => {
    requireAccessToken(ctx);
    const summary = allFunds().find((f) => f.fundId === ctx.params.fundId);
    const fund = summary ? fundDetail(summary) : null;
    if (!fund) throw problem(404, "PRODUCT_NOT_FOUND", "Fund not found", ctx.requestId);
    return ok(fund);
  },

  "GET /funds/{fundId}/nav-history": (ctx) => {
    requireAccessToken(ctx);
    const fund = allFunds().find((f) => f.fundId === ctx.params.fundId);
    const history = fund ? getNavHistory(fund.fundId) : undefined;
    if (!fund || !history) {
      throw problem(404, "PRODUCT_NOT_FOUND", "Fund not found", ctx.requestId);
    }
    const from = ctx.query?.from;
    if (from !== undefined && from !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(String(from))) {
      throw invalidQuery(ctx, "from", "from must be a date (YYYY-MM-DD)");
    }
    return ok({
      fundId: fund.fundId,
      currency: history.currency,
      points: history.points
        .filter((p) => !from || p.date >= String(from))
        .map((p) => [p.date, p.nav]),
    });
  },

  "GET /fund-themes": (ctx) => {
    requireAccessToken(ctx);
    return ok({ data: themes() });
  },

  "GET /fund-themes/{themeId}": (ctx) => {
    requireAccessToken(ctx);
    const theme = themes().find((t) => t.themeId === ctx.params.themeId);
    if (!theme) throw problem(404, "NOT_FOUND", "Fund theme not found", ctx.requestId);
    return ok(theme);
  },

  "GET /fund-filter-options": (ctx) => {
    requireAccessToken(ctx);
    return ok({
      categories: Object.values(FUND_GROUP_CATEGORY).map((code) => ({
        category: code,
        label: CATEGORY_LABELS[code],
      })),
      amcs: FUND_MANAGEMENT_COMPANIES.map((c) => ({ amcId: c.id, name: c.label })),
    });
  },

  "GET /tax-saving-rules": (ctx) => {
    requireAccessToken(ctx);
    const raw = ctx.query?.taxYear;
    const taxYear = raw === undefined || raw === "" ? new Date().getFullYear() : Number(raw);
    if (!Number.isInteger(taxYear)) throw invalidQuery(ctx, "taxYear", "taxYear must be a year");
    return ok({
      data: (Object.keys(TAX_SAVING_CAPS) as Up<"TaxSavingType">[]).map((type) => ({
        type,
        capPctOfIncome: 30,
        capAmount: { amount: decimal(TAX_SAVING_CAPS[type], 4), currency: "THB" },
        taxYear,
      })),
    });
  },
};
