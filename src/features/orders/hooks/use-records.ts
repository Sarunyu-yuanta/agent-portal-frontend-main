"use client";

/**
 * Order Management's tables, one page at a time.
 *
 * In http mode a page comes from the BFF (`/orders/records`, `/transactions`),
 * which filters, searches, sorts and counts on the server. In mock mode it is
 * built from the order store exactly as the tables used to build it themselves,
 * then cut to the page here. Both answer the same row types (`lib/record-rows`,
 * `lib/all-orders`), so a table does not know which it got.
 *
 * Every hook reads both sources unconditionally — the hook order never changes
 * — and returns the one in use; the other is skipped (`enabled: false`) or
 * computed from the store, which is cheap and memoised.
 */

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useEndpoint } from "@/lib/api/endpoint";
import { maskName } from "@/lib/mask-name";
import { pageCount, pageSlice } from "@/lib/pagination";
import { useT } from "@/i18n/I18nProvider";
import { useOrders } from "@/features/orders/store/orders-context";
import { useOrderBooks } from "@/features/orders/hooks/use-order-books";
import { useTransactions } from "@/features/orders/hooks/use-transactions";
import { useCurrentIc } from "@/features/auth/hooks/use-current-ic";
import { useAccountIdentity } from "@/features/clients/hooks/use-clients";
import { usePrivacy } from "@/features/shell/store/privacy-context";
import {
  API_ASSET,
  apiStatus,
  orderRecordsEndpoint,
  toAllRecordRow,
  toDeskRow,
  toTxRow,
  transactionPageEndpoint,
} from "@/features/orders/api/records.api";
import {
  ASSET_OF_DESK,
  buildAllRows,
  matchesAll,
  type AllFilters,
  type AllRow,
} from "@/features/orders/lib/all-orders";
import {
  apiSort,
  deskRowsFromBooks,
  fillText,
  matchesTx,
  txRowsFrom,
  type DeskQuery,
  type DeskRow,
  type DeskSort,
  type TxCriteria,
  type TxRow,
} from "@/features/orders/lib/record-rows";
import type { TransactionAsset } from "@/types/transaction";

/** One page of a list, and how many rows the whole list has. */
export type RecordPageResult<R> = {
  rows: R[];
  total: number;
  isLoading: boolean;
};

const live = orderRecordsEndpoint.isMock === false;
const offsetOf = (page: number, size: number) => (Math.max(1, page) - 1) * size;
const EMPTY_PAGE = { data: [], page: { total: 0 } };

// ── "ทั้งหมด" ────────────────────────────────────────────────────────────────

type RecordArgs = Parameters<typeof orderRecordsEndpoint.fetch>[0];
type TxArgs = Parameters<typeof transactionPageEndpoint.fetch>[0];

/** The arguments `/orders/records` is read with for these filters. */
function allArgs(f: AllFilters, size: number, offset: number): RecordArgs {
  const asset = f.asset ? API_ASSET[f.asset] : null;
  // A chip picked under another asset (the filter dialog's preview) does not
  // carry over; the BFF reads `status` in the asset's own words.
  if (f.statusAsset !== undefined && f.statusAsset !== f.asset) f = { ...f, status: null };
  return [
    asset,
    f.clientId ?? null,
    null,
    // No asset: the chips are the shared buckets. With one: that tab's own words.
    !asset && f.status ? f.status.toUpperCase() : null,
    asset && f.status ? apiStatus(f.status) : null,
    f.side ? f.side.toUpperCase() : null,
    f.query || null,
    "-at",
    size,
    offset,
  ];
}

/** Everything "ทั้งหมด" lists in mock mode, before any filter. */
function useStoreAllRows(): { rows: AllRow[]; isLoading: boolean } {
  const t = useT();
  const currentIc = useCurrentIc();
  const { proposals } = useOrders();
  const stock = useTransactions("stock");
  const tfex = useTransactions("tfex");
  const fund = useTransactions("mutual-fund");
  const { data: books, isLoading: booksLoading } = useOrderBooks();
  const rows = useMemo(
    () =>
      buildAllRows({
        trades: { stock: stock.data, tfex: tfex.data, "mutual-fund": fund.data },
        books,
        proposals,
        icName: currentIc.name,
        dict: t,
      }),
    [stock.data, tfex.data, fund.data, books, proposals, t, currentIc.name],
  );
  return {
    rows,
    isLoading: stock.isLoading || tfex.isLoading || fund.isLoading || booksLoading,
  };
}

/**
 * A page of "ทั้งหมด", and whether this scope (all, or one client) has any row
 * at all — the empty state says "nothing yet" rather than "no match" then.
 */
