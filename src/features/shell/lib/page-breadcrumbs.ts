"use client";

import { useSyncExternalStore } from "react";
import { mockHouseViewStrategies } from "@/mocks/mock-data";
import { mockCampaigns } from "@/mocks/campaign-mock-data";
import { maskName } from "@/lib/mask-name";
import type { Dictionary } from "@/i18n/dictionaries/th";
import { useT } from "@/i18n/I18nProvider";
import { env } from "@/config/env";
import { rememberedPageTitle, usePageTitlesVersion } from "./page-titles";
import {
  crossSectionTrail,
  navVisitSnapshot,
  sectionForPath,
  sectionTrail,
  subscribeNavVisits,
  urlPathname,
  type NavSectionKey,
} from "./nav-memory";
import { findProductById } from "@/features/catalog/structured-product/lib/structured-product-data";
import { findTopIdea, topIdeaIdFor } from "@/features/catalog/top-idea/lib/top-idea-data";
import { getInvestmentSolution } from "@/features/catalog/robo-advisory/lib/investment-solution-data";
import {
  getFixedIncomeBond,
  resolveFixedIncomeCompany,
} from "@/features/catalog/fixed-income/lib/fixed-income-data";
import { getGlobalBondIssuer } from "@/features/catalog/global-bond/lib/global-bond-data";
import { getTrendingGroup } from "@/features/catalog/product-trending/lib/product-trending-data";
import {
  getMutualFundSymbol,
  MUTUAL_FUND_CATEGORIES,
  normalizeMutualFundCategoryId,
} from "@/features/catalog/mutual-fund/lib/mutual-fund-data";
import {
  findThaiStructuredByTheme,
  getThaiStructuredProduct,
} from "@/features/catalog/structured-product/lib/thai-structured-data";
import { getIndustrySectorPage } from "@/features/catalog/stock/lib/stock-industry-sector-data";
import { getMarketIndexPage } from "@/features/catalog/stock/lib/stock-index-data";
import { getStockProductDetail } from "@/features/catalog/stock/lib/stock-product-detail-data";
import {
  catalogCategoryForPath,
  catalogListHref,
  categoryOfUrl,
  CATALOG_PATH,
  normalizeProductCategory,
  productCategoryTitle,
} from "@/features/catalog/lib/product-catalog-routes";
import type { Client } from "@/types/client";
import { ROUTES } from "@/lib/routes";

export type Crumb = { label: string; href?: string };
export type BreadcrumbContext = { clients: Client[]; isPrivate: boolean };

/**
 * Labels live in the dictionary, keyed by the same section.
 *
 * `fixtures`: name a detail page from the bundled fixtures (mock mode). In
 * http mode the names come from the API, so the breadcrumb reads the title
 * each page remembered for itself (`page-titles.ts`) and otherwise falls back
 * to the generic name — never a fixture's, which may not be that page's.
 */
type LabelContext = BreadcrumbContext & {
  t: Dictionary;
  fixtures: boolean;
  remembered: (pathname: string) => string | null;
};

const FIXTURES = env.apiMode !== "http";
const NOTHING_REMEMBERED = () => null;

const SECTION_ROOT: Record<NavSectionKey, { path: string }> = {
  "command-center": { path: ROUTES.commandCenter },
  "client-hub": { path: ROUTES.clientHub },
  "product-catalog": { path: ROUTES.productCatalog },
  // Insight articles all come from the House View tab, which is what this
  // breadcrumb has always called the level above them.
  insights: { path: ROUTES.insights },
  promotions: { path: ROUTES.promotions },
  orders: { path: ROUTES.orders },
  // Matches the header title in `page-chrome.ts` — the two are allowed to
  // differ from the sidebar's own label, but not from each other.
  performance: { path: ROUTES.performance },
  "ic-learning": { path: ROUTES.icLearning },
  "yaa-team-head": { path: ROUTES.yaaTeamHead },
  notes: { path: ROUTES.notes },
  calendar: { path: ROUTES.calendar },
  reminders: { path: ROUTES.reminders },
};

