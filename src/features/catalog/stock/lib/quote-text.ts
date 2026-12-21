/**
 * Market figures as the Stock screens print them — the backend sends numbers
 * ("1320.45", 0.61), the screens show the fixture's text ("1,320.45", "+0.61%").
 */

import { formatDecimal, formatInteger } from "@/lib/format/number";
import type { Trend } from "./stock-data";

const decimalsOf = (text: string) => Math.max(2, text.split(".")[1]?.length ?? 0);

/** "1320.45" → "1,320.45" — at least two decimals, as many as the feed sends. */
export function priceText(price: string): string {
  return formatDecimal(Number(price), decimalsOf(price));
}

/** "8.05" → "+8.05" · "-0.56" → "-0.56" · "0" → "0.00". */
export function changeText(change: string): string {
  const n = Number(change);
  const body = formatDecimal(Math.abs(n), decimalsOf(change));
  return n > 0 ? `+${body}` : n < 0 ? `-${body}` : body;
}

/** 0.61 → "+0.61%" · -20 → "-20.00%" · 0 → "0.00%". */
export function percentText(pct: number): string {
  const body = `${formatDecimal(Math.abs(pct), 2)}%`;
  return pct > 0 ? `+${body}` : pct < 0 ? `-${body}` : body;
}

export const trendOf = (pct: number): Trend => (pct > 0 ? "up" : pct < 0 ? "down" : "flat");

/** 31100000 → "31.10M" · 1572000000 → "1.57B" · 3129800 under a million stays "3,129,800"-style. */
export function compactText(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e12) return `${formatDecimal(value / 1e12, 2)}T`;
  if (abs >= 1e9) return `${formatDecimal(value / 1e9, 2)}B`;
  if (abs >= 1e6) return `${formatDecimal(value / 1e6, 2)}M`;
  return formatInteger(value);
}
