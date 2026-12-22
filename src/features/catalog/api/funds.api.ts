/**
 * Mutual funds — lists, themes, the screener and the tax planner
 * (`/catalog/funds`, `/catalog/fund-themes`, `/catalog/fund-filter-options`,
 * `/catalog/tax-saving-rules`) in http mode, the catalogue fixture in mock mode.
 *
 * The BFF passes the backend's shape through (contracts/product-catalog.md);
 * this module writes it the way the cards print the fixture ("10.3316",
 * "+0.0548", "+0.71%"). The fixture pads lists by repeating funds to fill a
 * grid; the backend lists each fund once — the decision log lists that and the
 * other differences.
 */

import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { ApiError } from "@/lib/api/errors";
import { apiFetch } from "@/lib/api/http";
import { documentHref } from "@/lib/api/documents";
import { formatDate } from "@/i18n/format";
import th from "@/i18n/dictionaries/th";
import en from "@/i18n/dictionaries/en";
import type { Locale } from "@/i18n/config";
import {
  FILTER_CATEGORY_OPTIONS,
  FUND_GROUP_CATEGORY,
  FUND_MANAGEMENT_COMPANIES,
  MUTUAL_FUND_CATALOG,
  TAX_SAVING_FUND_TYPES,
  TAX_SAVING_RULES,
  TOP_PERFORMERS_LIST_UPDATED_AT,
  findMutualFundThemeId,
  fundGroupOfCategory,
  getAllMutualFunds,
  getMobileGroupFunds,
  getMobileGroupGridFunds,
  getMutualFund,
  getMutualFundTheme,
  getNavHistory,
  getTaxSavingFunds,
  getThemeDescription,
  getThemeGridFunds,
  getThemeHeroTitle,
  type MobileFundGroupId,
  type MutualFund,
  type MutualFundDetail,
  type NavHistory,
  type MutualFundTheme,
  type MutualFundThemeIcon,
  type TaxSavingFundType,
} from "@/features/catalog/mutual-fund/lib/mutual-fund-data";
import {
  applyMutualFundFilter,
  type MutualFundFilterState,
} from "@/features/catalog/mutual-fund/lib/mutual-fund-filter";

// ── Schema (Upstream fund records, passed through by the BFF) ────────────────

export const fundSchema = z.object({
  fundId: z.string(),
  symbol: z.string(),
  name: z.string(),
  riskLevel: z.string(),
  nav: z.string(),
  currency: z.string(),
  navDate: z.string(),
  navChange: z.string(),
  navChangePct: z.number(),
  return1yPct: z.number().nullable(),
  periodReturns: z.array(z.object({ period: z.string(), returnPct: z.number().nullable() })),
  sparkline: z.array(z.number()),
  tags: z.array(z.string()),
  category: z.string(),
});
type ApiFund = z.infer<typeof fundSchema>;

const fundPageSchema = z.object({
  data: z.array(fundSchema),
  page: z.object({ nextCursor: z.string().nullable(), total: z.number() }),
});

const moneySchema = z.object({ amount: z.string(), currency: z.string() });
const pctOrNull = z.number().nullable();

const fundDetailSchema = fundSchema.extend({
  taxSavingType: z.string().nullable().optional(),
  dividendPolicy: z.enum(["PAY", "NO_PAY"]),
  amc: z.object({ amcId: z.string(), name: z.string() }),
  fxRiskPolicy: z.enum(["NONE", "FULL", "PARTIAL", "DISCRETIONARY", "NOT_APPLICABLE"]),
  acceptsCreditCard: z.boolean(),
  investmentPolicy: z.string(),
  fees: z.object({ frontEndPct: z.number(), backEndPct: z.number(), managementPct: z.number() }),
  feeTable: z.array(z.object({ label: z.string(), actualPct: pctOrNull, maxPct: pctOrNull })),
  returns: z.array(
    z.object({
      period: z.string(),
      returnPct: pctOrNull,
      volatilityPct: pctOrNull,
      maxDrawdownPct: pctOrNull,
    }),
  ),
  dividends: z.array(
    z.object({ bookCloseDate: z.string(), paymentDate: z.string(), amountPerUnit: z.string() }),
  ),
  topHoldings: z.array(z.object({ label: z.string(), pct: z.number() })),
  assetAllocation: z.array(z.object({ label: z.string(), pct: z.number() })),
  facts: z.object({
    fundType: z.string(),
    foreignInvestment: z.boolean(),
    registrationDate: z.string(),
    netAssetValue: moneySchema,
    minimumInvestment: moneySchema,
  }),
  trading: z.object({
    minInitialPurchase: moneySchema,
    minSubsequentPurchase: moneySchema,
    minRedemption: moneySchema,
    purchaseCutoff: z.string(),
    redemptionCutoff: z.string(),
    settlementDays: z.number(),
  }),
  documents: z.array(z.object({ documentId: z.string(), kind: z.string() })),
});
type ApiFundDetail = z.infer<typeof fundDetailSchema>;