const sectionLabel = (section: NavSectionKey, t: Dictionary) =>
  t.shell.breadcrumb.sections[section];

/**
 * Page breadcrumb, built from the **navigation trail** — the pages the user
 * actually walked through — so drilling deeper keeps extending it:
 * `Product Catalog / Top idea / สงครามน้ำมันแพง / AAPL - AMZN - NFLX`.
 *
 * The trail lives in sessionStorage, which the server can't see, so the first
 * paint renders the route-derived shape (section root + this page) and the
 * trail version takes over once mounted. That also covers a refresh, where the
 * trail is deliberately empty: the breadcrumb degrades to two rungs rather than
 * losing its parent link.
 *
 * Section roots get no breadcrumb — they keep their plain page title.
 *
 * Rendered in the top bar on desktop, and at the top of the content area on
 * mobile where the bar has no room for it beside the logo.
 */
export function usePageBreadcrumb(pathname: string, ctx: BreadcrumbContext): Crumb[] | null {
  const hydrated = useSyncExternalStore(subscribeNever, onClient, onServer);
  // Re-read session trail once recordVisit lands — otherwise the first paint
  // after a cross-section jump can stick on the route fallback (House View).
  useSyncExternalStore(subscribeNavVisits, navVisitSnapshot, () => "");
  // …and once a page has remembered its title (http mode).
  usePageTitlesVersion();
  const t = useT();
  // Session memory only after hydration, so the server and the first client
  // render agree.
  const remembered = hydrated ? rememberedPageTitle : NOTHING_REMEMBERED;
  return breadcrumbFor(pathname, { ...ctx, t, fixtures: FIXTURES, remembered }, hydrated);
}

/**
 * @param fromTrail Whether the navigation trail is readable — false while
 *   server-rendering and hydrating, where sessionStorage doesn't exist.
 */
export function breadcrumbFor(
  pathname: string,
  ctx: LabelContext,
  fromTrail: boolean,
): Crumb[] | null {
  const route = routeBreadcrumb(pathname, ctx);
  return fromTrail ? (trailBreadcrumb(pathname, ctx) ?? route) : route;
}

// Hydration-safe "am I on the client yet": the server snapshot is what gets
// rendered into the HTML, the client one takes over right after hydration.
// Nothing to subscribe to — the trail only changes on navigation, which
// re-renders this anyway.
const subscribeNever = () => () => {};
const onClient = () => true;
const onServer = () => false;

// ── Assembly ────────────────────────────────────────────────────────────────

function trailBreadcrumb(pathname: string, ctx: LabelContext): Crumb[] | null {
  const section = sectionForPath(pathname);
  if (!section || pathname === SECTION_ROOT[section].path) return null;

  // `pathname` as the current URL: the last rung never links anywhere, so its
  // query string would go unused.
  const crossTrail = crossSectionTrail(pathname, pathname);
  const trail = crossTrail ?? sectionTrail(pathname, pathname);
  const rungs: Crumb[] = [];

  for (const [i, url] of trail.entries()) {
    const isCurrent = i === trail.length - 1;
    // The catalog list is one trail entry but two rungs — the section and the
    // category tab it was left on — since `?category=` is where the tab lives.
    // A bare `/product-catalog` still *shows* a tab (the first one), so
    // normalize rather than treating a missing param as "tab unknown".
    if (!isCurrent && isCatalogList(urlPathname(url))) {
      rungs.push(...catalogRootCrumbs(normalizeProductCategory(categoryOfUrl(url)), ctx.t, url));
      continue;
    }
    const label = labelFor(urlPathname(url), ctx);
    if (!label) continue;
    rungs.push(isCurrent ? { label } : { label, href: url });
  }

  // The current page must be the leaf; if it has no label there is no crumb.
  if (!rungs.length || rungs[rungs.length - 1].href) return null;

  // Entering a section straight on a detail page leaves no root in the trail.
  // Cross-section entries already carry the referrer section's rungs — don't
  // prepend this section's root on top of them.
  //
  // Category is taken from the *origin* of the trail, not the current page —
  // opening a Thai / FI / bond detail from a stock related-product list should
  // keep "Stock" in the crumb, not jump to that product's native catalog tab.
  if (!crossTrail && rungs[0].label !== sectionLabel(section, ctx.t)) {
    rungs.unshift(...rootCrumbs(section, urlPathname(trail[0]), ctx.t));
  }
  return rungs.length > 1 ? finish(rungs) : null;
}

