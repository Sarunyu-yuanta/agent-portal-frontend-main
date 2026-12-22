"use client";

import { Suspense, useCallback, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Card } from "@sarunyu/system-one";
import { useNotes } from "@/features/notes/store/notes-context";
import { useMonthFeed } from "@/features/calendar/hooks/use-month-feed";
import { ErrorState } from "@/components/ui/empty-state";
import { usePrivacy } from "@/features/shell/store/privacy-context";
import { useStoredIds } from "@/hooks/use-stored-ids";
import { useScrollTopOnChange } from "@/hooks/use-scroll-top";
import { useStickyRailTop } from "@/hooks/use-sticky-rail";
import { getClientTotals } from "@/features/client-hub/lib/client-hub-data";
import { formatAumThb } from "@/lib/client-utils";
import { maskName } from "@/lib/mask-name";
import { setQueryState, withQuery } from "@/lib/query-state";
import { Skeleton } from "@/components/ui/skeleton";
import { addMonths, todayDateKey } from "@/features/calendar/lib/calendar-grid";
import { useDayItemModals } from "@/features/calendar/hooks/use-day-item-modals";
import { StatTiles, type StatTile } from "@/features/command-center/components/StatTiles";
import { MiniCalendar } from "@/features/command-center/components/MiniCalendar";
import { CalendarFeedNotice } from "@/features/calendar/components/CalendarFeedNotice";
import { RemindersPanel } from "@/features/command-center/components/RemindersPanel";
import {
  NBA_MESSAGE_BOOK,
  NbaComingSoonCard,
} from "@/features/command-center/components/NbaComingSoonCard";
import { CallLogPanel } from "@/features/command-center/components/CallLogPanel";
import { AssetSummaryModal } from "@/features/command-center/components/AssetSummaryModal";
import { ClientListModal } from "@/features/command-center/components/ClientListModal";
import { KycAlertsPanel } from "@/features/command-center/components/KycAlertsPanel";
import { RiskAlertsPanel } from "@/features/command-center/components/RiskAlertsPanel";
import { parseRiskCategory, SEVERITY_ORDER } from "@/features/command-center/lib/risk-config";
import { buildCallLog } from "@/features/command-center/lib/call-log-feed";
import {
  buildQueue,
  isQueueId,
  remindersByDay,
  remindersOnDay,
  HIDDEN_QUEUE_IDS_PREF,
  CALL_LOG_ROW_LIMIT,
  REMINDER_ROW_LIMIT,
  KYC_INLINE_DAYS,
  RISK_ALERT_ROWS_BEFORE_SCROLL,
} from "@/features/command-center/lib/dashboard-data";
import { useNbaRows } from "@/features/command-center/hooks/use-nba-rows";
import { useRiskAlertRows } from "@/features/command-center/hooks/use-risk-alert-rows";
import { useBookCallLog } from "@/features/command-center/hooks/use-book-call-log";
import { useLocale, useT } from "@/i18n/I18nProvider";
import { GreetingCard } from "@/features/command-center/components/GreetingCard";
import { parseTimePreview } from "@/features/command-center/lib/time-of-day-sky";
import type { RiskSeverity } from "@/types/risk-alert";
import { useClientsResource } from "@/features/clients/hooks/use-clients";
import { useCurrentIc } from "@/features/auth/hooks/use-current-ic";
import { ROUTES } from "@/lib/routes";

/**
 * The page an IC opens first.
 *
 * Its job is narrow on purpose: say what today asks for, who is worth a call,
 * and what the desk's view points at — then hand off. Nothing here is a place
 * to work for an hour; every card ends in a link into the section that owns the
 * subject.
 *
 * The shape is the work on the left — counts, then what to pitch, then where
 * the desk stands — beside a right rail of dated context: reminders, KYC
 * expiries, the month.
 *
 * The book itself is half of one row, sharing it with the call log — both are
 * standing-position rather than work, so neither gets a full-width turn. It
 * earns that place and no more: "how is the quarter going" is not the question
 * being asked at eight in the morning, and Client 360 already summarises the
 * book above the table those numbers describe. What this page still refuses to
 * be is a wall of AUM and revenue figures greeting you on open.
 *
 * See `dashboard-data` for what each block is derived from, and why the
 * derivations live there rather than in these components.
 */
