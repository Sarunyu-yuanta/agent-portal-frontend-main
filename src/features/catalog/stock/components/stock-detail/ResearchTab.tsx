"use client";

import { useState } from "react";
import Image from "next/image";
import { ArrowRightIcon, BookmarkSimpleIcon, FileTextIcon } from "@phosphor-icons/react";
import { EmptyState } from "@/components/ui/empty-state";
import { StockTabBodySkeleton } from "@/features/catalog/stock/components/StockCatalogSkeletons";
import { CARD_SHADOW, CARD_SHADOW_HOVER } from "@/features/catalog/stock/components/stock-ui";
import { useResearch } from "@/features/insights/hooks/use-insights";
import {
  RESEARCH_PDF_URL,
  reportsForSymbol,
  researchDate,
} from "@/features/insights/lib/research-data";
import { formatDate } from "@/i18n/format";
import { useLocale, useT } from "@/i18n/I18nProvider";
import { LocaleLink as Link } from "@/i18n/navigation";
import { withQuery } from "@/lib/query-state";
import { ROUTES } from "@/lib/routes";

/** Every report shares the Figma card's cover until reports carry their own. */
const REPORT_THUMBNAIL = "/products/stock/research/report-thumbnail.png";

/**
 * The stock's Research tab: the Insights research feed, narrowed to the
 * reports that cover this ticker, as the Figma "Research Card" (3.07 Research
 * — Analysis): title and cover on top, category, date and a bookmark below.
 *
 * The bookmark is held for this visit only — there's no saved-reports store to
 * write it to yet.
 */
export function StockResearchTab({ symbol }: { symbol: string }) {
  const t = useT();
  const locale = useLocale();
  const r = t.stock.detail.research;
  const { data: feed, isLoading } = useResearch();
  const [saved, setSaved] = useState<ReadonlySet<string>>(() => new Set());

  if (isLoading) return <StockTabBodySkeleton />;
  const reports = feed ? reportsForSymbol(feed.reports, symbol) : [];
  const viewAll = withQuery(ROUTES.insights, "", { tab: "research" });

  const toggleSaved = (id: string) =>
    setSaved((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="flex flex-col gap-4 py-4">
      <div className="flex items-center justify-between gap-2">
        <p className="type-subtitle-2 font-bold text-foreground">{r.title(symbol)}</p>
        <Link
          href={viewAll}
          className="type-caption text-primary-action flex shrink-0 items-center gap-1 font-medium hover:underline"
        >
          {r.viewAll}
          <ArrowRightIcon size={14} />
        </Link>
      </div>
      {reports.length === 0 ? (
        <EmptyState
          size="compact"
          icon={<FileTextIcon size={32} className="text-[var(--text-default-placeholder)]" />}
          title={r.emptyTitle(symbol)}
          body={r.emptyBody}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-x-6">
          {reports.map((item) => {
            const isSaved = saved.has(item.id);
            return (
              // The whole card opens the report (the title link's overlay);
              // the bookmark sits above that overlay as its own button.
              <article
                key={item.id}
                className={`group relative flex flex-col gap-2 rounded-lg bg-white px-4 py-3 transition-shadow focus-within:ring-2 focus-within:ring-brand-600 ${CARD_SHADOW} ${CARD_SHADOW_HOVER}`}
              >
                <div className="flex items-start gap-3">
                  <a
                    href={item.pdfHref ?? RESEARCH_PDF_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="type-subtitle-1 line-clamp-3 min-w-0 flex-1 font-bold! text-black/85 outline-none group-hover:text-[var(--text-brand-primary)] after:absolute after:inset-0 after:content-['']"
                  >
                    {item.title}
                  </a>
                  <Image
                    src={REPORT_THUMBNAIL}
                    alt=""
                    width={72}
                    height={72}
                    className="size-[72px] shrink-0 rounded-lg object-cover"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="type-caption flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-black/85">{item.category}</span>
                    <span className="text-black/40">
                      {formatDate(locale, researchDate(item), "long")}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleSaved(item.id)}
                    aria-pressed={isSaved}
                    aria-label={isSaved ? r.unbookmark : r.bookmark}
                    className="relative z-10 flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-[var(--text-brand-primary)] transition-colors hover:bg-[var(--bg-default-secondary)]!"
                  >
                    <BookmarkSimpleIcon size={24} weight={isSaved ? "fill" : "regular"} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
