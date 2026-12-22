import type { HouseViewStrategy } from "@/types/research";

/** Same placeholder the Research tab serves — the app has no real report files. */
export const FULL_REPORT_PDF_URL = "/mock-reports/sample-report.pdf";

/** English on purpose — it names the downloaded file. */
function periodBadgeLabel(period: string) {
  return period === "monthly" ? "Monthly" : "Weekly";
}

/** `House-View-Weekly-22–26-มิถุนายน-2569.pdf` — one file per edition. */
function reportFileName(period: string, periodLabel: string) {
  const label = periodLabel.trim().replace(/\s+/g, "-");
  return `House-View-${periodBadgeLabel(period)}-${label}.pdf`;
}

/**
 * Downloads a strategy's edition PDF — the group header's "Download PDF" and the
 * article page's "ดู PDF ฉบับเต็ม". http mode: the edition's own PDF, through
 * the BFF. Mock mode: a sample file, named after the edition.
 */
export function downloadEditionPdf(strategy: {
  period: string;
  periodLabel: string;
  pdf?: HouseViewStrategy["pdf"];
}) {
  const a = document.createElement("a");
  a.href = strategy.pdf?.href ?? FULL_REPORT_PDF_URL;
  a.download = strategy.pdf?.fileName ?? reportFileName(strategy.period, strategy.periodLabel);
  a.click();
}