export function CommandCenterView() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DashboardPageInner />
    </Suspense>
  );
}

const PATH = ROUTES.commandCenter;

function DashboardPageInner() {
  const currentIc = useCurrentIc();
  const locale = useLocale();
  const t = useT();
  const searchParams = useSearchParams();
  const clientsResource = useClientsResource();
  const { data: clients } = clientsResource;
  const { notes, isLoading: notesLoading, error: notesError, retry: retryNotes } = useNotes();
  const { isPrivate } = usePrivacy();

  /**
   * Rows the user has cleared. Lasting, not session — a KYC alert dismissed on
   * Monday must not be back on Tuesday morning, which is exactly what session
   * memory would do. The id carries the checkpoint, so it does come back when
   * the expiry gets closer.
   */
  const [hiddenIds] = useStoredIds<string>(HIDDEN_QUEUE_IDS_PREF, isQueueId);
  const { rows: nbaRows, dismiss: dismissNba } = useNbaRows();
  const {
    rows: riskRows,
    acknowledge: acknowledgeRisk,
    isLoading: riskLoading,
    error: riskError,
    retry: retryRisk,
  } = useRiskAlertRows();
  // Every card's first load, not just the client list's: with only that one
  // gated, the risk and reminder cards would flash "nothing here" while their
  // own data was still on its way.
  const { data: calls, isLoading: callsLoading } = useBookCallLog();
  const isLoading = clientsResource.isLoading || riskLoading || notesLoading || callsLoading;

  // The modals a queue row opens — the same pair the bell and a client's
  // Reminders tab open, from the one definition. No `pinnedClientId`: this page
  // isn't standing on anyone's profile.
  const { open: openDayItem, modals } = useDayItemModals({ clients });
  const [kycAllOpen, setKycAllOpen] = useState(false);
  const [clientsOpen, setClientsOpen] = useState(false);
  const [assetOpen, setAssetOpen] = useState(false);

  // Anchored to the calendar day rather than a fresh `Date`, so the memos below
  // don't recompute on every render. Same pattern as the Overview tab's
  // reminders card.
  const todayKey = todayDateKey();
  const today = useMemo(() => new Date(todayKey), [todayKey]);

  /** Which severity the Proactive Compliance Alerts card is narrowed to, as a
   *  query param rather than component state: the dashboard layout never
   *  remounts, so a card narrowed to `วิกฤต` survives a trip into a client and
   *  back — and the view can be linked to. `null` is ทั้งหมด. */
  const riskSeverity = useMemo(() => {
    const value = searchParams.get("risk");
    return SEVERITY_ORDER.includes(value as RiskSeverity) ? (value as RiskSeverity) : null;
  }, [searchParams]);

  /** And which rule family, on the same terms. Its own param rather than one
   *  packed string, so either filter can be linked to without the other.
   *  `"all"` is the unnarrowed view and is written as an absent param. */
  const riskCategory = useMemo(
    () => parseRiskCategory(searchParams.get("riskCat")),
    [searchParams],
  );

  /** `?tod=` pins the greeting card's time of day, for previewing it outside
   *  its hours: `morning|day|evening|night`, or a time like `?tod=17:20`.
   *  Absent, it follows the clock. */
  const todayPreview = parseTimePreview(searchParams.get("tod"));

  const monthOffset = Number(searchParams.get("month")) || 0;
  const viewDate = useMemo(() => addMonths(today, monthOffset), [today, monthOffset]);

  // The market feeds: today's month and the next for the queue, and the month
  // the mini calendar shows (the same request when it is one of those two).
  const { data: thisMonthFeed } = useMonthFeed(today);
  const nextMonth = useMemo(() => addMonths(today, 1), [today]);
  const { data: nextMonthFeed } = useMonthFeed(nextMonth);
  const viewMonthFeedResource = useMonthFeed(viewDate);
  const viewMonthFeed = viewMonthFeedResource.data;

  const queue = useMemo(
    () =>
      buildQueue({
        clients,
        notes,
        feeds: [thisMonthFeed, nextMonthFeed],
        today,
        isPrivate,
        t,
        locale,
      }),
    [clients, notes, thisMonthFeed, nextMonthFeed, today, isPrivate, t, locale],
  );
  const live = useMemo(() => queue.filter((item) => !hiddenIds.has(item.id)), [queue, hiddenIds]);

  /** The card is always today. A day on the calendar opens its own popover. */
  const dayReminders = useMemo(
    () => remindersOnDay(notes, thisMonthFeed, today, today, t),
    [notes, thisMonthFeed, today, t],
  );
  const monthReminders = useMemo(
    () => remindersByDay(notes, viewMonthFeed, today, t),
    [notes, viewMonthFeed, today, t],
  );

  /** The same array the KYC tile counts, filtered by source — so the count and
   *  the list are the same objects and cannot drift apart. */
  const kycRows = useMemo(() => live.filter((i) => i.source === "kyc"), [live]);

  /**
   * The expiries that land on today, for the Reminders card above.
   *
   * Only today's. The card is a list of what is dated today and a KYC lapsing
   * this morning belongs on it — the Calendar's Reminder tab reached the same
   * conclusion. Taking the whole horizon instead would make the card a second
   * copy of the KYC card two rows below it, which is why the overlap stops at
   * the one row that genuinely is today's business.
   *
   * Sliced off `kycRows` rather than derived again, so the row in the Reminders
   * card and the row in the KYC card are the same object.
   */
  const todayKyc = useMemo(() => kycRows.filter((row) => row.daysLeft === 0), [kycRows]);

  const callLog = useMemo(
    () => buildCallLog(calls, clients ?? [], isPrivate),
    [calls, clients, isPrivate],
  );

  // Arriving from a sub-page — Call Log's back button, or the breadcrumb —
  // otherwise inherits that page's scroll offset and opens partway down.
  useScrollTopOnChange([]);

  const { railRef, railTop } = useStickyRailTop();

  // Resolved once here rather than per row: the queue, not the row, is the
  // thing that knows every client it mentions.
  const clientNames = useMemo(
    () => new Map(clients.map((c) => [c.id, maskName(c.name, isPrivate)])),
    [clients, isPrivate],
  );

  // `replace`, not `push` — narrowing a list shouldn't fill history with
  // entries the user has to click back through to leave the page.
  const updateQuery = useCallback(
    (updates: Record<string, string | null>) =>
      setQueryState(withQuery(PATH, searchParams, updates), "replace"),
    [searchParams],
  );

  const { totalAum } = useMemo(() => getClientTotals(clients ?? []), [clients]);
  const kycSoon = useMemo(() => live.filter((i) => !i.done && i.source === "kyc").length, [live]);

  const openKycAll = useCallback(() => setKycAllOpen(true), []);
  const openClients = useCallback(() => setClientsOpen(true), []);
  const openAsset = useCallback(() => setAssetOpen(true), []);

  const tiles: StatTile[] = useMemo(
    () => [
      {
        id: "clients",
        label: t.commandCenter.statTiles.clients,
        value: clients?.length ?? 0,
        tone: "violet",
        icon: "users",
        onClick: openClients,
      },
      {
        id: "aum",
        label: t.commandCenter.statTiles.totalAum,
        value: totalAum,
        tone: "green",
        icon: "coins",
        formatValue: formatAumThb,
        onClick: openAsset,
      },
      {
        id: "kyc",
        label: t.commandCenter.kyc.title,
        value: kycSoon,
        tone: "warning",
        icon: "kyc",
        onClick: openKycAll,
      },
    ],
    [clients, totalAum, kycSoon, openKycAll, openClients, openAsset, t],
  );

  if (isLoading) return <DashboardSkeleton />;
  // Without the client list nothing on this page means anything.
  if (clientsResource.error) return <ErrorState onRetry={clientsResource.retry} />;

  return (
    <>
      <div className="flex flex-col gap-4 xl:gap-5">
        {/* Main + right rail — greeting and stat tiles live in the work column
            only, so their width matches the NBA card below. The calendar sits
            at the top of the right rail, level with the greeting, like the
            fitness-dashboard reference. */}
        <div className="dashboard-split grid grid-cols-1 gap-4 xl:items-start xl:gap-5">
          <div className="row-start-2 flex min-w-0 flex-col gap-4 xl:col-start-1 xl:row-start-1 xl:gap-5">
            {/* Flex, not grid: `system-one` ships an unlayered `.grid-cols-1` that
                wins over responsive `grid-cols-*` and keeps this row stacked. */}
            <div className="flex flex-col gap-4 sm:flex-row sm:items-stretch xl:gap-5">
              <div className="flex min-h-[96px] min-w-0 flex-[8] flex-col">
                <GreetingCard
                  name={currentIc.name.split(" ")[0]}
                  today={today}
                  minutes={todayPreview}
                />
              </div>

              <div className="flex min-h-[96px] min-w-0 flex-[17] flex-col">
                <StatTiles tiles={tiles} compact />
              </div>
            </div>

            {/* Stacked — each card full width. Flex not grid for the reason the
                hero row gives about `system-one`'s `.grid-cols-1`. */}
            <div className="flex flex-col gap-4 xl:gap-5">
              <Card variant="default" className="gap-4">
                {riskError ? (
                  <ErrorState
                    size="compact"
                    title={t.commandCenter.risk.loadError}
                    onRetry={retryRisk}
                  />
                ) : (
                  <RiskAlertsPanel
                    rows={riskRows}
                    onAcknowledge={acknowledgeRisk}
                    category={riskCategory}
                    onCategoryChange={(next) =>
                      updateQuery({ riskCat: next === "all" ? null : next })
                    }
                    severity={riskSeverity}
                    onSeverityChange={(next) => updateQuery({ risk: next })}
                  />
                )}
              </Card>

              <NbaComingSoonCard rows={nbaRows} message={NBA_MESSAGE_BOOK} onDismiss={dismissNba} />
            </div>
          </div>

          {/* Sticky from `xl`, where the two columns actually sit side by side.

              The work column runs much longer than the rail, so left alone the
              rail scrolls away and leaves a tall empty gutter beside it.

              `top`, not `bottom`. A sticky box only ever holds in one
              direction: `bottom` is what keeps a footer or a toolbar on screen
              as you scroll *up*, and on a sidebar it does nothing on the way
              down, which is the only direction that matters here. `top` is what
              holds a column in place while the content beside it keeps going.

              The three rail cards come to less than a viewport between them, so
              pinning the head keeps the whole rail — calendar included — in
              view. An earlier attempt capped the height and gave the rail its
              own scrollbar to guard against the opposite case; that made the
              page two surfaces scrolling against each other and squashed the
              cards into one another, and is not worth re-introducing for a
              rail this size.

              `xl:items-start` on the grid above is what makes this work at all:
              a grid item stretches to the row height by default, and an item as
              tall as its own track has nowhere to stick to.

              The wrapper stretches to the work column's height while the aside
              inside keeps its natural height — so sticky still has a shorter
              box to pin, and at scroll end the aside's last card lands on the
              same baseline as the work column's last card. */}
          <div className="dashboard-rail row-start-1 w-full min-w-0 self-stretch xl:col-start-2 xl:row-start-1">
            <aside
              ref={railRef}
              style={{ top: railTop }}
              className="flex w-full flex-col gap-4 xl:sticky xl:gap-5"
            >
              {/* Today's reminders first, then the month, then call log. */}
              <Card variant="default" className="gap-4">
                {notesError ? (
                  <ErrorState
                    size="compact"
                    title={t.commandCenter.reminders.loadError}
                    onRetry={retryNotes}
                  />
                ) : (
                  <RemindersPanel
                    dayItems={dayReminders}
                    kycItems={todayKyc}
                    clientNames={clientNames}
                    onOpen={openDayItem}
                  />
                )}
              </Card>

              <Card variant="default" className="gap-4">
                <CalendarFeedNotice feed={viewMonthFeedResource} />
                <MiniCalendar
                  viewDate={viewDate}
                  today={today}
                  remindersByDay={monthReminders}
                  clientNames={clientNames}
                  onOpen={openDayItem}
                  onMonthChange={(delta) =>
                    updateQuery({
                      month: monthOffset + delta === 0 ? null : String(monthOffset + delta),
                    })
                  }
                />
              </Card>

              <Card variant="default" className="gap-4">
                <CallLogPanel rows={callLog} limit={CALL_LOG_ROW_LIMIT} />
              </Card>
            </aside>
          </div>
        </div>
      </div>

      <KycAlertsPanel
        rows={kycRows}
        inlineDays={KYC_INLINE_DAYS}
        allOpen={kycAllOpen}
        onAllOpenChange={setKycAllOpen}
        showInline={false}
      />

      <ClientListModal
        open={clientsOpen}
        clients={clients ?? []}
        onClose={() => setClientsOpen(false)}
      />

      <AssetSummaryModal
        open={assetOpen}
        clients={clients ?? []}
        onClose={() => setAssetOpen(false)}
      />

      {modals}
    </>
  );
}

