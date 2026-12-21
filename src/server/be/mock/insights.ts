/**
 * Mock upstream: House View (`/v1/house-view-editions`, `/v1/house-view-strategies/{id}`)
 * and the analyst directory (`/v1/analysts`).
 *
 * Built from what mock mode shows: `house-view-strategies.json` grouped into
 * editions by period (in the order the fixture lists them), the card text from
 * `STRATEGY_DETAIL`, the article from `getInsightDetail`, the related products
 * from `getRelatedProducts` + `getRecommendedFundsForInsight`, and "Analysed by"
 * as the directory's first three — the same things the screens show today.
 *
 * Research (`/v1/research-categories`, `/v1/research-reports`) comes from
 * `research-data` and the fund insights (`/v1/fund-insights`) from the
 * mutual-fund catalogue — the 80 cards its page has always paged through.
 */

import type { Up } from "@/server/contract";
import { mockAnalysts, mockHouseViewStrategies } from "@/mocks/mock-data";
import {
  getInsightDetail,
  getRelatedProducts,
  STRATEGY_DETAIL,
} from "@/features/insights/lib/house-view-data";
import {
  fundIdForSymbol,
  getMutualFundInsightsCatalog,
  getRecommendedFundsForInsight,
} from "@/features/catalog/mutual-fund/lib/mutual-fund-data";
import {
  MOCK_RESEARCH,
  RESEARCH_CATEGORY_NAMES,
  type ResearchItem,
} from "@/features/insights/lib/research-data";
import type { HouseViewStrategy } from "@/types/research";
import { requireAccessToken } from "./auth";
import { PDF } from "./document-refs";
import { cursorPage, ok, problem, type MockContext, type MockRoutes } from "./router";
import { offsetPage } from "./catalog";

type Edition = Up<"HouseViewEdition">;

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

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** "กรกฎาคม 2569" → the month; "22–26 มิถุนายน 2569" → those days (Buddhist year). */
function periodOf(label: string): { start: string; end: string } {
  const parts = label.trim().split(/\s+/);
  const year = Number(parts[parts.length - 1]) - 543;
  const month = THAI_MONTHS.indexOf(parts[parts.length - 2] ?? "") + 1;
  if (parts.length === 2) {
    const last = new Date(year, month, 0).getDate();
    return { start: iso(year, month, 1), end: iso(year, month, last) };
  }
  const [from, to] = (parts[0] ?? "").split(/[–-]/).map(Number) as [number, number];
  return { start: iso(year, month, from), end: iso(year, month, to ?? from) };
}

const upperSnake = (text: string) => text.toUpperCase().replace(/\s+/g, "_");

/** The document id of an edition's PDF — `documents.ts` serves it. */
export const houseViewDocumentId = (editionId: string) => `doc-hv-${editionId}`;

/** `House-View-Weekly-22–26-มิถุนายน-2569.pdf` — the name the portal has always saved it as. */
function pdfFileName(s: HouseViewStrategy): string {
  const cadence = s.period === "weekly" ? "Weekly" : "Monthly";
  return `House-View-${cadence}-${s.periodLabel.trim().replace(/\s+/g, "-")}.pdf`;
}

type Group = { edition: Edition; strategies: HouseViewStrategy[] };

let groups: Group[] | undefined;

/** The fixture's strategies as editions, in the order the fixture first lists each period. */
function editions(): Group[] {
  if (groups) return groups;
  const byKey = new Map<string, Group>();
  for (const s of mockHouseViewStrategies) {
    const key = `${s.period}__${s.periodLabel}`;
    let group = byKey.get(key);
    if (!group) {
      const { start, end } = periodOf(s.periodLabel);
      const id = s.period === "monthly" ? `hv-${start.slice(0, 7)}` : `hv-${start}`;
      group = {
        edition: {
          id,
          period: s.period === "weekly" ? "WEEKLY" : "MONTHLY",
          periodStart: start,
          periodEnd: end,
          pdf: {
            documentId: houseViewDocumentId(id),
            kind: "HOUSE_VIEW",
            fileName: pdfFileName(s),
            mediaType: PDF,
            sizeBytes: 1_258_291,
          },
          strategies: [],
        },
        strategies: [],
      };
      byKey.set(key, group);
    }
    group.strategies.push(s);
    group.edition.strategies.push(summaryOf(s));
  }
  groups = [...byKey.values()];
  return groups;
}

