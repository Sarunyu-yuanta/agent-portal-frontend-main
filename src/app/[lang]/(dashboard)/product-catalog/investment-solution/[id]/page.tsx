"use client";

import { use } from "react";
import { useLocalizedRouter } from "@/i18n/navigation";
import { InvestmentSolutionDetail } from "@/features/catalog/robo-advisory/components/InvestmentSolutionDetail";
import { InvestmentSolutionDetailSkeleton } from "@/features/catalog/components/ProductDetailSkeletons";
import { CatalogNotFound } from "@/features/catalog/components/CatalogNotFound";
import type { StructuredProduct } from "@/features/catalog/structured-product/lib/structured-product-data";
import { useInvestmentSolution } from "@/features/catalog/hooks/use-catalog";
import { useSectionBack } from "@/features/shell/hooks/use-section-back";
import { useT } from "@/i18n/I18nProvider";
import { useRememberPageTitle } from "@/features/shell/lib/page-titles";

/**
 * Loading lives with the lookup — see the note in `product/[id]/page.tsx`.
 * Loading is checked before not-found, so a slow fetch never flashes it.
 */
export default function InvestmentSolutionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const t = useT();
  const { id } = use(params);
  const router = useLocalizedRouter();
  const { data: page, isLoading } = useInvestmentSolution(id);
  const goBack = useSectionBack();
  // The breadcrumb names this page from its own data (http mode).
  useRememberPageTitle(page?.solution.name);

  if (isLoading) {
    return <InvestmentSolutionDetailSkeleton />;
  }
  if (!page) {
    return <CatalogNotFound message={t.products.notFound.investmentSolution} onBack={goBack} />;
  }

  return (
    <InvestmentSolutionDetail
      solution={page.solution}
      products={page.products}
      onBack={goBack}
      onProductSelect={(p: StructuredProduct) => router.push(`/product-catalog/product/${p.id}`)}
    />
  );
}
