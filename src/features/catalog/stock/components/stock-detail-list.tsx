"use client";

/**
 * The parts a Stock drill-in page is built from, shared by the two that exist:
 * the industry-sector page (`SetIndustrySectorDetail`) and the market-index one
 * (`MarketIndexDetail`). Both are the same page with a different hero — a tab
 * strip, a hero band, then "N Lists" over an infinitely scrolling grid of
 * instruments — so the list half lives here rather than being copied.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  CaretDownIcon,
  CircleNotchIcon,
  SquaresFourIcon,
  TrendDownIcon,
  TrendUpIcon,
} from "@phosphor-icons/react";
import { Popover } from "@sarunyu/system-one";
import { useInfiniteQuery } from "@tanstack/react-query";
import {
  fetchMemberPage,
  type MemberPage,
  type MemberSort,
  type MemberSource,
} from "@/features/catalog/api/markets.api";
import { StockLargeAssetCard } from "./StockLargeAssetCard";
import { CATALOG_DETAIL_WIDTH } from "@/features/catalog/components/ProductCatalogTabbedDetailLayout";
import type { StockRow, Trend } from "@/features/catalog/stock/lib/stock-data";
import { StockSectionEmpty, TREND_PILL_BG } from "./stock-ui";
import { useT } from "@/i18n/I18nProvider";

const NARROW = CATALOG_DETAIL_WIDTH.narrow;

/** Local on purpose — the hero band's neutral is lighter than the Stock tab's
 *  `TREND_TEXT` (#4a5565 there vs #6a7282 here), so these must not be merged.
 *  `TREND_PILL_BG` is identical, hence shared from `stock-ui`. */
export const HERO_TREND_TEXT: Record<Trend, string> = {
  up: "#008236",
  down: "#c10007",
  flat: "#6a7282",
};

export function HeroPercentPill({ trend, percentBody }: { trend: Trend; percentBody: string }) {
  if (trend === "flat") return null;
  const sign = trend === "up" ? "+" : "-";
  const body = percentBody.replace(/^[+-]/, "");
  return (
    <span
      className="inline-flex items-center rounded px-1.5 py-0.5 text-sm leading-[24px]"
      style={{ backgroundColor: TREND_PILL_BG[trend], color: HERO_TREND_TEXT[trend] }}
    >
      <span>{sign}</span>
      <span>{body}</span>
    </span>
  );
}

/** Figma node 21182:54066 — the list's sort control. Icons double as the
 *  trigger's leading glyph, so a closed dropdown still says how the list is
 *  ordered without reading the label. */
const SORT_OPTIONS = [
  { id: "all", Icon: SquaresFourIcon },
  { id: "gain", Icon: TrendUpIcon },
  { id: "loss", Icon: TrendDownIcon },
] as const;

type SortId = (typeof SORT_OPTIONS)[number]["id"];

/** `changePercent` carries its own sign ("+0.61%", "-20.00%", "0.00"), so the
 *  string parses straight to a comparable number — `trend` is a second reading
 *  of the same fact and sorting by it would only lose the magnitude. */
function percentValue(changePercent: string): number {
  const n = Number.parseFloat(changePercent.replace(/[^0-9.+-]/g, ""));
  return Number.isNaN(n) ? 0 : n;
}

