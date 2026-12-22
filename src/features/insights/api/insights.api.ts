/**
 * Insights — House View and the analyst directory: `GET /insights/house-view-editions`,
 * `/insights/strategies/{id}`, `/insights/analysts` and Research
 * (`/insights/research-reports`, `/insights/research-categories`) in http mode,
 * the fixtures in mock mode.
 *
 * The screens keep the shapes they had (`HouseViewStrategy`, `InsightDetail`,
 * `Analyst`). The contract has no conviction, allocation, pitch, matched
 * clients or asset class on a strategy (decision log 2026-12-14): nothing on
 * screen shows them, so they arrive as neutral values.
 */

import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { apiFetch } from "@/lib/api/http";
import { ApiError } from "@/lib/api/errors";
import { documentHref } from "@/lib/api/documents";
import { reportError } from "@/lib/report-error";
import type { Locale } from "@/i18n/config";
import { mockAnalysts, mockHouseViewStrategies } from "@/mocks/mock-data";
import {
  RESEARCH_FEED,
  type ResearchFeed,
  type ResearchItem,
} from "@/features/insights/lib/research-data";
import {
  getInsightDetail,
  getRelatedProducts,
  type InsightDetail,
  type RelatedProducts,
} from "@/features/insights/lib/house-view-data";
import { getRecommendedFundsForInsight } from "@/features/catalog/mutual-fund/lib/mutual-fund-data";
import { productSchema, toStructuredProduct } from "@/features/catalog/api/structured-products.api";
import {
  fixedIncomeBondSchema,
  globalIssuerSchema,
  toFixedIncomeBond,
  toGlobalBondIssuer,
} from "@/features/catalog/api/bonds.api";
import { fundSchema, toMutualFund } from "@/features/catalog/api/funds.api";
import type { MutualFund } from "@/features/catalog/mutual-fund/lib/mutual-fund-data";
import type { Analyst, HouseViewStrategy } from "@/types/research";

// ── Shared ──────────────────────────────────────────────────────────────────

const THAI_MONTHS = [
  "มกราคม",
  "กุมภาพันธ์",
  "มีนาคม",
  "เมษายน",
  "พฤษภาคม",
  "มิถุนายน",
  "กรกฎาคม",
  "สิงหาคม",
  "กันยายน",
  "ตุลาคม",
  "พฤศจิกายน",
  "ธันวาคม",
];

const dateParts = (day: string) => day.split("-").map(Number) as [number, number, number];

/**
 * The edition's period as the screens have always printed it — Thai, Buddhist
 * year, in every locale: "กรกฎาคม 2569", "22–26 มิถุนายน 2569".
 */
export function periodLabel(period: "WEEKLY" | "MONTHLY", start: string, end: string): string {
  const [y1, m1, d1] = dateParts(start);
  const [y2, m2, d2] = dateParts(end);
  const month = (m: number) => THAI_MONTHS[m - 1] ?? "";
  if (period === "MONTHLY") return `${month(m1)} ${y1 + 543}`;
  if (y1 === y2 && m1 === m2) return `${d1}–${d2} ${month(m1)} ${y1 + 543}`;
  if (y1 === y2) return `${d1} ${month(m1)} – ${d2} ${month(m2)} ${y1 + 543}`;
  return `${d1} ${month(m1)} ${y1 + 543} – ${d2} ${month(m2)} ${y2 + 543}`;
}

/** `2026-07-01` → "01 กรกฎาคม 2026", the article's date line. */
const articleDate = (day: string) => {
  const [y, m, d] = dateParts(day);
  return `${String(d).padStart(2, "0")} ${THAI_MONTHS[m - 1] ?? ""} ${y}`;
};

