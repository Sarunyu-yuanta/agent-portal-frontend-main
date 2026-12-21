"use client";

/**
 * A desk's orders, **one row per record** — the layout all seven of Order
 * Management's tabs now share.
 *
 * It has been two other shapes. One row per *product* was the shape the data is
 * stored in, and an IC had to read the list end to end to answer "what has this
 * client got". One row per *client*, with an accordion onto their records,
 * fixed that but bought a different problem: every column had to describe a
 * group. "ยอดรวม" summed currencies, "สถานะ" became a row of counted tags that
 * ran to three or four colours at once, and reaching an actual record took two
 * clicks.
 *
 * A record is what the IC acts on, so a record is the row — the same shape
 * `TransactionsPanel` lists stock, TFEX and mutual fund trades in, which is
 * what makes all seven tabs read the same way. Clicking one opens
 * `BookingDetailModal`, its own receipt, over the list rather than away from it.
 *
 * **Two kinds of record, one list.** A booking, and an offer that has produced
 * no booking yet (`openOffersFor`). The offer row carries no amount — nothing
 * has been committed — and opens its own receipt (`ProposalDetailModal`)
 * rather than the booking's, because there is no booking behind it.
 *
 * **Only this IC's own clients.** A basket is shared across the desk: the book
 * for one product holds every IC's bookings, and its notional is the whole
 * desk's. An IC reading a basket was reading other people's clients, which is
 * why this list exists — so it keeps only what `createdBy` says is theirs. The
 * product page's Order tab is the opposite scope, and deliberately.
 *
 * **What a row cannot say**, and does not try to: how full a book is, as a
 * figure of its own. The fill belongs to a deal, not to one person's record of
 * it, so it sits as a quiet line under the product rather than in a column
 * about the record.
 */

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAppPathname } from "@/i18n/navigation";
import { setQueryState, withQuery } from "@/lib/query-state";
import {
  Pagination,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  Tag,
  Toaster,
  type ToastStatus,
} from "@sarunyu/system-one";
import { TableRowsSkeleton } from "@/components/ui/skeleton";
import { useToasts } from "@/hooks/use-toasts";
import { TABLE_EMPTY_MIN_HEIGHT, TableEmptyOverlay } from "@/components/ui/empty-state";
import { formatLogTime } from "@/features/orders/lib/order-book";
import { ProposalChip } from "./ProposalChip";
import { BookingReceipt, OfferReceipt } from "./RecordReceipts";
import { canOpenReceipt } from "@/features/orders/hooks/use-bookable-products";
import { useDeskRecords } from "@/features/orders/hooks/use-records";
import { orderRecordsEndpoint } from "@/features/orders/api/records.api";
import type { DeskQuery, DeskRow, DeskSortKey } from "@/features/orders/lib/record-rows";
import { useT } from "@/i18n/I18nProvider";
import { useLocale } from "@/i18n/I18nProvider";
import type { ProposalLog } from "@/types/order";
import type { SortDir } from "@/types/table";
import { useAccountIdentity } from "@/features/clients/hooks/use-clients";
import { pageCount } from "@/lib/pagination";

const COLUMNS = 5;
const PAGE_SIZE = 12;

