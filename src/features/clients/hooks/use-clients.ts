"use client";

import { useCallback } from "react";
import { useEndpoint } from "@/lib/api/endpoint";
import type { Resource } from "@/lib/api/resource";
import type { AccountIdentity, Client, ClientContact, ClientDetail } from "@/types/client";
import type { CallLogEntry } from "@/types/call-log";
import type { KycRecord } from "@/types/compliance";
import type { AssetAccountDetail, AssetAccountItem, SubProduct } from "@/types/portfolio";
import { useLocale } from "@/i18n/I18nProvider";
import {
  accountIdentitiesEndpoint,
  assetClassProductsEndpoint,
  assetItemKey,
  clientAssetsEndpoint,
  clientCallLogsEndpoint,
  clientDetailsEndpoint,
  clientKycEndpoint,
  clientOverviewEndpoint,
  clientsEndpoint,
  kycRecordsEndpoint,
  type AssetViewMode,
  type ClientAssets,
  type ClientKyc,
  type ClientOverview,
} from "@/features/clients/api/clients.api";

/** Recent Activity is tier "Poll 1–5 min"; the rest of the Overview is daily. */
const OVERVIEW_POLL_MS = 5 * 60_000;

/** Call logs are tier "Poll 1–5 min" (docs/api-by-page.md). */
const CALL_LOG_POLL_MS = 60_000;

const NO_CLIENTS: Client[] = [];
const NO_DETAILS: Record<string, ClientDetail> = {};
const NO_KYC: KycRecord[] = [];
const NO_IDENTITIES: Record<string, AccountIdentity> = {};
const NO_CALLS: CallLogEntry[] = [];
const NO_PRODUCTS: SubProduct[] = [];
const UNKNOWN_IDENTITY: AccountIdentity = { accountNo: "—", nameTh: "—" };

/** The client list, plus whether it is still loading. */
export function useClientsResource(): Resource<Client[]> {
  return useEndpoint(clientsEndpoint, [], { fallback: NO_CLIENTS });
}

/** Just the client list — use {@link useClientsResource} when you also need `isLoading`. */
export function useClients(): Client[] {
  return useClientsResource().data;
}

/** Client 360 detail records, keyed by client id. */
export function useClientDetails(): Resource<Record<string, ClientDetail>> {
  return useEndpoint(clientDetailsEndpoint, [], { fallback: NO_DETAILS });
}

export function useKycRecords(): Resource<KycRecord[]> {
  return useEndpoint(kycRecordsEndpoint, [], { fallback: NO_KYC });
}

/** Overview tab: allocation, top holdings, recent activity. `null` until loaded. */
export function useClientOverview(clientId: string): Resource<ClientOverview | null> {
  return useEndpoint(clientOverviewEndpoint, [clientId], {
    fallback: null,
    pollMs: OVERVIEW_POLL_MS,
  });
}

/** KYC tab: profile, KYC expiry and important forms. `null` until loaded. */
export function useClientKyc(clientId: string): Resource<ClientKyc | null> {
  return useEndpoint(clientKycEndpoint, [clientId], { fallback: null });
}

/**
 * How to reach one client — from the client list, so a screen listing many
 * clients (bell, alerts, calendar) makes no request per client. `null` while
 * the list loads, for a client not in it, or with nothing on file.
 */
export function useClientContact(clientId: string): Resource<ClientContact | null> {
  const clients = useClientsResource();
  const contact = clients.data.find((c) => c.id === clientId)?.contact ?? null;
  return { ...clients, data: contact };
}

/**
 * Looks up the account number and Thai name printed beside a booking.
 * Returns "—" for both while loading or when the client is unknown.
 */
export function useAccountIdentity(): (clientId: string) => AccountIdentity {
  const { data } = useEndpoint(accountIdentitiesEndpoint, [], { fallback: NO_IDENTITIES });
  return useCallback((clientId: string) => data[clientId] ?? UNKNOWN_IDENTITY, [data]);
}

/** Call Log tab: the client's calls. */
export function useClientCallLogs(clientId: string): Resource<CallLogEntry[]> {
  return useEndpoint(clientCallLogsEndpoint, [clientId], {
    fallback: NO_CALLS,
    pollMs: CALL_LOG_POLL_MS,
  });
}

/** Assets view: summary, liabilities, allocation and the rows of one grouping. `null` until loaded. */
export function useClientAssets(
  clientId: string,
  viewMode: AssetViewMode,
): Resource<ClientAssets | null> {
  const locale = useLocale();
  return useEndpoint(clientAssetsEndpoint, [clientId, viewMode, locale], {
    fallback: null,
    keepPrevious: true,
  });
}

/**
 * Holdings behind one account or product row — from the same request as
 * {@link useClientAssets}. Pass `null` for no selection.
 */
export function useHoldingDetail(
  clientId: string,
  viewMode: AssetViewMode,
  item: Pick<AssetAccountItem, "accountNo" | "name"> | null,
): AssetAccountDetail | null {
  const { data } = useClientAssets(clientId, viewMode);
  return item ? (data?.details[assetItemKey(item)] ?? null) : null;
}

/** Products inside one asset class (Client Hub product drawer). */
export function useAssetClassProducts(assetClassLabel: string): Resource<SubProduct[]> {
  return useEndpoint(assetClassProductsEndpoint, [assetClassLabel], { fallback: NO_PRODUCTS });
}