function prospectusHref(documents: ApiFundDetail["documents"]): string | undefined {
  const doc = documents.find((d) => d.kind === "PROSPECTUS");
  return doc && documentHref(doc.documentId, "inline");
}

const navHistorySchema = z.object({
  fundId: z.string(),
  currency: z.string(),
  points: z.array(z.tuple([z.string(), z.number()])),
});

const themeSchema = z.object({
  themeId: z.string(),
  title: z.string(),
  description: z.string(),
  fundIds: z.array(z.string()),
  heroTitle: z.string(),
});
type ApiTheme = z.infer<typeof themeSchema>;

// ── Backend values → what the cards print ───────────────────────────────────

const signed = (value: number, places: number) =>
  `${value < 0 ? "-" : "+"}${Math.abs(value).toFixed(places)}`;

export function toMutualFund(f: ApiFund): MutualFund {
  const change = Number(f.navChange);
  return {
    id: f.fundId,
    symbol: f.symbol,
    name: f.name,
    // "8+" is drawn as 9 (FUND_RISK_LEVELS).
    risk: f.riskLevel === "8+" ? 9 : Number(f.riskLevel),
    price: Number(f.nav).toFixed(4),
    currency: f.currency,
    changeAbs: change === 0 ? "0.0000" : signed(change, 4),
    // The card's figure is the 1-year return (Q-PC-10); "—" for a fund younger than a year.
    changePct: f.return1yPct === null ? "—" : `${signed(f.return1yPct, 2)}%`,
    // The period tabs: 1D is the day's change, the rest the backend's returns.
    periodReturns: {
      "1D": `${signed(f.navChangePct, 2)}%`,
      ...Object.fromEntries(
        f.periodReturns.map((r) => [
          r.period,
          r.returnPct === null ? "—" : `${signed(r.returnPct, 2)}%`,
        ]),
      ),
    },
    isPick: f.tags.includes("PICK"),
    isView: f.tags.includes("VIEW"),
    isHighlight: f.tags.includes("HIGHLIGHT"),
    sparkline: f.sparkline,
  };
}

/** "+2.82%" · "-" when there is no figure — how the detail page prints a return. */
const signedPct = (value: number | null) => (value === null ? "-" : `${signed(value, 2)}%`);

/** "1%" · "0.75%" · "-" — the fee table drops ".00", as the fixture does. */
const feePct = (value: number | null) =>
  value === null ? "-" : `${value.toFixed(2).replace(".00", "")}%`;

const grouped = (value: number, places: number) =>
  value.toLocaleString("en-US", { minimumFractionDigits: places, maximumFractionDigits: places });

const OVERVIEW_PERIODS = ["1W", "1M", "3M", "6M", "YTD", "1Y"];

