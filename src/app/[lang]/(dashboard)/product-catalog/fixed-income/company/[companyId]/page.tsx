"use client";

import { use } from "react";
import { useLocalizedRouter } from "@/i18n/navigation";
import { FixedIncomeCompanyDetail } from "@/features/catalog/fixed-income/components/FixedIncomeCompanyDetail";
import { FixedIncomeCompanyDetailSkeleton } from "@/features/catalog/components/ProductDetailSkeletons";
import type { FixedIncomeBond } from "@/features/catalog/fixed-income/lib/fixed-income-data";
import { useFixedIncomeCompanyDetail } from "@/features/catalog/hooks/use-catalog";
import { useSectionBack } from "@/features/shell/hooks/use-section-back";
import { CatalogNotFound } from "@/features/catalog/components/CatalogNotFound";
import { useT } from "@/i18n/I18nProvider";
import { useRememberPageTitle } from "@/features/shell/lib/page-titles";

/**
 * Loading lives with the lookup — see the note in `product/[id]/page.tsx`.
 * Loading is checked before not-found, so a slow fetch never flashes it.
 */
export default function FixedIncomeCompanyDetailPage({
  params,
}: {
  params: Promise<{ companyId: string }>;
}) {
  const t = useT();
  const { companyId } = use(params);
  const router = useLocalizedRouter();
  const { data: detail, isLoading } = useFixedIncomeCompanyDetail(decodeURIComponent(companyId));
  // Called unconditionally — the early returns below must not skip a hook.
  const goBack = useSectionBack();
  // The breadcrumb names this page from its own data (http mode).
  useRememberPageTitle(detail.company?.fullName);

  if (isLoading) {
    return <FixedIncomeCompanyDetailSkeleton hasSecondary={detail.secondaryBonds.length > 0} />;
  }

  if (!detail.company) {
    return <CatalogNotFound message={t.products.notFound.company} onBack={goBack} />;
  }

  return (
    <FixedIncomeCompanyDetail
      company={detail.company}
      primaryBonds={detail.primaryBonds}
      secondaryBonds={detail.secondaryBonds}
      onBack={goBack}
      onBondSelect={(bond: FixedIncomeBond) =>
        router.push(`/product-catalog/fixed-income/bond/${bond.id}`)
      }
    />
  );
}
