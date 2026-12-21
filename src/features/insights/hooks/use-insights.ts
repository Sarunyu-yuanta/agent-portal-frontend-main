"use client";

import { useEndpoint } from "@/lib/api/endpoint";
import type { Resource } from "@/lib/api/resource";
import type { Analyst, HouseViewStrategy } from "@/types/research";
import type { ResearchFeed } from "@/features/insights/lib/research-data";
import { useLocale } from "@/i18n/I18nProvider";
import {
  analystsEndpoint,
  houseViewStrategiesEndpoint,
  insightArticleEndpoint,
  researchFeedEndpoint,
  type InsightArticle,
} from "@/features/insights/api/insights.api";

const NO_STRATEGIES: HouseViewStrategy[] = [];
const NO_ANALYSTS: Analyst[] = [];

export function useInsightStrategies(): Resource<HouseViewStrategy[]> {
  return useEndpoint(houseViewStrategiesEndpoint, [], { fallback: NO_STRATEGIES });
}

/** One article page. `undefined` once loaded means there is no such article. */
export function useInsightArticle(id: string): Resource<InsightArticle | undefined> {
  const lang = useLocale();
  return useEndpoint(insightArticleEndpoint, [id, lang], { fallback: undefined });
}

export function useAnalysts(): Resource<Analyst[]> {
  return useEndpoint(analystsEndpoint, [], { fallback: NO_ANALYSTS });
}

export function useResearch(): Resource<ResearchFeed | null> {
  return useEndpoint(researchFeedEndpoint, [], { fallback: null });
}
