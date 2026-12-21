const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const BANGKOK_MS = 7 * 60 * 60 * 1000;

/**
 * An instant as the catalogue stamps it, in Bangkok time —
 * "10 Sep 2026 - 09:00" (`short`) or "10 September 2026 - 09:00" (`long`).
 */
export function catalogStamp(iso: string, form: "short" | "long" = "short"): string {
  const at = new Date(Date.parse(iso) + BANGKOK_MS);
  if (Number.isNaN(at.getTime())) return "-";
  const month = (form === "long" ? MONTHS_LONG : MONTHS_SHORT)[at.getUTCMonth()];
  const hh = String(at.getUTCHours()).padStart(2, "0");
  const mm = String(at.getUTCMinutes()).padStart(2, "0");
  return `${at.getUTCDate()} ${month} ${at.getUTCFullYear()} - ${hh}:${mm}`;
}