/** `HOT_ISSUE` → "Hot issue", the category the screens key their labels and colours on. */
const categoryLabel = (code: string) => {
  const words = code.toLowerCase().replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const summarySchema = z.object({
  id: z.string(),
  name: z.string(),
  category: z.string(),
  rationale: z.string(),
});

const periodSchema = z.enum(["WEEKLY", "MONTHLY"]);

type Edition = { period: "WEEKLY" | "MONTHLY"; periodStart: string; periodEnd: string };

function toStrategy(
  s: Omit<z.infer<typeof summarySchema>, "rationale"> & { rationale?: string },
  edition: Edition,
  pdf?: HouseViewStrategy["pdf"],
): HouseViewStrategy {
  return {
    id: s.id,
    name: s.name,
    category: categoryLabel(s.category),
    period: edition.period === "WEEKLY" ? "weekly" : "monthly",
    periodLabel: periodLabel(edition.period, edition.periodStart, edition.periodEnd),
    ...(s.rationale !== undefined && { rationale: s.rationale }),
    ...(pdf && { pdf }),
    // Not in the contract; nothing on screen reads them.
    conviction: "Medium",
    convictionVariant: "yellow",
    targetAllocation: "",
    pitchHook: "",
    products: [],
    matchedClients: 0,
    assetClass: "Mixed",
  };
}

// ── House View list ─────────────────────────────────────────────────────────

const editionListSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      period: periodSchema,
      periodStart: z.string(),
      periodEnd: z.string(),
      pdf: z.object({ documentId: z.string(), fileName: z.string() }),
      strategies: z.array(summarySchema),
    }),
  ),
});

/** The most editions the contract hands out — the list shows every one there is. */
const EDITIONS = 52;

/** Every published house-view strategy — the Insights list, edition by edition. */
export const houseViewStrategiesEndpoint = defineEndpoint("house-view-strategies", {
  mock: () => mockHouseViewStrategies,
  http: async (signal) => {
    const { data } = await apiFetch("/insights/house-view-editions", {
      query: { limit: EDITIONS },
      schema: editionListSchema,
      signal,
    });
    return data.flatMap((edition) => {
      const pdf = { href: documentHref(edition.pdf.documentId), fileName: edition.pdf.fileName };
      return edition.strategies.map((s) => toStrategy(s, edition, pdf));
    });
  },
});

// ── Analysts ────────────────────────────────────────────────────────────────

const analystSchema = z.object({
  id: z.string(),
  name: z.string(),
  title: z.string(),
  photoUrl: z.string().nullish(),
});

const toAnalyst = (a: z.infer<typeof analystSchema>): Analyst => ({
  id: a.id,
  name: a.name,
  title: a.title,
  photo: a.photoUrl ?? "",
});

export const analystsEndpoint = defineEndpoint("analysts", {
  mock: () => mockAnalysts,
  http: async (signal) => {
    const { data } = await apiFetch("/insights/analysts", {
      schema: z.object({ data: z.array(analystSchema) }),
      signal,
    });
    return data.map(toAnalyst);
  },
});

// ── One article ─────────────────────────────────────────────────────────────

/** The article page: the strategy, its body, who wrote it, its products and the rest of its edition. */
export type InsightArticle = {
  strategy: HouseViewStrategy;
  detail: InsightDetail;
  /** "Analysed by". */
  analysts: Analyst[];
  /** The edition's other strategies. */
  samePeriod: HouseViewStrategy[];
  products: RelatedProducts & { mutualFund: MutualFund[] };
};

function mockArticle(id: string): InsightArticle | undefined {
  const strategy = mockHouseViewStrategies.find((s) => s.id === id);
  if (!strategy) return undefined;
  return {
    strategy,
    detail: getInsightDetail(strategy),
    analysts: mockAnalysts.slice(0, 3),
    samePeriod: mockHouseViewStrategies.filter(
      (s) => s.periodLabel === strategy.periodLabel && s.id !== strategy.id,
    ),
    products: {
      ...getRelatedProducts(strategy),
      mutualFund: getRecommendedFundsForInsight(strategy.id),
    },
  };
}

const strategyViewSchema = z.object({
  strategy: z.object({
    id: z.string(),
    name: z.string(),
    category: z.string(),
    editionId: z.string(),
    period: periodSchema,
    publishedDate: z.string(),
    subtitle: z.string(),
    aiSummary: z.string(),
    sections: z.array(
      z.object({ heading: z.string(), content: z.string(), imageUrl: z.string().nullish() }),
    ),
  }),
  edition: z
    .object({
      period: periodSchema,
      periodStart: z.string(),
      periodEnd: z.string(),
      pdf: z.object({ documentId: z.string(), fileName: z.string() }),
    })
    .nullable(),
  analysts: z.array(analystSchema),
  relatedProducts: z.object({
    structuredProducts: z.array(productSchema),
    fixedIncomeBonds: z.array(fixedIncomeBondSchema),
    globalBondIssuers: z.array(globalIssuerSchema),
    funds: z.array(fundSchema),
  }),
  samePeriod: z.array(summarySchema),
  unavailable: z.array(z.string()),
});