function summaryOf(s: HouseViewStrategy): Up<"StrategySummary"> {
  return {
    id: s.id,
    name: s.name,
    category: upperSnake(s.category) as Up<"StrategyCategory">,
    rationale: STRATEGY_DETAIL[s.id]?.rationale ?? "",
  };
}

/** Every House View PDF — for `documents.ts`. */
export function houseViewDocuments(): Up<"DocumentRef">[] {
  return editions().map((g) => g.edition.pdf);
}

/** "01 กรกฎาคม 2026" (the article's date line) → `2026-07-01`; a weekly label → its first day. */
function publishedDate(s: HouseViewStrategy, edition: Edition): string {
  const m = /^(\d{2}) (\S+) (\d{4})$/.exec(getInsightDetail(s).date);
  if (!m) return edition.periodStart;
  return iso(Number(m[3]), THAI_MONTHS.indexOf(m[2]!) + 1, Number(m[1]));
}

function detailOf(s: HouseViewStrategy, edition: Edition): Up<"StrategyDetail"> {
  const detail = getInsightDetail(s);
  const related = getRelatedProducts(s);
  return {
    id: s.id,
    name: s.name,
    category: upperSnake(s.category) as Up<"StrategyCategory">,
    editionId: edition.id,
    period: edition.period,
    publishedDate: publishedDate(s, edition),
    subtitle: detail.subtitle,
    aiSummary: detail.aiSummary,
    sections: detail.sections.map((section) => ({
      heading: section.heading,
      content: section.content,
      imageUrl: section.image ?? null,
    })),
    analystIds: mockAnalysts.slice(0, 3).map((a) => a.id),
    relatedProducts: [
      ...getRecommendedFundsForInsight(s.id).map((f) => ({ type: "FUND" as const, id: f.id })),
      ...related.structured.map((p) => ({ type: "STRUCTURED_PRODUCT" as const, id: p.id })),
      ...related.fixedIncome.map((b) => ({ type: "FIXED_INCOME_BOND" as const, id: b.id })),
      ...related.globalBond.map((i) => ({ type: "GLOBAL_BOND_ISSUER" as const, id: i.id })),
    ],
  };
}

function notFound(ctx: MockContext): never {
  throw problem(404, "CONTENT_NOT_FOUND", "Not found", ctx.requestId);
}

export const insightRoutes: MockRoutes = {
  "GET /house-view-editions": (ctx) => {
    requireAccessToken(ctx);
    const period = ctx.query?.period ? String(ctx.query.period) : undefined;
    const category = ctx.query?.category ? String(ctx.query.category) : undefined;
    const limit = ctx.query?.limit === undefined ? 12 : Number(ctx.query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 52) {
      throw problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
        errors: [{ field: "limit", code: "OUT_OF_RANGE", message: "limit must be 1–52" }],
      });
    }
    const data = editions()
      .map((g) => g.edition)
      .filter((e) => !period || e.period === period)
      .map((e) =>
        category ? { ...e, strategies: e.strategies.filter((s) => s.category === category) } : e,
      )
      .filter((e) => e.strategies.length > 0)
      .slice(0, limit);
    const body: Up<"HouseViewEditionList"> = { data };
    return ok(body);
  },

  "GET /house-view-editions/{editionId}": (ctx) => {
    requireAccessToken(ctx);
    const group = editions().find((g) => g.edition.id === ctx.params.editionId);
    return group ? ok(group.edition) : notFound(ctx);
  },

  "GET /house-view-strategies/{strategyId}": (ctx) => {
    requireAccessToken(ctx);
    for (const g of editions()) {
      const s = g.strategies.find((x) => x.id === ctx.params.strategyId);
      if (s) return ok(detailOf(s, g.edition));
    }
    return notFound(ctx);
  },

  "GET /analysts": (ctx) => {
    requireAccessToken(ctx);
    const body: Up<"AnalystList"> = {
      data: mockAnalysts.map((a) => ({
        id: a.id,
        name: a.name,
        title: a.title,
        photoUrl: a.photo || null,
      })),
    };
    return ok(body);
  },
};

// ── Research ────────────────────────────────────────────────────────────────