export function useAllRecords(
  f: AllFilters,
  page: number,
  size: number,
): RecordPageResult<AllRow> & { nothingYet: boolean } {
  const t = useT();
  const currentIc = useCurrentIc();
  const { isPrivate } = usePrivacy();
  const store = useStoreAllRows();
  const remote = useEndpoint(orderRecordsEndpoint, allArgs(f, size, offsetOf(page, size)), {
    fallback: EMPTY_PAGE,
    enabled: live,
    live: true,
  });
  const scope = useEndpoint(
    orderRecordsEndpoint,
    allArgs({ clientId: f.clientId, asset: null, status: null, side: null, query: "" }, 10, 0),
    { fallback: EMPTY_PAGE, enabled: live, live: true },
  );
  const remoteRows = useMemo(
    () => remote.data.data.map((r) => toAllRecordRow(r, currentIc.name, t)),
    [remote.data, currentIc.name, t],
  );

  const visible = useMemo(
    () => store.rows.filter((r) => matchesAll(r, f, isPrivate, maskName)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the filter's fields, not its identity
    [store.rows, f.clientId, f.asset, f.status, f.side, f.query, isPrivate],
  );

  if (live) {
    return {
      rows: remoteRows,
      total: remote.data.page.total ?? remoteRows.length,
      isLoading: remote.isLoading,
      nothingYet: !scope.isLoading && (scope.data.page.total ?? 0) === 0,
    };
  }
  const safePage = Math.min(page, pageCount(visible.length, size));
  return {
    rows: pageSlice(visible, safePage, size),
    total: visible.length,
    isLoading: store.isLoading,
    nothingYet: !store.rows.some((r) => !f.clientId || r.clientId === f.clientId),
  };
}

/** How many rows these filters would leave — the filter dialog's "ดูผลลัพธ์ (N)". */
export function useAllRecordsCount(f: AllFilters, enabled: boolean): number {
  const { isPrivate } = usePrivacy();
  const store = useStoreAllRows();
  const remote = useEndpoint(orderRecordsEndpoint, allArgs(f, 10, 0), {
    fallback: EMPTY_PAGE,
    enabled: live && enabled,
  });
  if (live) return remote.data.page.total ?? 0;
  return store.rows.filter((r) => matchesAll(r, f, isPrivate, maskName)).length;
}

// ── A booked desk ────────────────────────────────────────────────────────────

/**
 * A page of one desk's records (`OrderRecordsTable`), plus what its panel and
 * the bell's `?flash=` need: whether anything matches at all, and where the
 * flashed order's first row is.
 */
export function useDeskRecords(
  q: DeskQuery,
  options: { sort: DeskSort; page: number; size: number; flashId?: string | null },
): RecordPageResult<DeskRow> & { empty: boolean; flashFound: boolean; flashIndex: number } {
  const t = useT();
  const currentIc = useCurrentIc();
  const { isPrivate } = usePrivacy();
  const getAccountIdentity = useAccountIdentity();
  const { proposals } = useOrders();
  const { data: books, isLoading: booksLoading } = useOrderBooks();
  const { sort, page, size, flashId } = options;

  const filters = [
    API_ASSET[ASSET_OF_DESK[q.desk]],
    q.clientId ?? null,
    q.productIds?.length ? q.productIds.join(",") : null,
    null,
    q.step ? apiStatus(q.step) : null,
    null,
    q.query || null,
    apiSort(sort),
  ] as const;
  const remote = useEndpoint(orderRecordsEndpoint, [...filters, size, offsetOf(page, size)], {
    fallback: EMPTY_PAGE,
    enabled: live,
    live: true,
  });
  const flashAt = useFlashIndex(filters, live ? flashId : null);

  const store = useMemo(
    () =>
      live
        ? null
        : deskRowsFromBooks(
            {
              books,
              proposals,
              icName: currentIc.name,
              isPrivate,
              maskName,
              accountNo: (id) => getAccountIdentity(id).accountNo,
              t,
            },
            q,
            sort,
          ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the query's fields, not its identity
    [
      books,
      proposals,
      currentIc.name,
      isPrivate,
      getAccountIdentity,
      t,
      q.desk,
      q.mode,
      q.step,
      q.query,
      q.clientId,
      q.productIds,
      sort,
    ],
  );

  const remoteRows = useMemo(
    () =>
      remote.data.data
        .map((r) =>
          toDeskRow(r, currentIc.name, isPrivate, maskName, (fill) => fillText(q.mode, fill, t), t),
        )
        .filter((r): r is DeskRow => r !== null),
    [remote.data, currentIc.name, isPrivate, q.mode, t],
  );

  if (live || !store) {
    const total = remote.data.page.total ?? remoteRows.length;
    return {
      rows: remoteRows,
      total,
      // Held while the bell's order is being looked for, so the table neither
      // paints page 1 first nor says "not found" before the answer is in.
      isLoading: remote.isLoading || flashAt.isLoading,
      empty: !remote.isLoading && total === 0,
      flashFound: flashAt.index >= 0,
      flashIndex: flashAt.index,
    };
  }
  const safePage = Math.min(page, pageCount(store.rows.length, size));
  return {
    rows: pageSlice(store.rows, safePage, size),
    total: store.rows.length,
    isLoading: booksLoading,
    empty: store.empty,
    flashFound: Boolean(flashId && store.submissionIds.has(flashId)),
    flashIndex: flashId ? store.rows.findIndex((r) => r.orderId === flashId) : -1,
  };
}

/**
 * http mode: where the bell's order (`?flash=<orderId>`) first appears in the
 * desk's list under these filters and this sort — read page by page from
 * `/orders/records` until it turns up, so the table can open on its page.
 * `-1` when it is not in the list at all. Only runs with a `flashId`.
 */
function useFlashIndex(
  filters: readonly [
    string,
    string | null,
    string | null,
    null,
    string | null,
    null,
    string | null,
    string,
  ],
  flashId: string | null | undefined,
): { index: number; isLoading: boolean } {
  const query = useQuery({
    queryKey: [orderRecordsEndpoint.key, "flash", ...filters, flashId],
    enabled: Boolean(flashId),
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      const limit = 100;
      for (let offset = 0; ; offset += limit) {
        const page = await orderRecordsEndpoint.fetch([...filters, limit, offset], signal);
        // Desk lists hold bookings and offers only; an offer carries no order.
        const at = page.data.findIndex((r) => r.kind === "BOOKING" && r.orderId === flashId);
        if (at >= 0) return offset + at;
        if (page.data.length < limit) return -1;
      }
    },
  });
  if (!flashId) return { index: -1, isLoading: false };
  return { index: query.data ?? -1, isLoading: query.isLoading };
}

// ── Stock / TFEX / Mutual Fund ───────────────────────────────────────────────

function txArgs(
  asset: TransactionAsset,
  clientId: string | undefined,
  c: TxCriteria,
  size: number,
  offset: number,
): TxArgs {
  return [
    API_ASSET[asset],
    clientId ?? null,
    c.status ? apiStatus(c.status) : null,
    c.side ? c.side.toUpperCase() : null,
    c.channel,
    c.query || null,
    size,
    offset,
  ];
}

function useStoreTxRows(asset: TransactionAsset, clientId?: string) {
  const { data: trades, isLoading } = useTransactions(asset);
  const { proposals } = useOrders();
  const rows = useMemo(
    () => txRowsFrom(trades, proposals, asset, clientId),
    [trades, proposals, asset, clientId],
  );
  return { rows, isLoading };
}

/** A page of one trade tab, and whether the tab has any row at all. */
export function useTransactionRecords(
  asset: TransactionAsset,
  clientId: string | undefined,
  c: TxCriteria,
  page: number,
  size: number,
): RecordPageResult<TxRow> & { hasAny: boolean } {
  const currentIc = useCurrentIc();
  const { isPrivate } = usePrivacy();
  const store = useStoreTxRows(asset, clientId);
  const remote = useEndpoint(
    transactionPageEndpoint,
    txArgs(asset, clientId, c, size, offsetOf(page, size)),
    { fallback: EMPTY_PAGE, enabled: live, live: true },
  );
  const scope = useEndpoint(
    transactionPageEndpoint,
    txArgs(asset, clientId, { status: null, side: null, channel: null, query: "" }, 10, 0),
    { fallback: EMPTY_PAGE, enabled: live, live: true },
  );
  const remoteRows = useMemo(
    () => remote.data.data.map((r) => toTxRow(r, currentIc.name)),
    [remote.data, currentIc.name],
  );
  const visible = useMemo(
    () => store.rows.filter((r) => matchesTx(r, c, isPrivate, maskName)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the criteria's fields
    [store.rows, c.status, c.side, c.channel, c.query, isPrivate],
  );

  if (live) {
    return {
      rows: remoteRows,
      total: remote.data.page.total ?? remoteRows.length,
      isLoading: remote.isLoading,
      hasAny: scope.isLoading || (scope.data.page.total ?? 0) > 0,
    };
  }
  const safePage = Math.min(page, pageCount(visible.length, size));
  return {
    rows: pageSlice(visible, safePage, size),
    total: visible.length,
    isLoading: store.isLoading,
    hasAny: store.rows.length > 0,
  };
}

/** How many rows these criteria would leave — the filter dialog's count. */
export function useTransactionCount(
  asset: TransactionAsset,
  clientId: string | undefined,
  c: TxCriteria,
  enabled: boolean,
): number {
  const { isPrivate } = usePrivacy();
  const store = useStoreTxRows(asset, clientId);
  const remote = useEndpoint(transactionPageEndpoint, txArgs(asset, clientId, c, 10, 0), {
    fallback: EMPTY_PAGE,
    enabled: live && enabled,
  });
  if (live) return remote.data.page.total ?? 0;
  return store.rows.filter((r) => matchesTx(r, c, isPrivate, maskName)).length;
}
