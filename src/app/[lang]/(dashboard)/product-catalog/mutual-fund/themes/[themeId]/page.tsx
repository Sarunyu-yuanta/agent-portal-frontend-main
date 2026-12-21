"use client";

import { use } from "react";
import { useLocalizedRouter } from "@/i18n/navigation";
import { MutualFundThemeDetailPage } from "@/features/catalog/mutual-fund/components/MutualFundThemeDetailPage";
import { useFundTheme } from "@/features/catalog/hooks/use-catalog";
import { useSectionBack } from "@/features/shell/hooks/use-section-back";
import { CatalogNotFound } from "@/features/catalog/components/CatalogNotFound";
import { useT } from "@/i18n/I18nProvider";

export default function MutualFundThemeDetailRoute({
  params,
}: {
  params: Promise<{ themeId: string }>;
}) {
  const { themeId: rawThemeId } = use(params);
  const t = useT();
  const themeId = decodeURIComponent(rawThemeId);
  const router = useLocalizedRouter();
  const goBack = useSectionBack();
  // Whether the theme exists is the API's answer — never stand another theme in
  // for an unknown id. While it loads, the page draws its own skeleton.
  const { data: page, isLoading } = useFundTheme(themeId);

  if (!isLoading && !page) {
    return <CatalogNotFound message={t.fund.notFound.theme} onBack={goBack} />;
  }

  return (
    <MutualFundThemeDetailPage
      themeId={themeId}
      onBack={goBack}
      onFundSelect={(fundId) =>
        router.push(`/product-catalog/mutual-fund/${encodeURIComponent(fundId)}`)
      }
    />
  );
}