/** The backend's fund record, written the way the detail page prints the fixture. */
export function toMutualFundDetail(f: ApiFundDetail, lang: Locale): MutualFundDetail {
  const v = (lang === "en" ? en : th).fund.detail.values;
  const money = (m: { amount: string; currency: string }, places: number) => {
    const amount = grouped(Number(m.amount), places);
    return m.currency === "THB" ? v.baht(amount) : `${amount} ${m.currency}`;
  };
  const minimum = (m: { amount: string; currency: string }) =>
    money(m, Number.isInteger(Number(m.amount)) ? 0 : 2);
  const dividendRows = f.dividends.map((d) => ({
    bookCloseDate: formatDate(lang, d.bookCloseDate, "short"),
    paymentDate: formatDate(lang, d.paymentDate, "short"),
    amountPerUnit: Number(d.amountPerUnit).toFixed(4),
  }));
  const management = `${f.fees.managementPct.toFixed(2)}%`;
  return {
    ...toMutualFund(f),
    nav: Number(f.nav).toFixed(4),
    navDate: v.navAsOf(formatDate(lang, f.navDate, "short")),
    fxRisk: v.fxRiskTag[f.fxRiskPolicy],
    acceptsCreditCard: f.acceptsCreditCard,
    investmentPolicy: f.investmentPolicy,
    fees: {
      frontEnd: `${f.fees.frontEndPct.toFixed(2)}%`,
      backEnd: `${f.fees.backEndPct.toFixed(2)}%`,
      management,
    },
    dividend: dividendRows[0],
    historicalReturns: f.returns
      .filter((r) => OVERVIEW_PERIODS.includes(r.period))
      .map((r) => ({ period: r.period, value: signedPct(r.returnPct) })),
    performanceReturns: f.returns.map((r) => ({
      period: r.period,
      return: signedPct(r.returnPct),
      volatility: signedPct(r.volatilityPct),
      maxDrawdown: signedPct(r.maxDrawdownPct),
    })),
    dividendHistory: dividendRows,
    // Slice colours are the page's own palette (AllocationContent).
    topHoldings: f.topHoldings.map((h) => ({ label: h.label, percent: h.pct })),
    assetAllocation: f.assetAllocation.map((h) => ({ label: h.label, percent: h.pct })),
    tradingInfo: {
      minInitialPurchase: money(f.trading.minInitialPurchase, 2),
      minSubsequentPurchase: money(f.trading.minSubsequentPurchase, 2),
      minRedemption: money(f.trading.minRedemption, 2),
      purchaseCutoff: v.before(f.trading.purchaseCutoff),
      redemptionCutoff: v.before(f.trading.redemptionCutoff),
      settlementDays: v.settlement(f.trading.settlementDays),
    },
    feeDetails: f.feeTable.map((row) => ({
      label: row.label,
      actual: feePct(row.actualPct),
      maximum: feePct(row.maxPct),
    })),
    fundInfo: {
      // The fund's prospectus, opened in a new tab; none = the row says so.
      prospectusUrl: prospectusHref(f.documents),
      managementCompany: f.amc.name,
      fundType: f.facts.fundType,
      taxBenefit: f.taxSavingType ? v.taxBenefit(f.taxSavingType) : v.no,
      foreignInvestment: f.facts.foreignInvestment ? v.yes : v.no,
      fxRiskPolicy: f.fxRiskPolicy === "NOT_APPLICABLE" ? v.no : v.yes,
      riskScore: f.riskLevel === "8+" ? 9 : Number(f.riskLevel),
      dividendPolicy: v.dividendPolicy[f.dividendPolicy],
      currencyPolicy: v.currencyPolicy[f.fxRiskPolicy],
      managementFee: v.perYear(management),
      minimumInvestment: minimum(f.facts.minimumInvestment),
      registrationDate: formatDate(lang, f.facts.registrationDate, "short"),
      netAssetValue: money(f.facts.netAssetValue, 2),
    },
  };
}

/** "As of" over a list: its latest NAV date. */
function asOf(rows: readonly ApiFund[], lang: Locale): string {
  const latest = rows.reduce((max, f) => (f.navDate > max ? f.navDate : max), "");
  return latest ? formatDate(lang, latest, "short") : "";
}

/** The portal draws each theme's icon itself, by theme (the backend's `iconUrl` is unused — decision log). */
const THEME_ICONS: Record<string, MutualFundThemeIcon> = Object.fromEntries(
  MUTUAL_FUND_CATALOG.themes.map((t) => [t.id, t.icon]),
);

function toTheme(t: ApiTheme, byId: Map<string, MutualFund>): MutualFundTheme {
  return {
    id: t.themeId,
    title: t.title,
    icon: THEME_ICONS[t.themeId] ?? "cube",
    heroTitle: t.heroTitle,
    description: t.description,
    funds: t.fundIds.flatMap((id) => byId.get(id) ?? []),
  };
}

