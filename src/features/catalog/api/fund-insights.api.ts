/**
 * Mutual-fund insights — `GET /insights/fund-insights` in http mode, the
 * catalogue's 80 cycled cards in mock mode. The screens keep `MutualFundInsight`
 * (`detailId` is the contract's `strategyId`, `date` the Thai long date).
 */

import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { apiFetch } from "@/lib/api/http";
import {
  MUTUAL_FUND_CATALOG,
  MUTUAL_FUND_INSIGHTS_PAGE_SIZE,
  getMutualFundInsightsPage,
  type MutualFundInsight,
} from "@/features/catalog/mutual-fund/lib/mutual-fund-data";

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

/** `2026-08-02` → "2 สิงหาคม 2569", the card's date as the catalogue has always printed it. */
function thaiLongDate(day: string): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return `${d} ${THAI_MONTHS[m - 1] ?? ""} ${y + 543}`;
}

const fundInsightPageSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      strategyId: z.string(),
      title: z.string(),
      publishedDate: z.string(),
      recommendedFunds: z.array(z.object({ symbol: z.string() })),
    }),
  ),
  page: z.object({ total: z.number() }),
});

const toInsight = (
  i: z.infer<typeof fundInsightPageSchema>["data"][number],
): MutualFundInsight => ({
  id: i.id,
  detailId: i.strategyId,
  title: i.title,
  date: thaiLongDate(i.publishedDate),
  recommendedFunds: i.recommendedFunds.map((f) => f.symbol),
});

const readPage = (signal: AbortSignal | undefined, limit: number, offset: number) =>
  apiFetch("/insights/fund-insights", {
    query: { limit, offset },
    schema: fundInsightPageSchema,
    signal,
  });

export type MutualFundInsightsPage = ReturnType<typeof getMutualFundInsightsPage>;

/** One numbered page of the MF insights list (8 a page); a page past the end shows the last. */
export const mutualFundInsightsEndpoint = defineEndpoint("mutual-fund-insights", {
  mock: (page: number) => getMutualFundInsightsPage(page),
  http: async (signal, page: number): Promise<MutualFundInsightsPage> => {
    const size = MUTUAL_FUND_INSIGHTS_PAGE_SIZE;
    let currentPage = Math.max(1, page);
    let result = await readPage(signal, size, (currentPage - 1) * size);
    const totalPages = Math.max(1, Math.ceil(result.page.total / size));
    if (currentPage > totalPages) {
      currentPage = totalPages;
      result = await readPage(signal, size, (currentPage - 1) * size);
    }
    return { items: result.data.map(toInsight), totalPages, currentPage };
  },
});

/** The largest page the contract allows. */
const ALL_PAGE = 50;
/** Guards against a `total` that never stops growing. */
const MAX_PAGES = 40;

/**
 * The House View articles a fund-insight card opens — the article page shows
 * fund picks (and only fund-insight siblings) for these.
 */
export const fundInsightStrategyIdsEndpoint = defineEndpoint("fund-insight-strategy-ids", {
  mock: (): ReadonlySet<string> => new Set(MUTUAL_FUND_CATALOG.insights.map((i) => i.detailId)),
  http: async (signal): Promise<ReadonlySet<string>> => {
    const ids = new Set<string>();
    let seen = 0;
    for (let i = 0; i < MAX_PAGES; i++) {
      const { data, page } = await readPage(signal, ALL_PAGE, i * ALL_PAGE);
      for (const insight of data) ids.add(insight.strategyId);
      seen += data.length;
      if (seen >= page.total || data.length === 0) return ids;
    }
    throw new Error(`/insights/fund-insights: more than ${MAX_PAGES} pages`);
  },
});