/** Section root + this page. Deterministic, so it is safe to server-render. */
function routeBreadcrumb(pathname: string, ctx: LabelContext): Crumb[] | null {
  const section = sectionForPath(pathname);
  if (!section || pathname === SECTION_ROOT[section].path) return null;
  const leaf = labelFor(pathname, ctx);
  return leaf ? finish([...rootCrumbs(section, pathname, ctx.t), { label: leaf }]) : null;
}

const isCatalogList = (pathname: string) => pathname === CATALOG_PATH;

/**
 * `Product Catalog`, plus the tab rung when the category is known.
 *
 * `tabUrl` is the list URL as it was actually left — pass it whenever the trail
 * has one, so the rung carries the tab's own view state (Stock's `?market=`)
 * and not just which tab it was. Without a trail the category is all we know.
 */
function catalogRootCrumbs(category: string | null, t: Dictionary, tabUrl?: string): Crumb[] {
  const root: Crumb = {
    label: sectionLabel("product-catalog", t),
    href: CATALOG_PATH,
  };
  const tab = productCategoryTitle(category);
  return tab ? [root, { label: tab, href: tabUrl ?? catalogListHref(category) }] : [root];
}

/**
 * Opening rungs for a page whose trail has no section root — a pasted link or a
 * session restore. Only the catalog routes that belong to exactly one tab can
 * name it; the rest fall back to the section alone.
 */
function rootCrumbs(section: NavSectionKey, pathname: string, t: Dictionary): Crumb[] {
  if (section === "product-catalog") {
    return catalogRootCrumbs(catalogCategoryForPath(pathname), t);
  }
  return [{ label: sectionLabel(section, t), href: SECTION_ROOT[section].path }];
}

/** Intermediate rungs are context, so they get less room than the leaf. */
function finish(rungs: Crumb[]): Crumb[] {
  const sized = rungs.map((crumb, i) => ({
    ...crumb,
    label: truncate(crumb.label, i === rungs.length - 1 ? 28 : 26),
  }));
  if (sized.length <= MAX_RUNGS) return sized;
  // Keep where they are (section + tab) and where they are now — the rungs in
  // between are the ones a user is least likely to jump back to.
  return [sized[0], sized[1], { label: "…" }, ...sized.slice(-2)];
}

// Section, tab, and up to three levels of drill-in — deeper than that elides.
const MAX_RUNGS = 5;

/**
 * The two shapes a breadcrumb may take: everything, or `head / … / leaf`.
 *
 * Which one fits can only be decided by measuring — a character count says
 * nothing about how wide "สงครามน้ำมันแพง" is next to "Global Structured
 * Product" — so `ResponsiveBreadcrumb` measures both and renders the richer one
 * whenever it fits.
 *
 * It stops there on purpose. Below this the rungs stop disappearing and the
 * *labels* shrink instead (`.breadcrumb-fit` in globals.css), so a narrow phone
 * gets `Product Cata… / … / การขนส่งล่าช้าแ…` rather than losing the section
 * and the path down to a bare page name.
 *
 * The ellipsis links one level up, so collapsing never costs the way back.
 */
export function crumbVariants(crumbs: Crumb[]): Crumb[][] {
  if (crumbs.length < 4) return [crumbs];
  return [
    crumbs,
    [crumbs[0], { label: "…", href: crumbs[crumbs.length - 2].href }, crumbs[crumbs.length - 1]],
  ];
}