// ── Reads ───────────────────────────────────────────────────────────────────

async function orNull<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** Guards against a backend whose cursor never ends. */
const MAX_PAGES = 20;

type Query = Record<string, string | number | undefined>;

/** Every page of `/catalog/funds` for this query, in the backend's order. */
async function readFunds(query: Query, signal: AbortSignal | undefined): Promise<ApiFund[]> {
  const rows: ApiFund[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await apiFetch("/catalog/funds", {
      query: { ...query, limit: 200, cursor },
      schema: fundPageSchema,
      signal,
    });
    rows.push(...result.data);
    if (!result.page.nextCursor) break;
    cursor = result.page.nextCursor;
  }
  return rows;
}

/** The backend's cap on `ids` in one call. */
const IDS_PER_CALL = 50;

async function fundsByIds(ids: readonly string[], signal: AbortSignal | undefined) {
  const unique = [...new Set(ids)];
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += IDS_PER_CALL) {
    chunks.push(unique.slice(i, i + IDS_PER_CALL));
  }
  const pages = await Promise.all(
    chunks.map((chunk) =>
      apiFetch("/catalog/funds", {
        query: { ids: chunk.join(","), limit: IDS_PER_CALL },
        schema: fundPageSchema,
        signal,
      }),
    ),
  );
  return pages.flatMap((p) => p.data);
}

/** The backend query for a performers tab. */
function groupQuery(groupId: MobileFundGroupId): Query {
  return groupId === "all" ? {} : { category: FUND_GROUP_CATEGORY[groupId] };
}

/** A tab's funds and the date its list is as of. */
export type FundList = { funds: MutualFund[]; asOf: string };

/** The catalog tab's performers box — the first three are shown. */
export const fundGroupEndpoint = defineEndpoint("fund-group", {
  mock: (groupId: MobileFundGroupId): MutualFund[] => getMobileGroupFunds(groupId),
  http: async (signal, groupId: MobileFundGroupId) =>
    (
      await apiFetch("/catalog/funds", {
        query: { ...groupQuery(groupId), sort: "-return1y", limit: 3 },
        schema: fundPageSchema,
        signal,
      })
    ).data.map(toMutualFund),
});

/** The top performers page: a tab's funds, best 1-year return first. */
export const fundGroupGridEndpoint = defineEndpoint("fund-group-grid", {
  mock: (groupId: MobileFundGroupId, _lang: Locale): FundList => ({
    funds: getMobileGroupGridFunds(groupId, false, 16),
    asOf: TOP_PERFORMERS_LIST_UPDATED_AT,
  }),
  http: async (signal, groupId: MobileFundGroupId, lang: Locale): Promise<FundList> => {
    const rows = await readFunds({ ...groupQuery(groupId), sort: "-return1y" }, signal);
    return { funds: rows.map(toMutualFund), asOf: asOf(rows, lang) };
  },
});

/** Every theme with its funds — the catalog tab's carousel and the theme page's tabs. */
export const fundThemesEndpoint = defineEndpoint("fund-themes", {
  mock: (): MutualFundTheme[] =>
    MUTUAL_FUND_CATALOG.themes.map((t) => ({
      ...t,
      heroTitle: getThemeHeroTitle(t.id),
      description: getThemeDescription(t.id),
    })),
  http: async (signal) => {
    const { data } = await apiFetch("/catalog/fund-themes", {
      schema: z.object({ data: z.array(themeSchema) }),
      signal,
    });
    const funds = await fundsByIds(
      data.flatMap((t) => t.fundIds),
      signal,
    );
    const byId = new Map(funds.map((f) => [f.fundId, toMutualFund(f)]));
    return data.map((t) => toTheme(t, byId));
  },
});

/** One theme's page — `null` when there is no such theme. */
export type FundThemePage = { theme: MutualFundTheme } & FundList;

