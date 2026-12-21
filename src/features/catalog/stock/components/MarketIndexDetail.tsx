"use client";

import Image from "next/image";
import { useLocalizedRouter } from "@/i18n/navigation";
import { useMarketIndexPage } from "@/features/catalog/hooks/use-catalog";
import { StockMiniChart } from "./StockMiniChart";
import { MarketIndexDetailSkeleton } from "./StockCatalogSkeletons";
import {
  CatalogDetailBackHeader,
  CatalogDetailTextTabs,
  CATALOG_DETAIL_WIDTH,
  preserveTabStripScroll,
  useCatalogDetailScrollTop,
} from "@/features/catalog/components/ProductCatalogTabbedDetailLayout";
import {
  getIndexStockBatch,
  indexHref,
  INDEX_STOCK_PAGE_SIZE,
  type MarketIndexPage,
} from "@/features/catalog/stock/lib/stock-index-data";
import { stockProductHref } from "@/features/catalog/stock/lib/stock-product-detail-data";
import {
  HeroPercentPill,
  HERO_TREND_TEXT,
  navigateWithoutFlicker,
  StockDetailList,
} from "./stock-detail-list";
import { useT } from "@/i18n/I18nProvider";

const NARROW = CATALOG_DETAIL_WIDTH.narrow;

/** Same band as the sector drill-in, with the index's own quote and 30-day
 *  sparkline where the sector page puts a glyph — it is the card the user
 *  clicked, opened up. */
function IndexHeroBand({ page }: { page: MarketIndexPage }) {
  const { index, description } = page;
  const trend = index.trend;
  return (
    <div className="relative w-full overflow-hidden">
      <Image
        src="/products/stock/sector-hero-bg.png"
        alt=""
        fill
        className="pointer-events-none object-cover"
        sizes="100vw"
        priority
      />
      <div className="relative z-[1] mx-auto flex max-w-[996px] flex-wrap items-center gap-6 px-4 py-10 md:px-8 lg:px-0">
        <Image
          src={index.icon}
          alt=""
          width={64}
          height={64}
          className="relative size-16 shrink-0 rounded-full"
        />
        <div className="relative flex min-w-0 flex-1 flex-col gap-2">
          <p className="truncate text-2xl leading-9 font-bold text-neutral-900">{index.code}</p>
          {description && (
            <p className="text-base leading-[24px] text-neutral-600">{description}</p>
          )}
        </div>
        <div className="relative flex shrink-0 flex-col items-end gap-2">
          <div className="flex items-center gap-2 whitespace-nowrap">
            <span className="text-2xl leading-9 font-bold text-neutral-900">{index.price}</span>
            <span className="text-base leading-[24px]" style={{ color: HERO_TREND_TEXT[trend] }}>
              {index.changeAmount}
            </span>
            <HeroPercentPill trend={trend} percentBody={index.changePercent} />
          </div>
          <StockMiniChart
            series={index.series}
            trend={trend}
            width={220}
            height={48}
            className="h-12 w-[220px]"
          />
        </div>
      </div>
    </div>
  );
}

/** Market-index drill-in: the board's indices as tabs, the clicked one as the
 *  hero, its members as the list. Shares every part below the hero with
 *  `SetIndustrySectorDetail` — see `stock-detail-list.tsx`. */
export function MarketIndexDetail({ slug, onBack }: { slug: string; onBack: () => void }) {
  const t = useT();
  const router = useLocalizedRouter();
  const { data: page, isLoading } = useMarketIndexPage(slug);

  useCatalogDetailScrollTop([slug]);

  // Above the not-found branch, or every visit flashes "ไม่พบข้อมูล" first.
  // The whole page, tab strip included: picking another index is a navigation
  // to that index's own page, so every load here is a first load.
  if (isLoading) return <MarketIndexDetailSkeleton />;

  if (!page) {
    return (
      <div className="flex min-h-full w-full flex-1 flex-col bg-white">
        <CatalogDetailBackHeader
          title={t.stock.indexDetail.fallbackTitle}
          onBack={onBack}
          className="!pt-8"
        />
        <p className={`text-center text-sm text-neutral-500 ${NARROW}`}>{t.stock.notFound}</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-full w-full flex-1 flex-col bg-neutral-50">
      {/* The header and the strip are siblings of the page root rather than
          sharing a wrapper: a sticky element can't travel outside its parent's
          box, and a two-row wrapper is only as tall as the two rows. */}
      <div className="bg-white pb-2">
        <CatalogDetailBackHeader
          title={t.stock.indexDetail.boardTitle[page.market] ?? t.stock.indexDetail.fallbackTitle}
          onBack={onBack}
          className="!pt-8"
        />
      </div>
      <CatalogDetailTextTabs
        sticky
        items={page.indices.map((i) => ({
          id: i.code,
          label: i.code,
          icon: (
            <Image src={i.icon} alt="" width={20} height={20} className="size-5 rounded-full" />
          ),
        }))}
        activeId={page.index.code}
        onSelect={(code) => {
          if (code === page.index.code) return; // already there — nothing to swap
          // The strip is about to be torn down with the rest of the page; say
          // so, or it comes back at the default offset mid-click.
          preserveTabStripScroll();
          const target = page.indices.find((i) => i.code === code);
          if (!target) return;
          navigateWithoutFlicker(() => router.push(indexHref(target, page.market)));
        }}
        // Unlike the sector strip's 8–11 long names, a board has 5–6 short
        // index codes, so they stretch to fill the row without shrinking
        // below their own text — no scroll arrows needed either.
      />

      <IndexHeroBand page={page} />

      <StockDetailList
        resetKey={slug}
        initialStocks={page.stocks}
        loadBatch={(offset) => getIndexStockBatch(offset, INDEX_STOCK_PAGE_SIZE, page.market)}
        members={page.members}
        totalCount={page.totalCount}
        updatedAt={t.stock.latestUpdate(page.updatedAt)}
        onSelect={(row) => router.push(stockProductHref(row.symbol))}
      />
    </div>
  );
}
