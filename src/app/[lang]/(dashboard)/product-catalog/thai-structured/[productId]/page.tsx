"use client";

import { use, useEffect } from "react";
import { ThaiStructuredProductDetail } from "@/features/catalog/structured-product/components/ThaiStructuredProductDetail";
import { ThaiStructuredProductDetailSkeleton } from "@/features/catalog/components/ProductDetailSkeletons";
import { useThaiStructuredProduct } from "@/features/catalog/hooks/use-catalog";
import { findThaiStructuredByTheme } from "@/features/catalog/structured-product/lib/thai-structured-data";
import { useSectionBack } from "@/features/shell/hooks/use-section-back";
import { CatalogNotFound } from "@/features/catalog/components/CatalogNotFound";
import { useLocalizedRouter } from "@/i18n/navigation";
import { thaiStructuredPath } from "@/lib/routes";
import { useT } from "@/i18n/I18nProvider";
import { useRememberPageTitle } from "@/features/shell/lib/page-titles";

/** Loading lives with the lookup — see the note in `product/[id]/page.tsx`. */
export default function ThaiStructuredProductDetailPage({
  params,
}: {
  params: Promise<{ productId: string }>;
}) {
  const t = useT();
  const router = useLocalizedRouter();
  const productId = decodeURIComponent(use(params).productId);
  const { data: product, isLoading } = useThaiStructuredProduct(productId);
  // Called unconditionally — the early returns below must not skip a hook.
  const goBack = useSectionBack();
  // The breadcrumb names this page from its own data (http mode).
  useRememberPageTitle(
    product ? [product.bbg1, product.bbg2, product.bbg3].filter(Boolean).join(" - ") : undefined,
  );
  // The route used to be keyed by the theme (`/thai-structured/Big%20Data`);
  // a link saved from then still finds its note, at the new address.
  const legacy = !isLoading && !product ? findThaiStructuredByTheme(productId) : null;
  useEffect(() => {
    if (legacy) router.replace(thaiStructuredPath(legacy.productId));
  }, [legacy, router]);

  if (isLoading || legacy) {
    return <ThaiStructuredProductDetailSkeleton />;
  }

  if (!product) {
    return <CatalogNotFound message={t.states.notFoundProduct} onBack={goBack} />;
  }

  return <ThaiStructuredProductDetail product={product} onBack={goBack} />;
}
