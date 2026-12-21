/**
 * Client Hub domain layer — pure derivations over the client list.
 *
 * ─── Backend handoff ─────────────────────────────────────────────────────────
 * Everything here is computed on the client TODAY from the mock data. Each
 * function's doc notes which API field should supply the value once a real
 * backend exists, so this file doubles as the spec for what the Client Hub
 * endpoints must return. The liabilities figure below is a placeholder with no
 * real source:
 *   • LIABILITIES_MULTIPLIER (see @/lib/client-utils) — total liabilities
 * Replace it with a real per-client figure from the backend.
 */

import { mockClientDetails } from "@/mocks/mock-data";
import { clientKycExpiry } from "@/features/client-profile/lib/client-detail-data";
import { ALLOCATION_SLICES } from "@/features/portfolio/components/AssetSummarySection";
import { ASSET_CLASS, LIABILITIES_MULTIPLIER, displayAssetLabel } from "@/lib/client-utils";
import type { Dictionary } from "@/i18n/dictionaries/th";
import { getNineBoxCell } from "@/features/client-hub/components/NineBoxTab";
import type { ProductSortKey, SortKey } from "./types";
import type { Client } from "@/types/client";
import type { ProductHolder, ProductRow } from "@/types/portfolio";

/** Allocation slices for a client, falling back to the default mix. */
function slicesFor(client: Client) {
  const detail = mockClientDetails[client.id];
  return detail?.assetSummary?.allocationSlices?.length
    ? detail.assetSummary.allocationSlices
    : ALLOCATION_SLICES;
}

/**
 * THB a client holds in one asset class = AUM × (slice percent / 100).
 * Backend: expose per-client, per-asset-class amounts directly so the UI does
 * not have to re-derive them from percentages.
 */
export function getClientSliceAmount(client: Client, label: string): number {
  const pct = slicesFor(client).find((s) => s.label === label)?.percent ?? 0;
  return client.aum * (pct / 100);
}

/** Sortable value for a client column. Strings sort lexically, numbers numerically. */
export function getSortValue(client: Client, key: SortKey): number | string {
  switch (key) {
    case "id":
      return client.id;
    case "name":
      return client.name;
    case "aum":
      return client.aum;
    case "thaiStock":
      return getClientSliceAmount(client, ASSET_CLASS.thaiStock);
    case "foreignStock":
      return getClientSliceAmount(client, ASSET_CLASS.foreignStock);
    case "derivatives":
      return getClientSliceAmount(client, ASSET_CLASS.derivatives);
    case "mutualFund":
      return getClientSliceAmount(client, ASSET_CLASS.mutualFund);
    case "bond":
      return getClientSliceAmount(client, ASSET_CLASS.bond);
    case "foreignBond":
      return getClientSliceAmount(client, ASSET_CLASS.foreignBond);
    case "structuredBond":
      return getClientSliceAmount(client, ASSET_CLASS.structuredBond);
    case "plYtd":
      return client.plYtdPct;
    case "liabilities":
      return client.aum * LIABILITIES_MULTIPLIER;
    case "cashIdle":
      return client.aum * (client.cashIdlePct / 100);
    case "nineBox":
      return getNineBoxCell(client).heat;
    default:
      return 0;
  }
}

/**
 * Sort value for a product row — the Product tab's counterpart to
 * {@link getSortValue}. `label` sorts on the text actually shown, so the order
 * matches what the user reads rather than the raw slice key behind it.
 */
export function getProductSortValue(
  row: ProductRow,
  key: Exclude<ProductSortKey, "rowIndex" | null>,
  t: Pick<Dictionary, "assetClass">,
): number | string {
  switch (key) {
    case "label":
      return displayAssetLabel(row.label, t);
    case "clientCount":
      return row.clientCount;
    case "totalAmountThb":
      return row.totalAmountThb;
    case "avgAllocationPct":
      return row.avgAllocationPct;
    default:
      return 0;
  }
}

/**
 * Aggregate every client's allocation slices into per-product rows, sorted by
 * total AUM. Backend: this whole aggregation ("holdings by product") is a good
 * candidate for a dedicated endpoint.
 */
