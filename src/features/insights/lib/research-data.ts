import { mockAnalysts } from "@/mocks/mock-data";
import type { Analyst } from "@/types/research";

/**
 * The Research tab's mock feed — published reports and the analyst directory.
 * Read through `useResearch` (`@/hooks/use-catalog`), not imported by screens.
 */

export type ResearchItem = {
  id: string;
  date: string;
  category: string;
  title: string;
  /** The tickers the report covers — how a stock's own Research tab finds it. */
  symbols?: string[];
  /** The report's own PDF. http mode only — mock mode opens {@link RESEARCH_PDF_URL}. */
  pdfHref?: string;
};

/**
 * The Research categories, in the order the filter lists them (mock mode; http
 * mode reads `GET /insights/research-categories`). A report may carry a
 * category that isn't listed ("Wealth Signal") — it shows under "all" only.
 */
export const RESEARCH_CATEGORY_NAMES = [
  "Wealth Designs Daily",
  "Chart Perspective Morning",
  "Chart Perspective Afternoon",
  "Derivative",
  "บทวิเคราะห์หุ้นรายตัว",
  "บทวิเคราะห์อุตสาหกรรม",
  "ความเห็นนักวิเคราะห์",
  "Theme Strategy",
  "Trading Portfolio",
  "Wealth Compass",
  "ELN Pick",
  "Technical Trading Portfolio",
  "SBL IDEA",
  "Top 5 DCA",
  "Yuanta Universe",
  "เอกสารการสัมมนา",
  "จับข่าวมาเล่าหุ้น",
  "Yuanta Global Wealth",
  "Commodities Highlight",
  "Power Investing",
] as const;

/** Every report opens the same sample PDF until there is a document store. */
export const RESEARCH_PDF_URL = "/mock-reports/sample-report.pdf";

