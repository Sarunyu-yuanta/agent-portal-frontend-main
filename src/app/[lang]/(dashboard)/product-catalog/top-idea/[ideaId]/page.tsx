"use client";

import { use, useEffect } from "react";
import { useLocalizedRouter } from "@/i18n/navigation";
import { TopIdeaDetail } from "@/features/catalog/top-idea/components/TopIdeaDetail";
import { topIdeaIdFor } from "@/features/catalog/top-idea/lib/top-idea-data";
import type { StructuredProduct } from "@/features/catalog/structured-product/lib/structured-product-data";
import { useSectionBack } from "@/features/shell/hooks/use-section-back";

/**
 * One idea, routed by its id (`/top-idea/energy`). Links from before the id —
 * the sector's name, `/top-idea/Energy` or `/top-idea/Consumer%20Staples` — are
 * replaced with the id they now go by. Whether the idea exists is the API's
 * answer, read in `TopIdeaDetail`, not a fixed list of sectors.
 */
export default function TopIdeaDetailPage({ params }: { params: Promise<{ ideaId: string }> }) {
  const { ideaId: raw } = use(params);
  const router = useLocalizedRouter();
  const goBack = useSectionBack();
  const ideaId = decodeURIComponent(raw);
  const canonical = topIdeaIdFor(ideaId);
  const legacy = canonical !== "" && canonical !== ideaId;

  useEffect(() => {
    if (legacy) router.replace(`/product-catalog/top-idea/${canonical}`);
  }, [legacy, canonical, router]);

  if (legacy) return null;

  return (
    <TopIdeaDetail
      ideaId={ideaId}
      onBack={goBack}
      onProductSelect={(p: StructuredProduct) => router.push(`/product-catalog/product/${p.id}`)}
    />
  );
}
