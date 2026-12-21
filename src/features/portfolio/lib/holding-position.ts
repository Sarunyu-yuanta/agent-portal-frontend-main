import { formatThbDecimal, parseAmount } from "@/lib/client-utils";
import type {
  AssetAccountDetail,
  AssetClassKey,
  HoldingItem,
  PositionSummary,
} from "@/types/portfolio";

/**
 * The summary a holding's card unfolds to, in the terms its asset class is
 * read in. Every class derives cost from the same two inputs — `value` (market
 * value, THB) less `changeAmount` (unrealized P/L, THB) — and then states it
 * the way that market quotes it: a bond per 100 of face value, a US stock in
 * dollars, a fund per unit against its NAV, a future in index points.
 */
function computePosition(
  item: HoldingItem,
  assetClass: AssetClassKey,
): PositionSummary | undefined {
  if (item.quantity == null || item.quantity === 0) return undefined;

  const qty = item.quantity;
  const marketValue = parseAmount(item.value);
  const pl = parseAmount(item.changeAmount);
  const costAmount = marketValue - pl;
  const num = (n: number) => formatThbDecimal(n);
  const count = qty.toLocaleString("en-US");
  const pct = (n: number) => `${n.toFixed(2)}%`;

  switch (assetClass) {
    case "fixed-income": {
      const bond = item.bond;
      if (!bond) break;
      const faceValue = qty * bond.parPerUnit;
      return {
        fields: [
          { id: "faceValue", value: num(faceValue) },
          { id: "units", value: count },
          { id: "couponRate", value: pct(bond.couponRate) },
          { id: "maturityDate", date: bond.maturityDate },
          { id: "ytm", value: pct(bond.ytm) },
          { id: "accruedInterest", value: num(bond.accruedInterest) },
          { id: "avgCostPer100", value: num((costAmount / faceValue) * 100) },
          { id: "marketPricePer100", value: num((marketValue / faceValue) * 100) },
        ],
      };
    }
    case "global-equity": {
      const fx = item.global?.fxRate;
      if (!fx) break;
      return {
        fields: [
          { id: "avgCostUsd", value: num(costAmount / fx / qty) },
          { id: "marketPriceUsd", value: num(marketValue / fx / qty) },
          { id: "quantity", value: count },
          { id: "fxRate", value: num(fx) },
          { id: "marketValueUsd", value: num(marketValue / fx) },
          { id: "marketValue", value: num(marketValue) },
        ],
      };
    }
    case "mutual-fund":
      return {
        fields: [
          { id: "avgCostPerUnit", value: num(costAmount / qty) },
          { id: "nav", value: num(marketValue / qty) },
          ...(item.fund ? [{ id: "navDate" as const, date: item.fund.navDate }] : []),
          { id: "units", value: count },
          { id: "costAmount", value: num(costAmount) },
          { id: "marketValue", value: num(marketValue) },
        ],
      };
    case "derivatives": {
      const der = item.derivative;
      if (!der) break;
      // P/L = (settle − avg) × multiplier × contracts, sign flipped for a short.
      const perPoint = der.multiplier * qty * (der.side === "long" ? 1 : -1);
      return {
        fields: [
          { id: "side", side: der.side },
          { id: "contracts", value: count },
          { id: "avgPrice", value: num(der.settlementPrice - pl / perPoint) },
          { id: "settlementPrice", value: num(der.settlementPrice) },
          { id: "multiplier", value: der.multiplier.toLocaleString("en-US") },
          { id: "unrealizedPl", value: item.changeAmount },
        ],
      };
    }
    case "cash":
      return undefined;
    default:
      break;
  }

  // Thai equity, and any holding missing the terms its class needs.
  return {
    fields: [
      { id: "avgCost", value: num(costAmount / qty) },
      { id: "currentPrice", value: num(marketValue / qty) },
      { id: "costAmount", value: num(costAmount) },
      { id: "marketValue", value: num(marketValue) },
      { id: "quantity", value: count },
    ],
  };
}

/** Fills in each holding's position summary (unless it already has one). */
export function enrichDetailWithPositions(detail: AssetAccountDetail): AssetAccountDetail {
  return {
    ...detail,
    sections: detail.sections.map((section) => ({
      ...section,
      items: section.items.map((item) => ({
        ...item,
        position: item.position ?? computePosition(item, section.assetClass),
      })),
    })),
  };
}
