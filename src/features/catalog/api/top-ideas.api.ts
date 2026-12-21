/**
 * Top Idea and Investment Solution — `GET /catalog/top-ideas`, `/{ideaId}`,
 * `/catalog/investment-solutions`, `/{solutionId}` in http mode, the catalogue
 * fixtures in mock mode.
 *
 * The BFF passes the backend's idea and package through and adds the products
 * behind them (`TopIdeaView` / `InvestmentSolutionView`); this module writes
 * them the way the cards print the fixtures ("30.5%", "12%-15%", "12 เดือน",
 * "10 Sep 2026 - 09:00"). How a package is drawn — gradients, hero image
 * placement, whether the hero shows the coupon — is the portal's own
 * (`solutionPresentation`), not the catalogue's.
 */

import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { ApiError } from "@/lib/api/errors";
import { apiFetch } from "@/lib/api/http";
import th from "@/i18n/dictionaries/th";
import en from "@/i18n/dictionaries/en";
import type { Locale } from "@/i18n/config";
import {
  INVESTMENT_SOLUTION_DETAIL_PRODUCTS,
  TOP_IDEA_DETAIL_PRODUCTS,
  type StructuredProduct,
} from "@/features/catalog/structured-product/lib/structured-product-data";
import {
  ALL_TOP_IDEAS,
  TOP_IDEAS,
  findTopIdea,
  type TopIdea,
} from "@/features/catalog/top-idea/lib/top-idea-data";
import {
  INVESTMENT_SOLUTIONS,
  getInvestmentSolution,
  solutionPresentation,
  type InvestmentSolution,
} from "@/features/catalog/robo-advisory/lib/investment-solution-data";
import { catalogStamp, productSchema, toStructuredProduct } from "./structured-products.api";

// ── Schema (Upstream `TopIdea` / `InvestmentSolution`, BFF views) ────────────

const topIdeaSchema = z.object({
  ideaId: z.string(),
  sector: z.string(),
  theme: z.string(),
  subtitle: z.string().nullish(),
  imageUrl: z.string().nullish(),
  maxCouponPa: z.number(),
  productIds: z.array(z.string()),
  updatedAt: z.string(),
});

const solutionSchema = z.object({
  solutionId: z.string(),
  name: z.string(),
  description: z.string(),
  heroImageUrl: z.string().nullish(),
  couponRange: z.object({ min: z.number(), max: z.number() }).nullish(),
  tenorMonths: z.number().nullish(),
  productIds: z.array(z.string()),
  updatedAt: z.string(),
});

const topIdeaViewSchema = z.object({
  idea: topIdeaSchema,
  products: z.array(productSchema),
  unavailable: z.array(z.string()),
});

const solutionViewSchema = z.object({
  solution: solutionSchema,
  products: z.array(productSchema),
  unavailable: z.array(z.string()),
});

type ApiTopIdea = z.infer<typeof topIdeaSchema>;
type ApiSolution = z.infer<typeof solutionSchema>;

// ── Writing it the way the fixtures read ─────────────────────────────────────

const DICTIONARY = { th, en } as const;

/** 30.5 → "30.5%" (the fixture's "Up to" figure has no fixed decimals). */
const pct = (value: number) => `${value}%`;

const stamp = (iso: string) => ({ long: catalogStamp(iso, "long"), short: catalogStamp(iso) });

export function toTopIdea(idea: ApiTopIdea): TopIdea {
  return {
    id: idea.ideaId,
    sector: idea.sector,
    theme: idea.theme,
    subtitle: idea.subtitle ?? "",
    maxCoupon: pct(idea.maxCouponPa),
    imageUrl: idea.imageUrl ?? null,
    updatedAt: stamp(idea.updatedAt),
  };
}