const truncate = (label: string, max: number) =>
  label.length > max ? `${label.slice(0, max)}…` : label;

// ── Labels ──────────────────────────────────────────────────────────────────

/** Name for one rung, or `null` when the path isn't a page worth showing. */
/**
 * Dashboard sub-pages, which have no id to look up and no generated title —
 * just a fixed name one rung under the section root.
 *
 * `sectionForPath` already claims `/command-center/*` for the command-center
 * section, so naming the leaf here is the whole of what a breadcrumb needs:
 * the rung above comes from `SECTION_ROOT["command-center"]`.
 */
const COMMAND_CENTER_SUBPAGE: Record<
  string,
  keyof Dictionary["shell"]["breadcrumb"]["commandCenter"]
> = {
  [ROUTES.callLog]: "callLog",
  [ROUTES.nextBestActions]: "nextBestActions",
  // 27 characters, inside the 28 a leaf rung gets before `truncate` bites.
  [ROUTES.riskAlerts]: "riskAlerts",
};

function labelFor(pathname: string, ctx: LabelContext): string | null {
  const { t } = ctx;
  const section = sectionForPath(pathname);
  if (section && pathname === SECTION_ROOT[section].path) {
    return sectionLabel(section, t);
  }

  const commandCenterSubpage = COMMAND_CENTER_SUBPAGE[pathname];
  if (commandCenterSubpage) {
    return t.shell.breadcrumb.commandCenter[commandCenterSubpage];
  }

  const client = /^\/client\/([^/]+)/.exec(pathname);
  if (client) {
    const found = ctx.clients.find((c) => c.id === client[1]);
    return maskName(found?.name ?? t.shell.breadcrumb.fallback.client, ctx.isPrivate);
  }

  if (!ctx.fixtures) {
    const remembered = ctx.remembered(pathname);
    if (remembered) return remembered;
  }

  const insight = /^\/insights\/([^/]+)/.exec(pathname);
  if (insight) {
    const strategy = ctx.fixtures
      ? mockHouseViewStrategies.find((s) => s.id === insight[1])
      : undefined;
    return strategy?.name ?? t.shell.breadcrumb.fallback.insight;
  }

  // A campaign is named by its title, not by its id — the rung has to read
  // "Promotion/Events / เทรดนอกสุดคุ้ม…", not "… / cmp-global-rewards".
  const campaign = /^\/promotions\/([^/]+)/.exec(pathname);
  if (campaign) {
    const found = mockCampaigns.find((c) => c.id === decodeURIComponent(campaign[1]));
    return found?.title ?? t.shell.breadcrumb.fallback.campaign;
  }

  return catalogLabel(pathname, t, ctx.fixtures);
}

const PRODUCT = /^\/product-catalog\/product\/(.+)$/;
const TOP_IDEA = /^\/product-catalog\/top-idea\/(.+)$/;
const SOLUTION = /^\/product-catalog\/investment-solution\/(.+)$/;
const FI_BOND = /^\/product-catalog\/fixed-income\/bond\/(.+)$/;
const FI_COMPANY = /^\/product-catalog\/fixed-income\/company\/(.+)$/;
const GLOBAL_BOND = /^\/product-catalog\/global-bond\/(.+)$/;
const THAI = /^\/product-catalog\/thai-structured\/(.+)$/;
const MUTUAL_FUND_TOP_PERFORMERS = /^\/product-catalog\/mutual-fund\/top-performers\/(.+)$/;
const MUTUAL_FUND_INSIGHTS = /^\/product-catalog\/mutual-fund\/insights(\/|$)/;
const MUTUAL_FUND = /^\/product-catalog\/mutual-fund\/(.+)$/;
const STOCK_SECTOR = /^\/product-catalog\/stock\/([^/]+)$/;
const STOCK_SECTOR_STATIC = new Set(["dr", "etf"]);
const TRENDING_GROUP = /^\/product-catalog\/product-trending\/(.+)$/;