/** One article (`/insights/{id}`) — `undefined` when there is no such article. */
export const insightArticleEndpoint = defineEndpoint("insight-article", {
  mock: (id: string, _lang: Locale): InsightArticle | undefined => mockArticle(id),
  http: async (signal, id: string, lang: Locale): Promise<InsightArticle | undefined> => {
    let view: z.infer<typeof strategyViewSchema>;
    try {
      view = await apiFetch(`/insights/strategies/${encodeURIComponent(id)}`, {
        schema: strategyViewSchema,
        signal,
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return undefined;
      throw error;
    }
    if (view.unavailable.length) {
      // Each part is simply left empty; nothing on screen says so yet.
      reportError("insight article: parts unavailable", view.unavailable.join(", "));
    }
    // No edition (it failed to load): the period label is left empty.
    const edition = view.edition ?? {
      period: view.strategy.period,
      periodStart: "",
      periodEnd: "",
    };
    const s = view.strategy;
    const r = view.relatedProducts;
    // "ดู PDF ฉบับเต็ม": the edition's PDF, as the edition list's group button downloads it.
    const pdf = view.edition?.pdf && {
      href: documentHref(view.edition.pdf.documentId),
      fileName: view.edition.pdf.fileName,
    };
    return {
      strategy: toStrategy(s, edition, pdf),
      detail: {
        date: articleDate(s.publishedDate),
        subtitle: s.subtitle,
        aiSummary: s.aiSummary,
        sections: s.sections.map((section) => ({
          heading: section.heading,
          content: section.content,
          ...(section.imageUrl && { image: section.imageUrl }),
        })),
      },
      analysts: view.analysts.map(toAnalyst),
      samePeriod: view.samePeriod.map((x) => toStrategy(x, edition)),
      products: {
        mutualFund: r.funds.map(toMutualFund),
        structured: r.structuredProducts.map((p) => toStructuredProduct(p, lang)),
        fixedIncome: r.fixedIncomeBonds.map((b) => toFixedIncomeBond(b, lang)),
        globalBond: r.globalBondIssuers.map((i) => toGlobalBondIssuer(i, [])),
      },
    };
  },
});

// ── Research ────────────────────────────────────────────────────────────────

const reportPageSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      publishedDate: z.string(),
      categoryName: z.string(),
      title: z.string(),
      symbols: z.array(z.string()),
      pdf: z.object({ documentId: z.string() }),
    }),
  ),
  page: z.object({ nextCursor: z.string().nullish() }),
});

/** The largest page the contract allows. */
const REPORT_PAGE = 200;
/** Guards against a backend whose cursor never ends. */
const MAX_REPORT_PAGES = 25;

/** `2026-08-03` → "03/08/2569", the date the feed has always stored (Buddhist year). */
const feedDate = (day: string) => {
  const [y, m, d] = dateParts(day);
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y + 543}`;
};

async function allReports(signal: AbortSignal | undefined): Promise<ResearchItem[]> {
  const reports: ResearchItem[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < MAX_REPORT_PAGES; i++) {
    const { data, page } = await apiFetch("/insights/research-reports", {
      query: { limit: REPORT_PAGE, ...(cursor && { cursor }) },
      schema: reportPageSchema,
      signal,
    });
    for (const r of data) {
      reports.push({
        id: r.id,
        date: feedDate(r.publishedDate),
        category: r.categoryName,
        title: r.title,
        ...(r.symbols.length > 0 && { symbols: r.symbols }),
        pdfHref: documentHref(r.pdf.documentId, "inline"),
      });
    }
    if (!page.nextCursor) return reports;
    cursor = page.nextCursor;
  }
  throw new Error(`/insights/research-reports: more than ${MAX_REPORT_PAGES} pages`);
}

/**
 * The Research tab's feed — every report, the analyst directory and the
 * filter's categories. Read whole: the tab and the stock page's Research tab
 * filter it in the browser, as they always have (decision log 2026-12-21).
 */
export const researchFeedEndpoint = defineEndpoint("research-feed", {
  mock: () => RESEARCH_FEED,
  http: async (signal): Promise<ResearchFeed> => {
    const [reports, analysts, categories] = await Promise.all([
      allReports(signal),
      analystsEndpoint.fetch([], signal),
      apiFetch("/insights/research-categories", {
        schema: z.object({ data: z.array(z.object({ id: z.string(), name: z.string() })) }),
        signal,
      }),
    ]);
    return { reports, analysts, categories: categories.data.map((c) => c.name) };
  },
});
