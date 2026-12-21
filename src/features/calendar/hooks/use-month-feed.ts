"use client";

import { useEndpoint } from "@/lib/api/endpoint";
import type { Resource } from "@/lib/api/resource";
import {
  calendarMonthEndpoint,
  EMPTY_MONTH_FEED,
  monthKey,
  type MonthFeed,
} from "@/features/calendar/api/calendar.api";

/**
 * The market feed for the month `month` falls in (tier Daily — no polling).
 * Empty until it arrives: the notes on the same days show meanwhile.
 */
export function useMonthFeed(month: Date): Resource<MonthFeed> {
  return useEndpoint(calendarMonthEndpoint, [monthKey(month)], { fallback: EMPTY_MONTH_FEED });
}
