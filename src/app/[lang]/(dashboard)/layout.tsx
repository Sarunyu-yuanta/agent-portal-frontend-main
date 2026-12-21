"use client";

import { Suspense, useMemo, useState } from "react";
import { useAppPathname, useLocalizedRouter } from "@/i18n/navigation";
import { NavHeaderIconButton, type NotificationItem } from "@sarunyu/system-one";
import { ListIcon } from "@phosphor-icons/react";
import { AppSidebar } from "@/features/shell/components/AppSidebar";
import { NotificationBell } from "@/features/shell/components/NotificationBell";
import { LanguageSwitcher } from "@/i18n/LanguageSwitcher";
import { notificationStamp, pastBucket, PAST_BUCKETS } from "@/lib/notification-zones";
import { FadeIn } from "@/components/ui/fade-in";
import { NavStateMemory } from "@/features/shell/components/NavStateMemory";
import { Sheet, SheetContent, SheetOverlay } from "@/components/ui/sheet";
import { HeaderSlotProvider, useHeaderSlot } from "@/features/shell/components/header-slot-context";
import { PrivacyProvider } from "@/features/shell/store/privacy-context";
import { NotesProvider, useNotes } from "@/features/notes/store/notes-context";
import { OrdersProvider, useOrders } from "@/features/orders/store/orders-context";
import { CampaignsProvider } from "@/features/promotions/store/campaigns-context";
import {
  KYC_ALERTS_ENABLED,
  NOTES_ENABLED,
  ORDER_BOOKING_ENABLED,
  REMINDERS_ENABLED,
} from "@/config/feature-flags";
import { ResponsiveBreadcrumb } from "@/features/shell/components/ResponsiveBreadcrumb";
import { FloatingNoteButton } from "@/features/notes/components/FloatingNoteButton";
import { usePageChrome } from "@/features/shell/lib/page-chrome";
import { useNotificationFeed } from "@/features/calendar/hooks/use-notification-feed";
import { useKycNotificationFeed } from "@/features/shell/hooks/use-kyc-notification-feed";
import { useOrderNotificationFeed } from "@/features/orders/hooks/use-order-notification-feed";
import {
  OrderSubmissionDetailModal,
  type OrderSubmissionRef,
} from "@/features/orders/components/OrderSubmissionDetailModal";
import { useDayItemModals } from "@/features/calendar/hooks/use-day-item-modals";
import { useT } from "@/i18n/I18nProvider";
import { useLocale } from "@/i18n/I18nProvider";
import { useClientsResource } from "@/features/clients/hooks/use-clients";
import { clientPath } from "@/lib/routes";
import { useLiveEvents } from "@/lib/api/live-events";

