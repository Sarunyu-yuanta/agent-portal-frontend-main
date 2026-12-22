"use client";

import { useEffect, useState } from "react";
import { Button, useIsMobile } from "@sarunyu/system-one";
import { ArrowLeftIcon } from "@phosphor-icons/react";
import { MutualFundListCardMobile } from "./MutualFundCard";
import {
  THEME_HERO_COLOR,
  THEME_ICON_COMPONENTS,
  ThemeHeroGraphic,
} from "./MutualFundThemesSection";
import { MutualFundLegendBottomSheet, MutualFundLegendModal } from "./MutualFundLegendSheet";

import { MobilePeriodTabs, MutualFundTagLegend } from "./mutual-fund-ui";
import { MutualFundTabbedListMobileBodySkeleton } from "./MutualFundListPageSkeletons";
import { TabsSkeleton } from "@/components/ui/skeleton";
import {
  filterFundsByTag,
  fundHasHighlightTag,
  fundHasViewTag,
  MUTUAL_FUND_THEME_IDS,
  getThemeDescription,
  getThemeHeroTitle,
  type MobilePerformancePeriod,
  type MutualFund,
  type MutualFundTheme,
  type MutualFundThemeId,
  sortByPeriodReturn,
} from "@/features/catalog/mutual-fund/lib/mutual-fund-data";
import { useT } from "@/i18n/I18nProvider";