export function buildProductRows(clients: Client[]): ProductRow[] {
  const map = new Map<string, { statusIcon: string; holders: ProductHolder[] }>();
  for (const client of clients) {
    const aumThb = client.aum;
    for (const slice of slicesFor(client)) {
      if (slice.percent <= 0) continue;
      if (!map.has(slice.label))
        map.set(slice.label, { statusIcon: slice.statusIcon, holders: [] });
      map.get(slice.label)!.holders.push({
        clientId: client.id,
        clientName: client.name,
        tier: client.tier,
        allocationPct: slice.percent,
        amountThb: aumThb * (slice.percent / 100),
      });
    }
  }
  return Array.from(map.entries())
    .map(([label, { statusIcon, holders }]) => ({
      label,
      statusIcon,
      clientCount: holders.length,
      totalAmountThb: holders.reduce((s, h) => s + h.amountThb, 0),
      avgAllocationPct: holders.reduce((s, h) => s + h.allocationPct, 0) / holders.length,
      holders: [...holders].sort((a, b) => b.amountThb - a.amountThb),
    }))
    .sort((a, b) => b.totalAmountThb - a.totalAmountThb);
}

/** Total AUM and idle cash across a set of clients. */
export function getClientTotals(clients: Client[]): { totalAum: number; totalCash: number } {
  let totalAum = 0;
  let totalCash = 0;
  for (const c of clients) {
    const aum = c.aum;
    totalAum += aum;
    totalCash += aum * (c.cashIdlePct / 100);
  }
  return { totalAum, totalCash };
}

/** Client count per segment/tier, most populous first. */
export function getSegmentBreakdown(clients: Client[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const c of clients) counts.set(c.tier, (counts.get(c.tier) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

/**
 * Clients whose KYC expires within 30 days (or has lapsed), most urgent first —
 * from each client's own `kycNextReview`, like every other KYC surface.
 */
export function getKycDueClients(clients: Client[]) {
  return clients
    .flatMap((client) => {
      const expiry = clientKycExpiry(client);
      if (!expiry || expiry.daysLeft === null || !expiry.dueSoon) return [];
      return [{ id: client.id, client, nextReview: expiry.date, daysUntilExpiry: expiry.daysLeft }];
    })
    .sort((a, b) => a.daysUntilExpiry - b.daysUntilExpiry);
}

/** One row of {@link getKycDueClients} — a KYC record with its client attached. */
export type KycDueEntry = ReturnType<typeof getKycDueClients>[number];

/**
 * {@link getKycDueClients} split at the expiry line, because the two halves are
 * different jobs: a lapsed review is remediation, an upcoming one is
 * scheduling. Presented as one flat list they only differed by the sign on the
 * day count, which is easy to miss.
 *
 * `daysUntilExpiry === 0` counts as upcoming — due today, not yet missed. Both
 * halves inherit the ascending sort, so each still reads most-urgent-first.
 */
export function splitKycByExpiry(due: KycDueEntry[]): {
  expired: KycDueEntry[];
  upcoming: KycDueEntry[];
} {
  return {
    expired: due.filter((k) => k.daysUntilExpiry < 0),
    upcoming: due.filter((k) => k.daysUntilExpiry >= 0),
  };
}

/** Clients sorted by AUM, largest first. */
export function getTopClientsByAum(clients: Client[]): Client[] {
  return [...clients].sort((a, b) => b.aum - a.aum);
}

/**
 * Clients holding idle cash, most first, with the amount alongside.
 *
 * Returns the THB figure rather than leaving the caller to re-derive it: this is
 * the same `aum × cashIdlePct` that {@link getClientTotals} sums into the Cash
 * Under Advice total, and the two have to agree for the breakdown to add up to
 * the headline. Backend: return per-client idle cash directly and this becomes a
 * sort.
 *
 * Clients with no idle cash are dropped — they contribute nothing to the total,
 * so a `฿ 0M` row would only be noise in a list about where the cash is.
 */
export function getClientsByCash(clients: Client[]): { client: Client; cashThb: number }[] {
  return clients
    .map((client) => ({
      client,
      cashThb: client.aum * (client.cashIdlePct / 100),
    }))
    .filter((entry) => entry.cashThb > 0)
    .sort((a, b) => b.cashThb - a.cashThb);
}