export function toInvestmentSolution(s: ApiSolution, lang: Locale): InvestmentSolution {
  const { heroImage, showCoupon, ...banner } = solutionPresentation(s.solutionId);
  const range = s.couponRange ? `${pct(s.couponRange.min)}-${pct(s.couponRange.max)}` : "";
  return {
    id: s.solutionId,
    name: s.name,
    desc: s.description,
    couponRange: range,
    tenor:
      s.tenorMonths == null ? "-" : DICTIONARY[lang].products.structured.tenorMonths(s.tenorMonths),
    ...banner,
    heroImage: s.heroImageUrl ?? heroImage,
    // The portal decides which heroes print the range; none without one.
    showCoupon: showCoupon && range !== "",
    updatedAt: stamp(s.updatedAt),
  };
}

/** `null` for a 404 — the caller shows not-found. */
async function orNull<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

// ── Top Idea ─────────────────────────────────────────────────────────────────

/** An idea's page: the idea and the products behind it, in its order. */
export type TopIdeaPage = { idea: TopIdea; products: StructuredProduct[] };

/**
 * The catalogue's home strip or the "all Top Ideas" grid. The mock repeats
 * sectors to fill both; the backend lists each idea once, for both.
 */
export const topIdeasEndpoint = defineEndpoint("top-ideas", {
  mock: (shelf: "home" | "all"): TopIdea[] => (shelf === "home" ? TOP_IDEAS : ALL_TOP_IDEAS),
  http: async (signal, _shelf: "home" | "all") =>
    (
      await apiFetch("/catalog/top-ideas", {
        schema: z.object({ data: z.array(topIdeaSchema) }),
        signal,
      })
    ).data.map(toTopIdea),
});

export const topIdeaEndpoint = defineEndpoint("top-idea", {
  mock: (ideaId: string, _lang: Locale): TopIdeaPage | null => {
    const idea = findTopIdea(ideaId);
    // One shared product list in the fixtures, for every idea.
    return idea ? { idea, products: TOP_IDEA_DETAIL_PRODUCTS } : null;
  },
  http: async (signal, ideaId: string, lang: Locale): Promise<TopIdeaPage | null> => {
    const view = await orNull(
      apiFetch(`/catalog/top-ideas/${encodeURIComponent(ideaId)}`, {
        schema: topIdeaViewSchema,
        signal,
      }),
    );
    return view
      ? {
          idea: toTopIdea(view.idea),
          products: view.products.map((p) => toStructuredProduct(p, lang)),
        }
      : null;
  },
});

// ── Investment Solution ──────────────────────────────────────────────────────

/** A package's page: the package and its products, in its order. */
export type InvestmentSolutionPage = {
  solution: InvestmentSolution;
  products: StructuredProduct[];
};

/** The catalogue home's package cards. */
export const investmentSolutionsEndpoint = defineEndpoint("investment-solutions", {
  mock: (_lang: Locale): InvestmentSolution[] => INVESTMENT_SOLUTIONS,
  http: async (signal, lang: Locale) =>
    (
      await apiFetch("/catalog/investment-solutions", {
        schema: z.object({ data: z.array(solutionSchema) }),
        signal,
      })
    ).data.map((s) => toInvestmentSolution(s, lang)),
});

export const investmentSolutionEndpoint = defineEndpoint("investment-solution", {
  mock: (id: string, _lang: Locale): InvestmentSolutionPage | null => {
    const solution = getInvestmentSolution(id);
    return solution ? { solution, products: INVESTMENT_SOLUTION_DETAIL_PRODUCTS } : null;
  },
  http: async (signal, id: string, lang: Locale): Promise<InvestmentSolutionPage | null> => {
    const view = await orNull(
      apiFetch(`/catalog/investment-solutions/${encodeURIComponent(id)}`, {
        schema: solutionViewSchema,
        signal,
      }),
    );
    return view
      ? {
          solution: toInvestmentSolution(view.solution, lang),
          products: view.products.map((p) => toStructuredProduct(p, lang)),
        }
      : null;
  },
});