function catalogLabel(pathname: string, t: Dictionary, fixtures: boolean): string | null {
  const fallback = t.shell.breadcrumb.fallback;
  // A page's own data from the fixtures — mock mode only (see `LabelContext`).
  const look = <T>(read: () => T | undefined | null): T | undefined =>
    fixtures ? (read() ?? undefined) : undefined;
  const segment = (re: RegExp) => {
    const found = re.exec(pathname);
    return found ? decodeURIComponent(found[1]) : null;
  };

  const trendingGroupId = segment(TRENDING_GROUP);
  if (trendingGroupId)
    return look(() => getTrendingGroup(trendingGroupId))?.title ?? fallback.productTrending;

  const productId = segment(PRODUCT);
  if (productId) {
    return look(() => findProductById(productId))?.underlying ?? fallback.structuredProduct;
  }
  if (pathname === "/product-catalog/product") {
    return t.shell.breadcrumb.allStructuredProducts;
  }

  const ideaId = segment(TOP_IDEA);
  // A sector-named link from before the id resolves too, as the route does.
  if (ideaId)
    return look(() => findTopIdea(ideaId) ?? findTopIdea(topIdeaIdFor(ideaId)))?.theme ?? ideaId;
  if (pathname === "/product-catalog/top-idea") return t.shell.breadcrumb.topIdea;

  const solutionId = segment(SOLUTION);
  if (solutionId) {
    const solution = look(() => getInvestmentSolution(solutionId));
    return solution?.name ?? fallback.investmentSolution;
  }

  const bondId = segment(FI_BOND);
  if (bondId) return look(() => getFixedIncomeBond(bondId))?.symbol ?? fallback.fixedIncome;

  const companyId = segment(FI_COMPANY);
  if (companyId) {
    return look(() => resolveFixedIncomeCompany(companyId))?.fullName ?? companyId;
  }

  const issuerId = segment(GLOBAL_BOND);
  if (issuerId) return look(() => getGlobalBondIssuer(issuerId))?.title ?? fallback.globalBond;
  if (pathname === "/product-catalog/global-bond") return t.shell.breadcrumb.allOverseasBonds;

  const thaiId = segment(THAI);
  if (thaiId) {
    const product = look(
      () => getThaiStructuredProduct(thaiId) ?? findThaiStructuredByTheme(thaiId),
    );
    // Matches the detail page's own heading, which names the underlyings.
    return product
      ? [product.bbg1, product.bbg2, product.bbg3].filter(Boolean).join(" - ")
      : thaiId;
  }

  const performersCategory = segment(MUTUAL_FUND_TOP_PERFORMERS);
  if (performersCategory) {
    const id = normalizeMutualFundCategoryId(decodeURIComponent(performersCategory));
    return MUTUAL_FUND_CATEGORIES.find((c) => c.id === id)?.label ?? fallback.topPerformers;
  }

  if (MUTUAL_FUND_INSIGHTS.test(pathname)) return t.insights.allResearch;

  const fundId = segment(MUTUAL_FUND);
  if (fundId) return look(() => getMutualFundSymbol(fundId)) ?? fallback.mutualFund;

  const stockSectorId = segment(STOCK_SECTOR);
  if (stockSectorId && !STOCK_SECTOR_STATIC.has(stockSectorId)) {
    const decoded = decodeURIComponent(stockSectorId);
    return (
      look(() => getMarketIndexPage(decoded))?.index.code ??
      look(() => getIndustrySectorPage(decoded))?.sector.name ??
      look(() => getStockProductDetail(decoded))?.symbol ??
      fallback.industrySector
    );
  }

  if (pathname === "/product-catalog/stock/dr") return t.shell.breadcrumb.dr;
  if (pathname === "/product-catalog/stock/etf") return t.shell.breadcrumb.etf;

  if (pathname === "/product-catalog/robo-advisory") return "Robo Advisory";
  if (pathname === "/product-catalog/definit") return "Definit x Yuanta";

  return null;
}