/**
 * Mirrors the shape above, so the page doesn't jump when the data arrives.
 * Bound to `useClientsResource().isLoading`, which is `false` today and starts
 * going `true` the moment that hook is given a real endpoint — see
 * `@/hooks/use-api`.
 */
function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-4 xl:gap-5">
      <div className="dashboard-split grid grid-cols-1 gap-4 xl:items-start xl:gap-5">
        <div className="row-start-2 flex min-w-0 flex-col gap-4 xl:col-start-1 xl:row-start-1 xl:gap-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-stretch xl:gap-5">
            <Skeleton className="min-h-[96px] flex-[8] rounded-2xl" />
            <Skeleton className="min-h-[96px] flex-[17] rounded-2xl" />
          </div>
          {/* AI Next Best Actions, then Proactive Compliance Alerts */}
          <div className="flex flex-col gap-4 xl:gap-5">
            <Card variant="default" className="gap-4">
              <Skeleton className="h-7 w-52" />
              <Skeleton className="min-h-[400px] rounded-xl" />
            </Card>
            <Card variant="default" className="gap-4">
              <Skeleton className="h-7 w-56" />
              <Skeleton className="h-7 w-[300px] rounded-full" />
              {/* A row is three lines and a button now — 108px — and there
                  is no "ดูอีก N รายการ" row under them any more. */}
              {Array.from({ length: RISK_ALERT_ROWS_BEFORE_SCROLL }).map((_, i) => (
                <Skeleton key={i} className="h-[108px] rounded-xl" />
              ))}
            </Card>
          </div>
        </div>
        <div className="dashboard-rail row-start-1 w-full min-w-0 self-stretch xl:col-start-2 xl:row-start-1">
          <aside className="flex w-full flex-col gap-4 xl:gap-5">
            {/* Reminders */}
            <Card variant="default" className="gap-4">
              <Skeleton className="h-7 w-40" />
              {Array.from({ length: REMINDER_ROW_LIMIT }).map((_, i) => (
                <Skeleton key={i} className="h-[74px] rounded-xl" />
              ))}
              <Skeleton className="h-[44px] rounded-xl" />
            </Card>
            {/* Calendar */}
            <Card variant="default" className="gap-4">
              <Skeleton className="h-7 w-32" />
              <Skeleton className="h-[248px] rounded-xl" />
            </Card>
            {/* Call Log */}
            <Card variant="default" className="gap-4">
              <Skeleton className="h-7 w-32" />
              {Array.from({ length: CALL_LOG_ROW_LIMIT }).map((_, i) => (
                <Skeleton key={i} className="h-[84px] rounded-2xl" />
              ))}
              <Skeleton className="h-[44px] rounded-xl" />
            </Card>
          </aside>
        </div>
      </div>
    </div>
  );
}