export function OrderRecordsTable({
  query,
  isLoading: loadingProp,
}: {
  /**
   * Which records: the panel's desk, step chip, search, and scope (one client,
   * some products). The rows themselves come from `useDeskRecords` — built from
   * the store in mock mode, a page of `/orders/records` in http mode.
   */
  query: DeskQuery;
  isLoading?: boolean;
}) {
  const getAccountIdentity = useAccountIdentity();
  const locale = useLocale();
  const t = useT();

  // Local, like the other order tables': the page has no use for the sort, and
  // the default (newest first) is what an unsorted list already gives.
  const [sort, setSort] = useState<{ key: DeskSortKey; dir: SortDir }>({ key: "at", dir: "none" });
  const dirFor = (key: DeskSortKey): SortDir =>
    sort.key === key && sort.dir !== "none" ? sort.dir : "none";
  const onSort = (key: DeskSortKey) => (next: SortDir) => setSort({ key, dir: next });
  const [page, setPage] = useState(1);

  /** The booking whose receipt is open — by id; the receipt reads the live book. */
  const [opened, setOpened] = useState<{ productId: string; bookingId: string } | null>(null);
  /** The same, for an offer — its own sheet, since it has no booking. */
  const [openedOffer, setOpenedOffer] = useState<{ productId: string; offer: ProposalLog } | null>(
    null,
  );
  // The modal reports a cancellation somewhere, and the table is the only thing
  // mounted around it — the panels above are a search box and a chip row.
  const { toasts, addToast, removeToast } = useToasts();
  const notice = (message: string, status: ToastStatus) => addToast({ message, status });

  /**
   * The order to point at — `?flash=<submissionId>`, set by the bell's order
   * receipt ("ดูใน Order Management"). Its bookings pulse, then stay tinted,
   * with the same `.row-just-added` a product's Order tab uses for a booking
   * just placed.
   *
   * Read once and then taken out of the URL, so a refresh or a back-navigation
   * shows an ordinary list rather than replaying the pulse. Not while loading:
   * the skeleton is a different instance from the real table, and consuming
   * the param there would leave the real one nothing to read.
   */
  const pathname = useAppPathname();
  const searchParams = useSearchParams();
  const [flashId] = useState(() => searchParams.get("flash"));

  const result = useDeskRecords(query, { sort, page, size: PAGE_SIZE, flashId });
  const isLoading = loadingProp || result.isLoading;
  const flashFound = result.flashFound;
  const flashed = (row: DeskRow) => flashFound && row.orderId !== null && row.orderId === flashId;
  useEffect(() => {
    if (isLoading || !searchParams.get("flash")) return;
    // An id that matches no order here (stale bell row, hand-edited link)
    // would otherwise just show the plain list — say why nothing is pointed at.
    if (!flashFound) addToast({ message: t.states.notFoundOrder, status: "warning" });
    setQueryState(withQuery(pathname, searchParams, { flash: null }), "replace");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the param is consumed
  }, [isLoading, pathname, searchParams]);
  const flashRowRef = useRef<HTMLTableRowElement | null>(null);

  // Land on the page holding the order's first row — once, as soon as the rows
  // are there. Adjusted during render rather than in an effect, so the first
  // page never paints first. Paging away afterwards is the IC's own choice.
  const [flashPaged, setFlashPaged] = useState(false);
  if (!flashPaged && flashFound && result.flashIndex >= 0) {
    setFlashPaged(true);
    setPage(Math.floor(result.flashIndex / PAGE_SIZE) + 1);
  }

  const isEmpty = !isLoading && result.total === 0;
  /** A receipt needs its product; one that is gone gets a toast, not a dead click. */
  const openIfProduct = (productId: string, open: () => void) => {
    if (canOpenReceipt(productId)) open();
    else notice(t.states.notFoundProduct, "warning");
  };

  const totalPages = pageCount(result.total, PAGE_SIZE);
  // Clamped rather than reset: a filter that shortens the list past the current
  // page should land on the last one, not silently on an empty table. A server
  // page is asked for again at the clamped number.
  const current = Math.min(page, totalPages);
  if (!orderRecordsEndpoint.isMock && !isLoading && current !== page) setPage(current);
  const visible = result.rows;

  // Bring the order's first row into view — once, on arrival.
  const flashLanded = useRef(false);
  useEffect(() => {
    if (flashLanded.current || !flashRowRef.current) return;
    flashLanded.current = true;
    flashRowRef.current.scrollIntoView({ block: "center", behavior: "smooth" });
  });
  const firstFlashId = visible.find(flashed)?.id;

  return (
    <div className="flex flex-col gap-3">
      <div
        className={`table-scroll relative overflow-x-auto overflow-y-hidden rounded-lg border border-[var(--border-default)] ${isEmpty ? TABLE_EMPTY_MIN_HEIGHT : ""}`}
      >
        <Table className="min-w-[880px] table-fixed">
          <TableHead>
            <TableRow>
              <TableHeaderCell
                className="w-[15%] whitespace-nowrap"
                sortDirection={dirFor("at")}
                onSortChange={onSort("at")}
              >
                {t.orders.list.col.time}
              </TableHeaderCell>
              <TableHeaderCell
                className="w-[24%]"
                sortDirection={dirFor("client")}
                onSortChange={onSort("client")}
              >
                {t.orders.list.col.client}
              </TableHeaderCell>
              <TableHeaderCell
                className="w-[30%] whitespace-nowrap"
                sortDirection={dirFor("product")}
                onSortChange={onSort("product")}
              >
                {t.orders.list.col.product}
              </TableHeaderCell>
              <TableHeaderCell
                className="w-[15%] text-right whitespace-nowrap"
                sortDirection={dirFor("amount")}
                onSortChange={onSort("amount")}
              >
                {t.orders.list.col.quantity}
              </TableHeaderCell>
              <TableHeaderCell className="w-[16%] whitespace-nowrap">
                {t.orders.list.col.status}
              </TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {isLoading ? (
              <TableRowsSkeleton columns={COLUMNS} />
            ) : (
              visible.map((row) => {
                const profile = getAccountIdentity(row.clientId);
                const { bookingId, offer, deal } = row;
                // Each kind opens its own receipt — see the module note.
                const open = bookingId
                  ? () =>
                      openIfProduct(row.productId, () =>
                        setOpened({ productId: row.productId, bookingId }),
                      )
                  : offer
                    ? () =>
                        openIfProduct(row.productId, () =>
                          setOpenedOffer({ productId: row.productId, offer }),
                        )
                    : undefined;
                return (
                  <TableRow
                    key={row.id}
                    hoverable={Boolean(open)}
                    tabIndex={open ? 0 : undefined}
                    aria-label={
                      open ? t.orders.list.openRowAria(row.productName, row.clientName) : undefined
                    }
                    onClick={open}
                    onKeyDown={
                      open
                        ? (e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              open();
                            }
                          }
                        : undefined
                    }
                    ref={row.id === firstFlashId ? flashRowRef : undefined}
                    className={
                      [
                        open
                          ? "cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:outline-none focus-visible:ring-inset active:bg-[var(--bg-default-pressed)]"
                          : "",
                        flashed(row) ? "row-just-added" : "",
                      ]
                        .filter(Boolean)
                        .join(" ") || undefined
                    }
                  >
                    <TableCell>
                      <p className="type-caption whitespace-nowrap text-muted-foreground tabular-nums">
                        {formatLogTime(row.at, locale)}
                      </p>
                    </TableCell>

                    <TableCell>
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <p className="type-body-2 truncate !font-semibold text-foreground">
                          {row.clientName}
                        </p>
                        <p className="type-caption truncate text-muted-foreground">
                          {t.orders.list.clientAccount(row.clientId, profile.accountNo)}
                        </p>
                      </div>
                    </TableCell>

                    <TableCell>
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <p className="type-body-2 truncate !font-semibold text-foreground">
                          {row.productName}
                        </p>
                        {/* The deal's own fill under the product it belongs to,
                            so a figure about the deal never sits in a column
                            about the record. */}
                        <p className="type-caption truncate text-muted-foreground tabular-nums">
                          {row.productLine}
                        </p>
                      </div>
                    </TableCell>

                    <TableCell className="text-right">
                      {row.amount !== null ? (
                        <span
                          className={`type-body-2 !font-semibold whitespace-nowrap tabular-nums ${
                            row.struck ? "text-muted-foreground line-through" : "text-foreground"
                          }`}
                        >
                          {row.amount}
                        </span>
                      ) : (
                        // Nothing has been committed, and a figure here would be
                        // the IC's hope rather than the client's money.
                        <span className="type-body-2 text-muted-foreground">—</span>
                      )}
                    </TableCell>

                    <TableCell>
                      {deal ? (
                        // `large`, the component's own default: the สถานะ
                        // column is the one an IC scans down, and `small` set
                        // it two sizes under every other value in the row.
                        <Tag text={deal.text} variant={deal.variant} size="large" />
                      ) : (
                        // Not a `Tag` — see `ProposalChip` for why. `lg` so it
                        // sits on the same line as the tags it shares a column
                        // with.
                        <ProposalChip size="lg" />
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
        {/* The panels catch an empty desk before mounting this, but a client
            scope is applied in here — a client with nothing on the desk would
            otherwise get a bare header row. */}
        {isEmpty && <TableEmptyOverlay variant="empty" title={t.orders.list.emptyTitle} />}
      </div>

      {!isLoading && !isEmpty && (
        <div className="flex items-center justify-between gap-3">
          <span className="type-body-2 text-muted-foreground">
            {t.orders.list.totalRows(result.total)}
          </span>
          {totalPages > 1 && (
            <Pagination totalPages={totalPages} currentPage={current} onPageChange={setPage} />
          )}
        </div>
      )}

      {opened && (
        <BookingReceipt
          productId={opened.productId}
          bookingId={opened.bookingId}
          onClose={() => setOpened(null)}
          onNotice={notice}
        />
      )}
      {openedOffer && (
        <OfferReceipt
          productId={openedOffer.productId}
          offer={openedOffer.offer}
          onClose={() => setOpenedOffer(null)}
          onNotice={notice}
        />
      )}
      <Toaster items={toasts} onRemove={removeToast} />
    </div>
  );
}