export const fundThemeEndpoint = defineEndpoint("fund-theme", {
  mock: (themeId: string, _lang: Locale): FundThemePage | null => {
    const id = findMutualFundThemeId(themeId);
    if (!id) return null;
    return {
      theme: {
        ...getMutualFundTheme(id),
        heroTitle: getThemeHeroTitle(id),
        description: getThemeDescription(id),
      },
      funds: getThemeGridFunds(id, false, 16),
      asOf: TOP_PERFORMERS_LIST_UPDATED_AT,
    };
  },
  http: async (signal, themeId: string, lang: Locale): Promise<FundThemePage | null> => {
    const view = await orNull(
      apiFetch(`/catalog/fund-themes/${encodeURIComponent(themeId)}`, {
        schema: z.object({
          theme: themeSchema,
          funds: z.array(fundSchema),
          unavailable: z.array(z.string()),
        }),
        signal,
      }),
    );
    if (!view) return null;
    const funds = view.funds.map(toMutualFund);
    return {
      theme: toTheme(view.theme, new Map(funds.map((f) => [f.id, f]))),
      funds,
      asOf: asOf(view.funds, lang),
    };
  },
});

/** One fund's page — `undefined` when there is no such fund. */
export const mutualFundEndpoint = defineEndpoint("mutual-fund", {
  mock: (id: string, _lang: Locale): MutualFundDetail | undefined => getMutualFund(id),
  http: async (signal, id: string, lang: Locale) => {
    const fund = await orNull(
      apiFetch(`/catalog/funds/${encodeURIComponent(id)}`, { schema: fundDetailSchema, signal }),
    );
    return fund ? toMutualFundDetail(fund, lang) : undefined;
  },
});

/** A fund's whole NAV history, oldest first — `undefined` when it has none. */
export const fundNavHistoryEndpoint = defineEndpoint("fund-nav-history", {
  mock: (id: string): NavHistory | undefined => getNavHistory(id),
  http: async (signal, id: string): Promise<NavHistory | undefined> => {
    const history = await orNull(
      apiFetch(`/catalog/funds/${encodeURIComponent(id)}/nav-history`, {
        schema: navHistorySchema,
        signal,
      }),
    );
    if (!history || history.points.length === 0) return undefined;
    return {
      currency: history.currency,
      points: history.points.map(([date, nav]) => ({ date, nav })),
    };
  },
});

/** What a screener list starts from: every fund, or one tax-saving type's. */
export type FundScope = "all" | TaxSavingFundType;

/** The screener's choices as the backend's query; `null` when nothing can match. */
export function screenerQuery(scope: FundScope, filter: MutualFundFilterState): Query | null {
  const query: Query = {};
  const one = (values: string[], map: Record<string, string>) =>
    values.length === 1 ? map[values[0]!] : undefined;
  if (filter.categories.length > 0) {
    query.category = filter.categories
      .map((g) => FUND_GROUP_CATEGORY[g as keyof typeof FUND_GROUP_CATEGORY])
      .filter(Boolean)
      .join(",");
  }
  let taxTypes = filter.taxTypes;
  if (scope !== "all") {
    taxTypes = taxTypes.length > 0 ? taxTypes.filter((t) => t === scope) : [scope];
    if (taxTypes.length === 0) return null;
  }
  if (taxTypes.length > 0) query.taxSavingType = taxTypes.join(",");
  // Both choices of a pair ask for every fund.
  query.dividendPolicy = one(filter.dividendPolicies, { pay: "PAY", "no-pay": "NO_PAY" });
  query.investmentStyle = one(filter.investmentPolicies, { active: "ACTIVE", passive: "PASSIVE" });
  if (filter.managementCompanies.length > 0) {
    query.amcId = filter.managementCompanies.join(",");
  }
  if (filter.riskLevels.length > 0) {
    query.riskLevel = filter.riskLevels.map((r) => (r >= 9 ? "8+" : String(r))).join(",");
  }
  return query;
}

/**
 * A screener list ("ผลการกรอง"). `filterKey` is the filter state as JSON —
 * endpoint arguments stay primitive.
 */