function SortDropdown({ value, onChange }: { value: SortId; onChange: (id: SortId) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const selected = SORT_OPTIONS.find((o) => o.id === value) ?? SORT_OPTIONS[0];
  const SelectedIcon = selected.Icon;
  const selectedLabel = t.stock.detailList.sort[selected.id];

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      align="end"
      sideOffset={8}
      // `p-2` over the bubble's own padding: Figma pads the panel by 8px and
      // lets each row run full width, so a row's selected fill and hover reach
      // the panel's inner edges.
      className="p-2"
      contentStyle={{ width: 200 }}
      content={
        <div className="flex flex-col">
          {SORT_OPTIONS.map(({ id, Icon }) => {
            const active = id === value;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  onChange(id);
                  setOpen(false);
                }}
                className={`flex h-12 w-full shrink-0 cursor-pointer items-center gap-2 px-4 py-3 text-left transition-colors ${
                  active ? "bg-[#eff6ff]" : "hover:bg-black/[0.02]"
                }`}
              >
                <Icon size={24} className="shrink-0 text-neutral-600" />
                <span className="min-w-0 flex-1 truncate text-sm leading-[24px] text-neutral-900">
                  {t.stock.detailList.sort[id]}
                </span>
              </button>
            );
          })}
        </div>
      }
    >
      <button
        type="button"
        aria-label={t.stock.detailList.sortAria(selectedLabel)}
        className="flex w-[136px] shrink-0 cursor-pointer items-center justify-center gap-1 rounded-lg border border-black/10 bg-white p-2 transition-colors hover:bg-black/[0.02]"
      >
        <SelectedIcon size={20} className="shrink-0 text-neutral-600" />
        <span className="min-w-0 flex-1 truncate text-left text-sm leading-[24px] font-semibold text-neutral-600">
          {selectedLabel}
        </span>
        <CaretDownIcon
          size={16}
          className={`shrink-0 text-neutral-600 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
    </Popover>
  );
}

/**
 * Resolves once `target` next has a child added or removed — i.e. once
 * Next's router has actually swapped in the new page's DOM, however long
 * that takes. `router.push()` returns `void` and completes on a later tick
 * (App Router remounts the whole dynamic-segment subtree — confirmed here:
 * Resources → Financials swaps `<main>`'s child node outright), so a fixed
 * delay would either fire before the real swap (capturing a no-op "after"
 * snapshot, which is what shipped first and still flickered) or add a
 * needless wait; watching for the mutation itself is exact either way.
 */
// No `requestAnimationFrame` wait after the mutation fires, on purpose —
// measured it adding ~700ms: the browser appears to withhold rAF's
// next-paint callback while a view-transition update callback is still
// pending, so awaiting rAF from inside that callback stalls on itself. The
// mutation firing is itself proof React already committed the new DOM.
function waitForDomSwap(target: Element): Promise<void> {
  return new Promise((resolve) => {
    const observer = new MutationObserver(() => {
      observer.disconnect();
      resolve();
    });
    observer.observe(target, { childList: true, subtree: true });
  });
}

/**
 * Next's App Router remounts a dynamic-segment page's whole subtree on every
 * param change, so switching tabs always tears down and rebuilds the page's
 * DOM rather than just re-rendering it. React's `<ViewTransition>`
 * (the documented fix, `node_modules/next/dist/docs/01-app/02-guides/view-
 * transitions.md`) isn't available in this project's React build, so this
 * calls the browser's native View Transitions API directly instead — same
 * effect (crossfade instead of a hard swap), feature-detected so it's a
 * no-op, not a crash, wherever the API is missing (older Safari/Firefox).
 */
export function navigateWithoutFlicker(run: () => void) {
  if (typeof document === "undefined" || !("startViewTransition" in document)) {
    run();
    return;
  }
  const target = document.querySelector("main") ?? document.body;
  document.startViewTransition(async () => {
    // Races a timeout too — e.g. re-clicking the already-active tab pushes
    // the same href, which Next no-ops, so no mutation would ever arrive to
    // resolve `waitForDomSwap` on its own.
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, 800));
    const swapped = waitForDomSwap(target);
    run();
    await Promise.race([swapped, timeout]);
  });
}

function useInfiniteStockRows(
  resetKey: string,
  initial: StockRow[],
  loadBatch: (offset: number) => StockRow[],
): { rows: StockRow[]; isLoadingMore: boolean; sentinelRef: RefObject<HTMLDivElement | null> } {
  const [rows, setRows] = useState(initial);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [prevKey, setPrevKey] = useState(resetKey);
  if (prevKey !== resetKey) {
    setPrevKey(resetKey);
    setRows(initial);
    setIsLoadingMore(false);
  }

  // Held in a ref so a caller passing an inline closure doesn't re-create
  // `loadMore` and restart the observer on every render. Only ever read from a
  // scroll-driven timeout, long after this commit's effects have run.
  const loadBatchRef = useRef(loadBatch);
  useEffect(() => {
    loadBatchRef.current = loadBatch;
  });

  const loadingRef = useRef(false);
  const loadMore = useCallback(() => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setIsLoadingMore(true);
    window.setTimeout(() => {
      setRows((current) => [...current, ...loadBatchRef.current(current.length)]);
      setIsLoadingMore(false);
      loadingRef.current = false;
    }, 800);
  }, []);

  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || isLoadingMore) return;
    const root = document.querySelector("main");
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) loadMore();
      },
      { root },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [loadMore, rows.length, isLoadingMore]);

  return { rows, isLoadingMore, sentinelRef };
}

const SERVER_SORT: Record<SortId, MemberSort> = {
  all: "symbol",
  gain: "-changePct",
  loss: "changePct",
};

/**
 * http mode: members come from the backend a page at a time, in the order the
 * sort asks it for (the dropdown re-reads the list rather than sorting what is
 * loaded). The page's first members arrive with the page itself, so "All"
 * starts from them.
 */
function useServerStockRows(
  initial: StockRow[],
  source: MemberSource | undefined,
  sort: SortId,
): { rows: StockRow[]; isLoadingMore: boolean; sentinelRef: RefObject<HTMLDivElement | null> } {
  const serverSort = SERVER_SORT[sort];
  const query = useInfiniteQuery({
    queryKey: ["stock-members", source?.kind, source?.id, serverSort],
    queryFn: ({ pageParam, signal }) => fetchMemberPage(source!, serverSort, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last: MemberPage) => last.nextCursor,
    initialData:
      source && sort === "all"
        ? { pages: [{ rows: initial, nextCursor: source.nextCursor }], pageParams: [null] }
        : undefined,
    // The list is read as it is scrolled; the page's hero is what polls.
    staleTime: Infinity,
    enabled: !!source,
  });
  const rows = useMemo(() => query.data?.pages.flatMap((p) => p.rows) ?? [], [query.data]);
  const isLoadingMore = !!source && (query.isPending || query.isFetchingNextPage);
  const { hasNextPage, isFetchNextPageError, fetchNextPage } = query;

  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    // A failed page is not retried by scrolling, or it would loop.
    if (!el || isLoadingMore || !hasNextPage || isFetchNextPageError) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void fetchNextPage();
      },
      { root: document.querySelector("main") },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [fetchNextPage, hasNextPage, isFetchNextPageError, isLoadingMore, rows.length]);

  return { rows, isLoadingMore, sentinelRef };
}

/**
 * "N Lists" header, sort control, and the instrument grid that pages itself in
 * as the user scrolls — the lower half of every Stock drill-in page.
 */
export function StockDetailList({
  resetKey,
  initialStocks,
  loadBatch,
  members,
  totalCount,
  updatedAt,
  onSelect,
}: {
  /** Changing this discards the paged-in rows — the page is showing a different
   *  sector / index now, so the old tail doesn't belong to it. */
  resetKey: string;
  initialStocks: StockRow[];
  loadBatch: (offset: number) => StockRow[];
  /** http mode: where further members come from (the backend sorts them). */
  members?: MemberSource;
  totalCount: number;
  updatedAt: string;
  onSelect: (row: StockRow) => void;
}) {
  const t = useT();
  const [sort, setSort] = useState<SortId>("all");
  const fixture = useInfiniteStockRows(resetKey, initialStocks, loadBatch);
  const server = useServerStockRows(initialStocks, members, sort);
  const { rows, isLoadingMore, sentinelRef } = members ? server : fixture;
  /** Sorted for display only — `rows` keeps its load order, so paging in the
   *  next batch appends where the feed put it rather than where a sort left off. */
  const sortedStocks = useMemo(() => {
    if (sort === "all" || members) return rows;
    const direction = sort === "gain" ? -1 : 1;
    return [...rows].sort(
      (a, b) => direction * (percentValue(a.changePercent) - percentValue(b.changePercent)),
    );
  }, [rows, sort, members]);
  const isEmpty = rows.length === 0 && !isLoadingMore;

  return (
    <div className="w-full flex-1 pb-16">
      <div className={`flex flex-col gap-6 pt-4 ${NARROW}`}>
        <div className="flex w-full flex-col gap-3">
          <div className="flex w-full items-center gap-2 border-b border-black/10 px-3 py-3">
            <p className="min-w-0 flex-1 text-base leading-[24px] text-neutral-600">
              {t.stock.detailList.count(isEmpty ? 0 : totalCount)}
            </p>
            <SortDropdown value={sort} onChange={setSort} />
          </div>
          <p className="w-full px-3 text-xs leading-[20px] text-neutral-500">{updatedAt}</p>
        </div>
        {isEmpty ? (
          // Nothing to page in either — no sentinel, or it would "load more" forever.
          <StockSectionEmpty title={t.stock.empty.list} />
        ) : (
          <>
            <div className="grid w-full grid-cols-1 gap-x-4 gap-y-6 lg:grid-cols-2">
              {sortedStocks.map((row, index) => (
                <div key={`${row.symbol}-${index}`} className="min-w-0">
                  <StockLargeAssetCard
                    symbol={row.symbol}
                    subtitle={row.name}
                    price={row.price}
                    changeAmount={row.changeAmount}
                    changePercent={row.changePercent}
                    trend={row.trend}
                    series={row.series}
                    figmaSectorAmountColors
                    onSelect={() => onSelect(row)}
                  />
                </div>
              ))}
            </div>
            {isLoadingMore ? (
              <div className="flex w-full items-center justify-center gap-1 px-3 py-2.5">
                <CircleNotchIcon size={20} className="animate-spin text-neutral-500" />
                <span className="text-sm leading-[24px] font-bold text-neutral-500">
                  {t.stock.detailList.loadingMore}
                </span>
              </div>
            ) : (
              <div ref={sentinelRef} aria-hidden className="h-px w-full" />
            )}
          </>
        )}
      </div>
    </div>
  );
}