/** Category ids — the names are brand names, the ids ASCII. */
const CATEGORY_ID: Record<string, string> = {
  บทวิเคราะห์หุ้นรายตัว: "stock-report",
  บทวิเคราะห์อุตสาหกรรม: "sector-report",
  ความเห็นนักวิเคราะห์: "analyst-view",
  เอกสารการสัมมนา: "seminar",
  จับข่าวมาเล่าหุ้น: "news-to-stocks",
};

const categoryId = (name: string) =>
  CATEGORY_ID[name] ??
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** "03/08/2569" (Buddhist year, as the fixture stores it) → `2026-08-03`. */
function reportDate(item: ResearchItem): string {
  const [d, m, y] = item.date.split("/").map(Number) as [number, number, number];
  return iso(y - 543, m, d);
}

export const researchDocumentId = (reportId: string) => `doc-rr-${reportId}`;

function reportOf(item: ResearchItem): Up<"ResearchReport"> {
  return {
    id: item.id,
    publishedDate: reportDate(item),
    categoryId: categoryId(item.category),
    categoryName: item.category,
    title: item.title,
    symbols: item.symbols ?? [],
    pdf: {
      documentId: researchDocumentId(item.id),
      kind: "RESEARCH_REPORT",
      fileName: `${item.id}.pdf`,
      mediaType: PDF,
      sizeBytes: 838_861,
    },
  };
}

/** Every research report PDF — for `documents.ts`. */
export function researchDocuments(): Up<"DocumentRef">[] {
  return MOCK_RESEARCH.map((item) => reportOf(item).pdf);
}

// ── Fund insights ───────────────────────────────────────────────────────────

/** "2 สิงหาคม 2569" → `2026-08-02`. */
function thaiLongDate(text: string): string {
  const [d, month, y] = text.trim().split(/\s+/);
  return iso(Number(y) - 543, THAI_MONTHS.indexOf(month ?? "") + 1, Number(d));
}

Object.assign(insightRoutes, {
  "GET /research-categories": (ctx: MockContext) => {
    requireAccessToken(ctx);
    const body: Up<"ResearchCategoryList"> = {
      data: RESEARCH_CATEGORY_NAMES.map((name) => ({ id: categoryId(name), name })),
    };
    return ok(body);
  },

  "GET /research-reports": (ctx: MockContext) => {
    requireAccessToken(ctx);
    const q = ctx.query ?? {};
    const date = q.date === undefined ? undefined : String(q.date);
    if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
        errors: [{ field: "date", code: "INVALID", message: "date must be YYYY-MM-DD" }],
      });
    }
    const category = q.categoryId ? String(q.categoryId) : undefined;
    const text = q.q ? String(q.q).trim().toLowerCase() : "";
    if (q.q !== undefined && text.length < 2) {
      throw problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
        errors: [{ field: "q", code: "TOO_SHORT", message: "q needs at least 2 characters" }],
      });
    }
    const symbol = q.symbol ? String(q.symbol) : undefined;
    const rows = MOCK_RESEARCH.map(reportOf).filter(
      (r) =>
        (!category || r.categoryId === category) &&
        (!date || r.publishedDate === date) &&
        (!text || r.title.toLowerCase().includes(text)) &&
        (!symbol || r.symbols.includes(symbol)),
    );
    const page: Up<"ResearchReportPage"> = cursorPage(rows, ctx.query, ctx.requestId);
    return ok(page);
  },

  "GET /fund-insights": (ctx: MockContext) => {
    requireAccessToken(ctx);
    const rows: Up<"FundInsight">[] = getMutualFundInsightsCatalog().map((item) => ({
      id: item.id,
      strategyId: item.detailId,
      title: item.title,
      publishedDate: thaiLongDate(item.date),
      recommendedFunds: item.recommendedFunds.map((symbol) => ({
        fundId: fundIdForSymbol(symbol) ?? `mf-${symbol.toLowerCase()}`,
        symbol,
      })),
    }));
    const limit = ctx.query?.limit === undefined ? 8 : Number(ctx.query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
        errors: [{ field: "limit", code: "OUT_OF_RANGE", message: "limit must be 1–50" }],
      });
    }
    const page: Up<"FundInsightPage"> = offsetPage(rows, {
      ...ctx,
      query: { ...ctx.query, limit },
    });
    return ok(page);
  },
} satisfies MockRoutes);