function DashboardLayoutInner({ children }: { children: React.ReactNode }) {
  const locale = useLocale();
  const pathname = useAppPathname();
  const t = useT();
  const router = useLocalizedRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const {
    title: pageTitle,
    titleIcon: PageTitleIcon,
    breadcrumb,
    isPerformance,
    isFullWidth,
    isMobileFullBleed,
    isFullHeight,
    isEdgeToEdge,
    ownsMobileBreadcrumb,
    contentTopIsWhite,
  } = usePageChrome();
  const headerSlot = useHeaderSlot();
  // Server-sent events from the BFF while signed in (no-op in mock mode).
  useLiveEvents();

  const { notes, isLoading: notesLoading } = useNotes();
  const { data: clients, isLoading: clientsLoading } = useClientsResource();

  // Clicking a bell row opens the reminder itself — the same two modals
  // `ClientRemindersTab` opens for the same job, just hoisted up here since
  // the bell can be clicked from any page, not only a client's own. `null`
  // clientId scoping (no `pinnedClientId`, `showHolders` left at its
  // default `true`) is deliberate: unlike a client's own Reminders tab,
  // this modal doesn't already know whose page you're on.
  const { open: openReminder, modals: reminderModals } = useDayItemModals({ clients });

  const { notificationRows, notificationTargets } = useNotificationFeed(notes, clients);
  const { kycNotificationRows, kycNotificationTargets } = useKycNotificationFeed(clients);
  const { orderNotificationRows, orderNotificationTargets, orderSubmissionTargets } =
    useOrderNotificationFeed();
  // The bell's rows are derived from clients (KYC, reminder holders) and
  // orders; until both have arrived it shows skeleton rows, not a guess.
  const { isLoading: ordersLoading } = useOrders();
  // Notes too: the bell's reminder rows come from them.
  const notificationsLoading = clientsLoading || ordersLoading || notesLoading;
  const [openSubmission, setOpenSubmission] = useState<OrderSubmissionRef | null>(null);

  /**
   * The three feeds merged into one list and grouped once, rather than
   * concatenated.
   *
   * Both run unconditionally — they're memoised derivations, and gating the
   * hook calls themselves on a flag isn't allowed; the flags pick what reaches
   * the bell. What they produce is now on a shared axis (`notification-zones`),
   * so a KYC expiring today and a reminder due today land in the same group
   * instead of under two headings in two languages.
   *
   * Only what is already due reaches the bell, grouped newest first under
   * "วันนี้", "เมื่อวาน", "7 วันที่ผ่านมา" and "ก่อนหน้านี้", each row stamped
   * by `notificationStampEn` ("9:43 AM", "Fri 11:43 AM", "Thu 11/5"). Nothing still ahead is listed — the bell
   * says what needs doing now, and the Calendar is where the future lives.
   */
  const notificationGroups = useMemo(() => {
    const rows = [
      ...(REMINDERS_ENABLED ? notificationRows : []),
      ...(KYC_ALERTS_ENABLED ? kycNotificationRows : []),
      ...(ORDER_BOOKING_ENABLED ? orderNotificationRows : []),
    ].filter((r) => r.daysLeft <= 0);
    // Newest first: by day, then by exact moment where the source has one.
    const sorted = [...rows].sort(
      (a, b) => b.daysLeft - a.daysLeft || (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0),
    );
    return PAST_BUCKETS.map((bucket) => ({
      label: t.buckets.past[bucket],
      items: sorted
        .filter((r) => pastBucket(-r.daysLeft) === bucket)
        // Every row's `time` is set here, overriding whatever a feed put
        // there, so all three feeds stamp the same way.
        .map((r) => ({ ...r.item, time: notificationStamp(-r.daysLeft, locale, r.at) })),
    })).filter((g) => g.items.length > 0);
  }, [notificationRows, kycNotificationRows, orderNotificationRows, t, locale]);

  const handleNotificationClick = (notifItem: NotificationItem) => {
    // An answered order opens its receipt over whatever page is underneath —
    // the row is about one order, and the list it lives in is one more click.
    const submission = orderSubmissionTargets.get(notifItem.id);
    if (submission) {
      setOpenSubmission(submission);
      return;
    }
    // An order row carries its own destination, since one of them (a book that
    // has filled up) is about a product rather than a client and has no
    // client-shaped landing page to derive.
    const orderHref = orderNotificationTargets.get(notifItem.id);
    if (orderHref) {
      router.push(orderHref);
      return;
    }
    // A KYC row's only useful destination is that client's own KYC tab, which
    // is where the record and its forms are — there's no modal for it the way
    // a reminder has one.
    const kycClientId = kycNotificationTargets.get(notifItem.id);
    if (kycClientId) {
      router.push(clientPath(kycClientId, "kyc"));
      return;
    }
    const target = notificationTargets.get(notifItem.id);
    if (!target) return;
    openReminder(target.item, target.day);
  };

  return (
    <>
      <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
        <SheetOverlay className="bg-black/50" />
        <SheetContent side="left" className="w-60 border-slate-700 bg-slate-900 p-0">
          <AppSidebar onClose={() => setSidebarOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className="flex h-screen overflow-hidden bg-background">
        {/* Sidebar — hidden on mobile/tablet, visible on xl+ (desktop only) */}
        <aside
          className={`hidden shrink-0 flex-col overflow-hidden bg-slate-900 transition-[width] duration-300 ease-in-out xl:flex ${sidebarCollapsed ? "w-[50px]" : "w-60"}`}
        >
          <AppSidebar
            collapsed={sidebarCollapsed}
            onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
          />
        </aside>

        {/* Content area */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top bar */}
          <header
            className={`relative z-40 flex min-h-[60px] shrink-0 items-center justify-between gap-4 border-b border-border bg-background px-4 ${
              headerSlot ? "xl:grid xl:grid-cols-[1fr_minmax(0,28rem)_1fr]" : ""
            }`}
          >
            <div className="flex min-w-0 items-center gap-3">
              {/* Logo — mobile + tablet (sidebar hidden below xl) */}
              <div className="flex shrink-0 items-center gap-2.5 xl:hidden">
                {/* eslint-disable-next-line @next/next/no-img-element -- tiny fixed-size icon, no responsive sizes needed */}
                <img
                  src="/brand/logo-ic-portal-blue.svg"
                  alt="Yuanta"
                  className="h-8 w-auto shrink-0"
                />
              </div>
              {/* Title in header — desktop only */}
              {breadcrumb ? (
                // `flex-1` gives it a width that doesn't depend on its own
                // content, which is what makes the measurement inside stable.
                <div className="hidden min-w-0 flex-1 xl:block">
                  <ResponsiveBreadcrumb items={breadcrumb} />
                </div>
              ) : (
                <div className="hidden items-center gap-3 xl:flex">
                  {PageTitleIcon && (
                    <PageTitleIcon
                      size={20}
                      weight="fill"
                      className="shrink-0 text-foreground"
                      aria-hidden
                    />
                  )}
                  {pageTitle && <h1 className="type-subtitle-1 text-foreground">{pageTitle}</h1>}
                </div>
              )}
            </div>

            {headerSlot && (
              <div className="hidden xl:flex">
                <div className="w-full">{headerSlot}</div>
              </div>
            )}

            <div className={`flex items-center gap-4 ${headerSlot ? "xl:justify-self-end" : ""}`}>
              <LanguageSwitcher />
              {/* The bell carries whichever feeds are in phase — KYC expiries
                  today, reminders alongside them once that flag flips. It only
                  disappears if every feed is off, rather than sitting there
                  permanently empty. With a feed on and nothing due, it stays
                  and opens onto "ไม่มีการแจ้งเตือน" — a bell that vanishes when
                  the list is clear reads as a broken header, not a clear desk. */}
              {(REMINDERS_ENABLED || KYC_ALERTS_ENABLED || ORDER_BOOKING_ENABLED) && (
                <NotificationBell
                  isLoading={notificationsLoading}
                  groups={notificationGroups}
                  emptyText={t.nav.noNotifications}
                  onItemClick={handleNotificationClick}
                />
              )}

              <div className="xl:hidden">
                <NavHeaderIconButton
                  aria-label={t.nav.openNavigation}
                  onClick={() => setSidebarOpen(true)}
                >
                  <ListIcon weight="regular" size={24} />
                </NavHeaderIconButton>
              </div>
            </div>
          </header>

          <main
            className={`flex-1 overflow-x-clip bg-[var(--bg-default-secondary)] ${
              isFullWidth || isEdgeToEdge ? "" : isMobileFullBleed ? "xl:p-6" : "p-4 xl:p-6"
            } ${
              isFullHeight
                ? "flex min-h-0 flex-col overflow-y-hidden"
                : "[scrollbar-gutter:stable] overflow-y-auto"
            }`}
          >
            {/* Mobile/tablet breadcrumb — the top bar has no room for it next
                to the logo, so it leads the content instead. Sits outside the
                gap-6 stack below to keep its own spacing; the padding lives on
                this wrapper so the measured width inside is the real one. No
                surface of its own — it takes the one the content starts on. */}
            {breadcrumb && !ownsMobileBreadcrumb && (
              <div
                className={`xl:hidden ${isFullWidth ? "px-4 pt-4 pb-3" : "pb-4"} ${contentTopIsWhite ? "bg-white" : ""}`}
              >
                <ResponsiveBreadcrumb items={breadcrumb} />
              </div>
            )}
            {/* The gap only ever separates the mobile page title from the
                content: above `xl` that title is `display: none`, so it stops
                being a flex item and the gap collapses to nothing. Tightened
                below `xl` because a phone has the least room to spend on a
                heading it is already reading as one — `xl:gap-6` is kept so a
                page that ever renders two stacked children on desktop still gets
                the roomier rhythm. */}
            <FadeIn
              key={pathname}
              className={`${
                isFullWidth
                  ? "min-h-full w-full"
                  : isEdgeToEdge
                    ? "w-full"
                    : "mx-auto max-w-[1280px]"
              } flex flex-col gap-3 xl:gap-6 ${isFullHeight ? "min-h-0 w-full flex-1" : ""}`}
            >
              {!breadcrumb && !isFullWidth && !isMobileFullBleed && pageTitle && (
                <div className="flex items-center justify-between gap-3 xl:hidden">
                  <div className="flex items-center gap-3">
                    {PageTitleIcon && (
                      <PageTitleIcon
                        size={20}
                        weight="fill"
                        className="shrink-0 text-foreground"
                        aria-hidden
                      />
                    )}
                    {pageTitle && <h1 className="type-h5 text-foreground">{pageTitle}</h1>}
                  </div>
                  {isPerformance && (
                    <div
                      className="flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1"
                      style={{ background: "#1e2337" }}
                    >
                      <span className="text-body-sm leading-none font-bold text-white">B+</span>
                    </div>
                  )}
                </div>
              )}
              {children}
            </FadeIn>
          </main>
        </div>
      </div>

      {NOTES_ENABLED && <FloatingNoteButton />}

      {/* What a bell row opens into. Global rather than per-page, the same
          reason the bell itself is: the reminder it points at can belong to
          whichever client you aren't currently looking at. */}
      {REMINDERS_ENABLED && reminderModals}
      {ORDER_BOOKING_ENABLED && (
        <OrderSubmissionDetailModal
          target={openSubmission}
          onClose={() => setOpenSubmission(null)}
        />
      )}

      {/* Rendered last on purpose — its scroll restore has to win over any
          `main.scrollTop` reset a page does in its own mount effect. */}
      <Suspense fallback={null}>
        <NavStateMemory />
      </Suspense>
    </>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <PrivacyProvider>
      <NotesProvider>
        {/* Mounted unconditionally, like `NotesProvider` — the gate decides
            what reaches the screen, not whether the store exists. A provider
            behind a flag would mean every `useOrders` call site needing a
            branch for the case where it throws. */}
        <OrdersProvider>
          {/* Mounted beside `OrdersProvider` and for the same reason: a share
              or a registration placed on a campaign detail page has to reach
              the Promotions list's KPI strip without either remounting. */}
          <CampaignsProvider>
            <HeaderSlotProvider>
              <DashboardLayoutInner>{children}</DashboardLayoutInner>
            </HeaderSlotProvider>
          </CampaignsProvider>
        </OrdersProvider>
      </NotesProvider>
    </PrivacyProvider>
  );
}
