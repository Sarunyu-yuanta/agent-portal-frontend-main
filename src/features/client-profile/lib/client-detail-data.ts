import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/th";
import { formatDate } from "@/i18n/format";
/**
 * Client 360 detail — static data and helpers.
 *
 * ─── Backend handoff ─────────────────────────────────────────────────────────
 * `IMPORTANT_FORMS` is the mock's list; http mode reads each client's forms
 * from `GET /clients/{id}/kyc` (title and description stay the UI's). "Last
 * contact" is derived from the call log here; the backend may return it directly.
 */

import { mockClients, mockClientDetails, mockKYCData } from "@/mocks/mock-data";
import type { CallLogEntry } from "@/types/call-log";
import type { Client } from "@/types/client";

/** Per-client detail keyed by client id, aligned with the client roster. */
export const clientDetailById = Object.fromEntries(
  mockClients.map((c) => [c.id, mockClientDetails[c.id]]),
);

/** Re-exported so this stays the one import for Client 360 detail data; the
 *  palette itself lives with the donut that draws it. */
export { ALLOCATION_COLORS } from "@/components/charts/AllocationDonut";

export type HoldingsSortKey = "value" | "pnlPct" | "pct" | null;

/** Human "last contact" label derived from the most recent call log. */
export function lastContactFromCallLogs(logs: CallLogEntry[]): string {
  if (logs.length === 0) return "No contact";
  const MONTHS: Record<string, number> = {
    Jan: 0,
    Feb: 1,
    Mar: 2,
    Apr: 3,
    May: 4,
    Jun: 5,
    Jul: 6,
    Aug: 7,
    Sep: 8,
    Oct: 9,
    Nov: 10,
    Dec: 11,
  };
  const parsed = logs
    .map((log) => {
      const [d, m, y] = log.date.split(" ");
      return new Date(Number(y), MONTHS[m] ?? 0, Number(d));
    })
    .filter((d) => !isNaN(d.getTime()));
  if (parsed.length === 0) return "No contact";
  const latest = new Date(Math.max(...parsed.map((d) => d.getTime())));
  const now = new Date();
  const days = Math.floor((now.getTime() - latest.getTime()) / (1000 * 60 * 60 * 24));
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  if (days < 14) return "1 week ago";
  if (days < 30) return `${Math.floor(days / 7)} weeks ago`;
  return `${Math.floor(days / 30)} months ago`;
}

/**
 * When this client's KYC lapses — from the date the client list carries
 * (`Client.kycNextReview`: `kycNextReviewDue` in http mode, `kyc-data.json` in
 * mock mode). `null` when there is no KYC record (the mock roster has one such
 * client, 110008) or no review is due within the list's window.
 *
 * `daysLeft` is derived from the date rather than read from a stored day count:
 * a count is stale the moment it's serialised, and deriving keeps every KYC
 * surface saying the same number.
 */
export function clientKycExpiry(client: Pick<Client, "kycNextReview">): KycExpiry | null {
  return kycExpiryOf(client.kycNextReview ?? null);
}

/**
 * {@link clientKycExpiry} by id, from the KYC fixture. Only the order
 * requirements still use it (Orders domain, mock only) — everything with a
 * `Client` in hand reads the client's own date.
 */
export function kycExpiry(clientId: string): KycExpiry | null {
  return kycExpiryOf(mockKYCData.find((k) => k.clientId === clientId)?.nextReview ?? null);
}

export type KycExpiry = {
  /** `nextReview` as sent (an ISO day). Format it with {@link formatKycDate}. */
  date: string;
  /** `null` when the date couldn't be parsed, so there is no countdown to show. */
  daysLeft: number | null;
  /** Within 30 days — the window Client 360's "KYC ครบกำหนด" card also uses. */
  dueSoon: boolean;
  /** Within a week, where "due soon" stops being a heads-up. */
  urgent: boolean;
};

/**
 * {@link kycExpiry} from a date already in hand (the KYC tab's own endpoint).
 * `null` when there is no KYC record.
 */
export function kycExpiryOf(nextReview: string | null): KycExpiry | null {
  if (nextReview === null) return null;

  const parsed = new Date(nextReview);
  if (isNaN(parsed.getTime())) {
    // Show whatever the backend sent rather than inventing a countdown off a
    // date we couldn't read, or rendering "in NaN days".
    return { date: nextReview, daysLeft: null, dueSoon: false, urgent: false };
  }

  // Both floored to midnight UTC so the difference counts calendar days rather
  // than hours-since-now, which would make "due today" flip mid-afternoon.
  const startOfDay = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const now = new Date();
  const daysLeft = Math.round(
    (startOfDay(parsed) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000,
  );

  return {
    date: nextReview,
    daysLeft,
    dueSoon: daysLeft < 30,
    urgent: daysLeft <= 7,
  };
}

/**
 * A KYC date for display — `15 ธ.ค. 2569` / `15 Dec 2026`. A value that won't
 * parse is shown as sent rather than as "Invalid Date".
 */
export function formatKycDate(date: string, locale: Locale): string {
  return Number.isNaN(new Date(date).getTime()) ? date : formatDate(locale, date, "short");
}

/**
 * The KYC expiry as one sentence, for the profile's identity bar, the
 * Dashboard queue, the bell and the calendar — one helper so the surfaces word
 * the same deadline the same way.
 *
 * `null` when there is no expiry to show — the caller drops the whole line
 * rather than printing a countdown to nothing.
 */
export function kycExpiryLabel(
  expiry: KycExpiry | null,
  t: Dictionary,
  locale: Locale,
): string | null {
  if (!expiry) return null;

  const { date, daysLeft } = expiry;
  const m = t.dates.kyc;
  // Unparseable `nextReview` — show the date as sent rather than a countdown
  // derived from a value we couldn't read.
  if (daysLeft === null) return m.expiresOn(formatKycDate(date, locale));
  if (daysLeft < 0) return m.expiredDays(Math.abs(daysLeft));
  if (daysLeft === 0) return m.expiresToday;
  return m.expiresIn(daysLeft);
}

export type FormStatus = "done" | "pending" | "not-done" | "oncoming" | null;

/** A form's id — its key in `t.client.kyc.forms`, which holds its title and description. */
export type ImportantFormId =
  | "wealthDeclaration"
  | "fatcaCrs"
  | "w8ben"
  | "knowledgeAssessment"
  | "bondKnowledgeTest"
  | "suitabilityTest";

/** One of the client's important forms, as the KYC tab shows it. */
export type ImportantForm = {
  id: ImportantFormId;
  /** Last-updated date, as shown (`"24 Jul 2024"`); `"—"` when never updated. */
  updatedAt: string;
  status: FormStatus;
};

/** The same six for every client in mock mode — http mode reads them per client. */
export const IMPORTANT_FORMS: ImportantForm[] = [
  { id: "wealthDeclaration", updatedAt: "24 Jul 2024", status: "done" },
  { id: "fatcaCrs", updatedAt: "24 Jul 2024", status: "pending" },
  { id: "w8ben", updatedAt: "24 Jul 2024", status: "done" },
  { id: "knowledgeAssessment", updatedAt: "24 Jul 2024", status: "not-done" },
  { id: "bondKnowledgeTest", updatedAt: "24 Jul 2024", status: "not-done" },
  { id: "suitabilityTest", updatedAt: "24 Jul 2024", status: "oncoming" },
];
