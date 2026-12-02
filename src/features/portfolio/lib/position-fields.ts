import { formatDate } from "@/i18n/format";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/th";
import type { PositionField, PositionFieldId, PositionSummary } from "@/types/portfolio";

/** Printed for a field the position has no value for. */
const NO_VALUE = "—";

/** What a position cell prints. Dates and a future's side are formatted here,
 *  in the reader's language, rather than baked into the data. */
export function positionFieldText(field: PositionField, t: Dictionary, locale: Locale): string {
  if (field.date) return formatDate(locale, field.date);
  if (field.side) return t.client.assets.positionSide[field.side];
  return field.value ?? NO_VALUE;
}

/** The cost figure each class is quoted in, in order of preference — the one a
 *  card's header repeats as "ราคาทุนเฉลี่ย …" under the market value. */
const HEADLINE_COST: PositionFieldId[] = [
  "avgCost",
  "avgCostUsd",
  "avgCostPerUnit",
  "avgCostPer100",
  "avgPrice",
];

export function headlineAvgCost(position: PositionSummary | undefined): string | undefined {
  if (!position) return undefined;
  for (const id of HEADLINE_COST) {
    const field = position.fields.find((f) => f.id === id);
    if (field?.value) return field.value;
  }
  return undefined;
}