export const fundScreenerEndpoint = defineEndpoint("fund-screener", {
  mock: (scope: FundScope, filterKey: string): MutualFund[] => {
    const pool = scope === "all" ? getAllMutualFunds(false) : getTaxSavingFunds(false, 16);
    return applyMutualFundFilter(pool, JSON.parse(filterKey) as MutualFundFilterState);
  },
  http: async (signal, scope: FundScope, filterKey: string) => {
    const query = screenerQuery(scope, JSON.parse(filterKey) as MutualFundFilterState);
    return query ? (await readFunds(query, signal)).map(toMutualFund) : [];
  },
});

/** How many recommended funds the tax planner previews per type. */
const TAX_PREVIEW_COUNT = 10;

/** The tax planner's recommended funds for one type. */
export const taxSavingFundsEndpoint = defineEndpoint("tax-saving-funds", {
  mock: (_type: TaxSavingFundType): MutualFund[] => getTaxSavingFunds(false, TAX_PREVIEW_COUNT),
  http: async (signal, type: TaxSavingFundType) =>
    (
      await apiFetch("/catalog/funds", {
        query: { taxSavingType: type, limit: TAX_PREVIEW_COUNT },
        schema: fundPageSchema,
        signal,
      })
    ).data.map(toMutualFund),
});

/** A type's deduction cap: a share of income, and a baht ceiling (`null` = none). */
export type TaxSavingRule = { capPctOfIncome: number; capAmount: number | null };

export const taxSavingRulesEndpoint = defineEndpoint("tax-saving-rules", {
  // The portal's own table of caps (`TAX_SAVING_RULES`, Q-PC-12).
  mock: (): Partial<Record<TaxSavingFundType, TaxSavingRule>> =>
    Object.fromEntries(
      TAX_SAVING_FUND_TYPES.map((type) => [
        type,
        {
          capPctOfIncome: TAX_SAVING_RULES[type].capPctOfIncome,
          capAmount: TAX_SAVING_RULES[type].capAmountThb,
        },
      ]),
    ),
  http: async (signal) => {
    const { data } = await apiFetch("/catalog/tax-saving-rules", {
      query: { taxYear: new Date().getFullYear() },
      schema: z.object({
        data: z.array(
          z.object({
            type: z.string(),
            capPctOfIncome: z.number(),
            capAmount: z.object({ amount: z.string() }),
          }),
        ),
      }),
      signal,
    });
    return Object.fromEntries(
      data.map((r) => [
        r.type,
        { capPctOfIncome: r.capPctOfIncome, capAmount: Number(r.capAmount.amount) },
      ]),
    ) as Partial<Record<TaxSavingFundType, TaxSavingRule>>;
  },
});

/** "ลงทุนได้สูงสุด": the type's share of the income, up to its ceiling. */
export function taxSavingMaxInvestment(
  annualIncomeThb: number,
  rule: TaxSavingRule | undefined,
): number {
  if (!rule || !Number.isFinite(annualIncomeThb) || annualIncomeThb <= 0) return 0;
  const byIncome = (annualIncomeThb * rule.capPctOfIncome) / 100;
  return Math.round(rule.capAmount === null ? byIncome : Math.min(byIncome, rule.capAmount));
}

/** The screener's chips: categories (as tabs) and AMCs. */
export type FundFilterOptions = {
  categories: Exclude<MobileFundGroupId, "all">[];
  amcs: { id: string; label: string }[];
};

export const fundFilterOptionsEndpoint = defineEndpoint("fund-filter-options", {
  mock: (): FundFilterOptions => ({
    categories: FILTER_CATEGORY_OPTIONS.map((o) => o.id as Exclude<MobileFundGroupId, "all">),
    amcs: FUND_MANAGEMENT_COMPANIES.map((c) => ({ id: c.id, label: c.label })),
  }),
  http: async (signal): Promise<FundFilterOptions> => {
    const options = await apiFetch("/catalog/fund-filter-options", {
      schema: z.object({
        categories: z.array(z.object({ category: z.string() })),
        amcs: z.array(z.object({ amcId: z.string(), name: z.string() })),
      }),
      signal,
    });
    return {
      // Chip text is the portal's own, per language; a category it does not know is left out.
      categories: options.categories.flatMap((c) => fundGroupOfCategory(c.category) ?? []),
      amcs: options.amcs.map((a) => ({ id: a.amcId, label: a.name })),
    };
  },
});