function MobileThemeTabs({
  themes,
  activeId,
  onSelect,
}: {
  themes: MutualFundTheme[];
  activeId: MutualFundThemeId;
  onSelect: (id: MutualFundThemeId) => void;
}) {
  return (
    <div className="w-full overflow-x-auto">
      <div className="flex w-max min-w-full">
        {themes.map((theme) => {
          const themeId = theme.id;
          const active = themeId === activeId;
          return (
            <button
              key={themeId}
              type="button"
              onClick={() => onSelect(themeId)}
              className={`flex min-w-[80px] shrink-0 items-center justify-center border-b-[1.5px] px-3 py-2.5 text-sm leading-[24px] font-bold whitespace-nowrap ${
                active ? "border-brand-600 text-brand-600" : "border-black/10 text-neutral-500"
              }`}
            >
              {theme.title}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function MobileThemeHero({
  themeId,
  theme,
  asOf,
}: {
  themeId: MutualFundThemeId;
  theme: MutualFundTheme;
  asOf: string;
}) {
  const t = useT();
  // Falls back to no icon for a key the app doesn't know, rather than crashing.
  const Icon = THEME_ICON_COMPONENTS[theme.icon];

  return (
    <div className="relative w-full overflow-hidden">
      <div
        className="relative flex h-[126px] w-full shrink-0 items-center gap-2.5 overflow-visible px-6 pt-2.5 pb-2.5"
        style={{ backgroundColor: THEME_HERO_COLOR.glow }}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex items-center gap-1">
            {Icon && <Icon size={20} weight="fill" style={{ color: THEME_HERO_COLOR.title }} />}
            <p
              className="min-w-0 flex-1 truncate text-xl leading-[34px] font-bold"
              style={{ color: THEME_HERO_COLOR.title }}
            >
              {theme.heroTitle ?? getThemeHeroTitle(themeId)}
            </p>
          </div>
          <p className="text-sm leading-[24px] font-normal text-neutral-600">
            {theme.description ?? getThemeDescription(themeId)}
          </p>
          <p className="text-micro leading-[18px] font-normal text-neutral-500">
            {t.fund.list.asOf(asOf)}
          </p>
        </div>
        <ThemeHeroGraphic themeId={themeId} />
      </div>
    </div>
  );
}

/** Figma 39839:525396 — mobile "ธีมกองทุนเด่น" theme detail page. */
export function MutualFundThemeDetailMobile({
  themeId,
  theme,
  themes,
  funds,
  asOf,
  isLoading = false,
  isPageLoading = false,
  onThemeChange,
  onBack,
  onFundSelect,
}: {
  themeId: MutualFundThemeId;
  /** The active theme, read by the page through `useMutualFundTheme`; `null` until it loads. */
  theme: MutualFundTheme | null;
  /** Every theme, for the tabs. */
  themes: MutualFundTheme[];
  /** The active theme's funds. */
  funds: MutualFund[];
  /** The list's "as of" date. */
  asOf: string;
  /** While the active theme loads, the back header and theme tabs stay live; everything below is skeleton. */
  isLoading?: boolean;
  /** First load of the page (fund universe): the theme tabs are skeleton too. */
  isPageLoading?: boolean;
  onThemeChange: (themeId: MutualFundThemeId) => void;
  onBack: () => void;
  onFundSelect?: (fundId: string) => void;
}) {
  const t = useT();
  const [period, setPeriod] = useState<MobilePerformancePeriod>("1M");
  const [legendOpen, setLegendOpen] = useState(false);
  const [viewActive, setViewActive] = useState(false);
  const [highlightActive, setHighlightActive] = useState(false);
  const isPhone = useIsMobile();

  useEffect(() => {
    const main = document.querySelector("main");
    if (main) {
      main.scrollTop = 0;
    } else {
      window.scrollTo(0, 0);
    }
  }, [themeId]);

  const bothOrNeitherTag = viewActive === highlightActive;
  const showViewTag = bothOrNeitherTag || viewActive;
  const showHighlightTag = bothOrNeitherTag || highlightActive;
  // Ordered by the period tab's return, best first; the cards show that return.
  const tagFunds = sortByPeriodReturn(filterFundsByTag(funds, viewActive, highlightActive), period);
  const listCountLabel = t.fund.list.count(tagFunds.length);

  return (
    <div className="flex w-full flex-1 flex-col bg-white">
      <div className="flex w-full items-center gap-2 px-4 pt-4 pb-2">
        <Button
          variant="plain"
          size="icon-sm"
          onClick={onBack}
          aria-label={t.common.back}
          className="size-[30px] shrink-0 rounded-md p-[5px]"
        >
          <ArrowLeftIcon size={20} />
        </Button>
        <h1 className="min-w-0 flex-1 truncate text-lg leading-[32px] font-bold text-neutral-900">
          {t.fund.themes.detailTitle}
        </h1>
      </div>

      {isPageLoading ? (
        <TabsSkeleton count={themes.length || MUTUAL_FUND_THEME_IDS.length} className="px-4" />
      ) : (
        <MobileThemeTabs themes={themes} activeId={themeId} onSelect={onThemeChange} />
      )}
      {isLoading || isPageLoading || !theme ? (
        <MutualFundTabbedListMobileBodySkeleton />
      ) : (
        <>
          <MobileThemeHero themeId={themeId} theme={theme} asOf={asOf} />

          <div className="flex w-full flex-col gap-3 pt-4 pb-6">
            <MutualFundTagLegend
              viewActive={viewActive}
              highlightActive={highlightActive}
              onToggleView={() => setViewActive((v) => !v)}
              onToggleHighlight={() => setHighlightActive((v) => !v)}
              onShowLegend={() => setLegendOpen(true)}
            />
            <MobilePeriodTabs active={period} onChange={setPeriod} />

            <p className="px-3 text-sm leading-[24px] text-neutral-900">{listCountLabel}</p>

            <div className="flex w-full flex-col">
              {tagFunds.map((fund, index) => (
                <div key={`${fund.id}-${index}`}>
                  {index > 0 ? <div className="mx-3 h-px bg-black/10" /> : null}
                  <MutualFundListCardMobile
                    period={period}
                    fund={fund}
                    onSelect={onFundSelect}
                    showView={showViewTag && fundHasViewTag(fund)}
                    showHighlight={showHighlightTag && fundHasHighlightTag(fund)}
                  />
                </div>
              ))}
            </div>

            {tagFunds.length === 0 ? (
              <p className="px-3 text-center text-sm text-neutral-500">
                {t.fund.list.noFundsInTheme}
              </p>
            ) : null}
          </div>
        </>
      )}

      {isPhone ? (
        <MutualFundLegendBottomSheet open={legendOpen} onOpenChange={setLegendOpen} />
      ) : (
        <MutualFundLegendModal open={legendOpen} onClose={() => setLegendOpen(false)} />
      )}
    </div>
  );
}
