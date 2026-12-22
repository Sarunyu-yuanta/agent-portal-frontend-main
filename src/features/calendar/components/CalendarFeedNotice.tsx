"use client";

import { StaleBanner } from "@/components/ui/empty-state";
import type { MonthFeed } from "@/features/calendar/api/calendar.api";
import { useT } from "@/i18n/I18nProvider";
import type { Resource } from "@/lib/api/resource";

/**
 * Says the market feed on the calendar is incomplete — a part the BFF could
 * not read (`unavailable`), or the month's feed failing outright — so an empty
 * day is not taken for a day with nothing on it (Q-NC-11). Nothing when the
 * feed is whole, which is always in mock mode.
 */
export function CalendarFeedNotice({
  feed,
  className,
}: {
  feed: Resource<MonthFeed>;
  className?: string;
}) {
  const t = useT();
  const parts = feed.error ? [] : (feed.data.unavailable ?? []);
  if (!feed.error && !feed.isStale && parts.length === 0) return null;
  const names = parts.map(
    (part) => t.planner.feedParts[part as keyof typeof t.planner.feedParts] ?? part,
  );
  return (
    <div className={className}>
      <StaleBanner
        message={
          names.length
            ? t.planner.feedPartsUnavailable(names.join(", "))
            : t.planner.feedUnavailable
        }
        onRetry={feed.retry}
      />
    </div>
  );
}
