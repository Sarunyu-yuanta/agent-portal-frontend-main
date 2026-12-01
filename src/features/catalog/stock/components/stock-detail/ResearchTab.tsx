"use client";

import { ArrowRightIcon, FileTextIcon } from "@phosphor-icons/react";
import { EmptyState } from "@/components/ui/empty-state";
import { StockTabBodySkeleton } from "@/features/catalog/stock/components/StockCatalogSkeletons";
import { useResearch } from "@/features/insights/hooks/use-insights";
import { RESEARCH_PDF_URL, reportsForSymbol } from "@/features/insights/lib/research-data";
import { useT } from "@/i18n/I18nProvider";
import { LocaleLink as Link } from "@/i18n/navigation";
import { withQuery } from "@/lib/query-state";
import { ROUTES } from "@/lib/routes";

/**
 * The stock's Research tab: the Insights research feed, narrowed to the
 * reports that cover this ticker. Each report is a card — category, date, title —
 * opening the report, plus a way through to the whole feed.
 */
export function StockResearchTab({ symbol }: { symbol: string }) {
  const t = useT();
  const r = t.stock.detail.research;
  const { data: feed, isLoading } = useResearch();

  if (isLoading) return <StockTabBodySkeleton />;
  const reports = feed ? reportsForSymbol(feed.reports, symbol) : [];
  const viewAll = withQuery(ROUTES.insights, "", { tab: "research" });

  return (
    <div className="flex flex-col gap-3 py-4">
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {reports.map((item) => (
            <a
              key={item.id}
              href={RESEARCH_PDF_URL}
              target="_blank"
              rel="noreferrer"
              className="group flex flex-col gap-3 rounded-xl border border-border bg-background p-4 transition-colors outline-none hover:border-[var(--border-brand)] hover:bg-[var(--bg-default-secondary)]! focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              <div className="flex items-start gap-3">
                <span className="text-primary-action flex size-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-default-secondary)]">
                  <FileTextIcon size={20} />
                </span>
                <div className="flex min-w-0 flex-col">
                  <span className="type-caption truncate font-semibold text-foreground">
                    {item.category}
                  </span>
                  <span className="type-caption text-muted-foreground">{item.date}</span>
                </div>
              </div>
              <p className="type-body-2 line-clamp-3 leading-snug font-semibold! text-foreground">
                {item.title}
              </p>
              <span className="type-caption text-primary-action mt-auto flex items-center gap-1 font-medium">
                {r.read}
                <ArrowRightIcon
                  size={14}
                  className="transition-transform group-hover:translate-x-0.5"
                />
              </span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