export const MOCK_RESEARCH: ResearchItem[] = [
  {
    id: "r24",
    date: "03/08/2569",
    category: "บทวิเคราะห์หุ้นรายตัว",
    title: "BDMS - Maintain BUY, TP 185 บาท: Medical Tourism Recovery Supports 2H26 Growth",
    symbols: ["BDMS"],
  },
  { id: "r01", date: "03/08/2569", category: "Derivative", title: "DERIVATIVES - AFTERNOON" },
  {
    id: "r02",
    date: "03/08/2569",
    category: "Yuanta Global Wealth",
    title: "Global Insights - Cancelled Attacks on Iran: Unlocking Energy Market Overhang",
  },
  {
    id: "r03",
    date: "03/08/2569",
    category: "Chart Perspective Afternoon",
    title: "TECHNICAL - BDMS, LH, M",
    symbols: ["BDMS", "LH", "M"],
  },
  {
    id: "r04",
    date: "03/08/2569",
    category: "จับข่าวมาเล่าหุ้น",
    title: "จับข่าวมาเล่าหุ้น - ENERGY, BANPU, TLI, TASCO",
    symbols: ["BANPU", "TLI", "TASCO"],
  },
  {
    id: "r05",
    date: "03/08/2569",
    category: "Wealth Designs Daily",
    title: "Sentiment การลงทุนยังดีในช่วงสั้น แนะนำสะสม CBG, SJWD, TASCO, JMART",
    symbols: ["CBG", "SJWD", "TASCO", "JMART"],
  },
  {
    id: "r06",
    date: "03/08/2569",
    category: "Wealth Signal",
    title:
      "WEALTH SIGNAL - The Pullback Has a Purpose: Repricing Risk, Revealing the Winners - Part 2",
  },
  {
    id: "r07",
    date: "03/08/2569",
    category: "Wealth Signal",
    title:
      "WEALTH SIGNAL - The Pullback Has a Purpose: Repricing Risk, Revealing the Winners - Part 1",
  },
  {
    id: "r08",
    date: "03/08/2569",
    category: "Chart Perspective Morning",
    title: "TECHNICAL - STA, HMPRO, JMART, SISB, SAMART, CKP",
    symbols: ["STA", "HMPRO", "JMART", "SISB", "SAMART", "CKP"],
  },
  {
    id: "r09",
    date: "03/08/2569",
    category: "Power Investing",
    title: "POWER INVESTING - CBG, SJWD, TASCO",
    symbols: ["CBG", "SJWD", "TASCO"],
  },
  {
    id: "r10",
    date: "03/08/2569",
    category: "Top 5 DCA",
    title: "TOP 5 DCA - GULF, SJWD, TASCO, ITC, MTC",
    symbols: ["GULF", "SJWD", "TASCO", "ITC", "MTC"],
  },
  {
    id: "r11",
    date: "02/08/2569",
    category: "Wealth Designs Daily",
    title: "Market Wrap - SET ปรับตัวขึ้น นำโดยกลุ่มพลังงานและธนาคาร",
  },
  {
    id: "r25",
    date: "02/08/2569",
    category: "บทวิเคราะห์อุตสาหกรรม",
    title: "Sector Report: Thai Healthcare - Defensive Growth with Fly-in Patient Upside",
    symbols: ["BDMS", "BH", "BCH", "CHG"],
  },
  {
    id: "r12",
    date: "02/08/2569",
    category: "Theme Strategy",
    title: "THEME STRATEGY - AI Infrastructure Play: Data Center & Power",
  },
  {
    id: "r13",
    date: "02/08/2569",
    category: "Trading Portfolio",
    title: "TRADING PORTFOLIO UPDATE - สัปดาห์ที่ 31/2569",
  },
  {
    id: "r14",
    date: "02/08/2569",
    category: "Commodities Highlight",
    title: "COMMODITIES HIGHLIGHT - Gold & Oil Outlook Q3/2026",
  },
  {
    id: "r15",
    date: "01/08/2569",
    category: "Wealth Compass",
    title: "WEALTH COMPASS - Asset Allocation Monthly: สิงหาคม 2569",
  },
  {
    id: "r16",
    date: "01/08/2569",
    category: "ELN Pick",
    title: "ELN PICK - DELTA, AOT, PTT: Attractive Entry for Structured Products",
    symbols: ["DELTA", "AOT", "PTT"],
  },
  {
    id: "r17",
    date: "01/08/2569",
    category: "SBL IDEA",
    title: "SBL IDEA - Short Selling Opportunity: GULF, INTUCH",
    symbols: ["GULF", "INTUCH"],
  },
  {
    id: "r18",
    date: "01/08/2569",
    category: "Yuanta Universe",
    title: "YUANTA UNIVERSE - Monthly Model Portfolio Rebalancing",
  },
  {
    id: "r19",
    date: "01/08/2569",
    category: "ความเห็นนักวิเคราะห์",
    title: "Daily Morning Note - Macro Outlook & Stock Picks",
  },
  {
    id: "r20",
    date: "31/07/2569",
    category: "บทวิเคราะห์หุ้นรายตัว",
    title: "PTTEP - Maintain BUY, TP 155 บาท: Strong Cash Flow Despite Oil Weakness",
    symbols: ["PTTEP"],
  },
  {
    id: "r21",
    date: "31/07/2569",
    category: "บทวิเคราะห์อุตสาหกรรม",
    title: "Sector Report: Thai Banking Sector - Asset Quality Improvement Ahead",
    symbols: ["BBL", "KTB", "KBANK", "SCB"],
  },
  {
    id: "r22",
    date: "31/07/2569",
    category: "Technical Trading Portfolio",
    title: "TECHNICAL TRADING - Buy Signals: ADVANC, CPALL, GULF",
    symbols: ["ADVANC", "CPALL", "GULF"],
  },
  {
    id: "r23",
    date: "30/07/2569",
    category: "เอกสารการสัมมนา",
    title: "Wealth Seminar: Navigating Volatility in Global Markets - สไลด์ประกอบการสัมมนา",
  },
];

export type ResearchFeed = {
  reports: ResearchItem[];
  analysts: Analyst[];
  /** The filter's categories, in order. */
  categories: readonly string[];
};

/** One object, built once, so the resource hands back a stable reference. */
export const RESEARCH_FEED: ResearchFeed = {
  reports: MOCK_RESEARCH,
  analysts: mockAnalysts,
  categories: RESEARCH_CATEGORY_NAMES,
};

/** Years between the Buddhist and Gregorian calendars. Only for reading the
 *  feed's stored strings — display goes through `@/i18n/format`. */
const BUDDHIST_ERA_OFFSET = 543;

/** A report's stored `dd/mm/yyyy` (Buddhist Era, as the feed sends it) as day,
 *  month and Gregorian year. */
function researchDateParts(item: ResearchItem): { day: number; month: number; year: number } {
  const [day, month, beYear] = item.date.split("/").map(Number);
  return { day, month, year: beYear - BUDDHIST_ERA_OFFSET };
}

/** The report's date, for formatting with `formatDate`. */
export function researchDate(item: ResearchItem): Date {
  const { day, month, year } = researchDateParts(item);
  return new Date(Date.UTC(year, month - 1, day));
}

/** Whether the report is dated on this calendar day (a date picker's value). */
export function isResearchOn(item: ResearchItem, day: Date): boolean {
  const parts = researchDateParts(item);
  return (
    parts.day === day.getDate() &&
    parts.month === day.getMonth() + 1 &&
    parts.year === day.getFullYear()
  );
}

/** The reports that cover one ticker, newest first as the feed already is. */
export function reportsForSymbol(reports: ResearchItem[], symbol: string): ResearchItem[] {
  return reports.filter((r) => r.symbols?.includes(symbol));
}
