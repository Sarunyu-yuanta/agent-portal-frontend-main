"use client";

/**
 * "ทั้งหมด" — every record from all seven tabs in one list, newest first.
 *
 * One table with the columns every asset shares, plus which asset it is; see
 * `all-orders` for how each kind becomes a row and how statuses are grouped.
 * A row opens the same receipt its own tab opens, so nothing a desk tab shows
 * is lost — it is one click further.
 *
 * Filters live in the URL (`replace`), like every other tab's.
 */

import { ORDER_SEARCH_BOX } from "@/features/orders/components/orders-toolbar";
import { OrdersPanelSkeleton } from "./OrdersPanelSkeleton";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAppPathname } from "@/i18n/navigation";
import { FunnelSimpleIcon, ReceiptIcon } from "@phosphor-icons/react";
import {
  Button,
  Chip,
  Pagination,
  SearchInput,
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
import { EmptyState } from "@/components/ui/empty-state";
import { FadeIn } from "@/components/ui/fade-in";
import { ResponsiveDialog } from "@/components/ui/responsive-dialog";
import { usePrivacy } from "@/features/shell/store/privacy-context";
import { useToasts } from "@/hooks/use-toasts";
import { maskName } from "@/lib/mask-name";
import { setQueryState, withQuery } from "@/lib/query-state";
import { PAGE_SIZE_OPTIONS } from "@/lib/constants";
import {
  ALL_ASSETS,
  ALL_ASSET_LABEL,
  statusChipsFor,
  type AllFilters,
  type AllRow,
} from "@/features/orders/lib/all-orders";
import { useAllRecords, useAllRecordsCount } from "@/features/orders/hooks/use-records";
import { BookingReceipt, OfferReceipt } from "./RecordReceipts";
import { canOpenReceipt } from "@/features/orders/hooks/use-bookable-products";
import { CreateOrderButton } from "./CreateOrderButton";
import { FilterGroup } from "./FilterGroup";
import { formatLogTime, formatOrderAmount } from "@/features/orders/lib/order-book";
import { ProposalChip, PROPOSAL_VARIANT } from "./ProposalChip";
import { TransactionDetailModal } from "./TransactionDetailModal";
import { useT } from "@/i18n/I18nProvider";
import { useLocale } from "@/i18n/I18nProvider";
import type { TransactionSide } from "@/types/transaction";
import { useAccountIdentity } from "@/features/clients/hooks/use-clients";
import { pageCount } from "@/lib/pagination";

const COLUMNS = 6;
const SIDES: TransactionSide[] = ["buy", "sell", "switch"];

/**
 * @param clientId One client's records only — the client profile's Order tab
 *   (`ClientOrdersTab`), which mounts this panel as its "ทั้งหมด". Everything
 *   else is as on Order Management; "สร้าง Order" books for this client.
 */
export function AllOrdersPanel({ clientId }: { clientId?: string } = {}) {
  const t = useT();
  const pathname = useAppPathname();
  const searchParams = useSearchParams();
  const { isPrivate } = usePrivacy();

  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE_OPTIONS[0]);
  const [filterOpen, setFilterOpen] = useState(false);
  const [draft, setDraft] = useState<{ asset: string | null; side: string | null }>({
    asset: null,
    side: null,
  });
  /**
   * The row whose receipt is open — local, like every tab's. Kept whole: a
   * filter changed behind an open receipt must not blank it, and in http mode
   * the row may not be on any page fetched since.
   */
  const [opened, setOpened] = useState<AllRow | null>(null);
  const { toasts, addToast, removeToast } = useToasts();
  const notice = (message: string, status: ToastStatus) => addToast({ message, status });

  const asset = ALL_ASSETS.find((a) => a === searchParams.get("asset")) ?? null;
  // The chips follow the asset: its own tab's statuses, or the shared buckets
  // when every asset is showing. A status left over from another asset is
  // simply not one of these, and reads as "ทั้งหมด".
  const statusChips = statusChipsFor(asset, t);
  const status = statusChips.find((s) => s.id === searchParams.get("status"))?.id ?? null;
  const side = SIDES.find((s) => s === searchParams.get("side")) ?? null;

  const setParams = (next: Record<string, string | null>) => {
    setPage(1);
    setQueryState(withQuery(pathname, searchParams, next), "replace");
  };

  const query = search.trim().toLowerCase();
  const filters: AllFilters = { clientId, asset, status, side, query };
  const { rows: paged, total, isLoading, nothingYet } = useAllRecords(filters, page, pageSize);
  const draftAsset = ALL_ASSETS.find((a) => a === draft.asset) ?? null;
  const previewed = useAllRecordsCount(
    {
      ...filters,
      asset: draftAsset,
      side: SIDES.find((s) => s === draft.side) ?? null,
      // The chip on screen belongs to the asset on screen, not the draft's.
      statusAsset: asset,
    },
    filterOpen,
  );
  const clearFilters = () => {
    setSearch("");
    setParams({ asset: null, side: null, status: null });
  };
  const activeFilters = (asset ? 1 : 0) + (side ? 1 : 0);

  const totalPages = pageCount(total, pageSize);
  const safePage = Math.min(page, totalPages);

  /** A booking or offer whose product is gone has no receipt to open — say so
   *  rather than letting the click do nothing. */
  const openRow = (r: AllRow) => {
    if ((r.kind === "booking" || r.kind === "offer") && !canOpenReceipt(r.productId)) {
      notice(t.states.notFoundProduct, "warning");
      return;
    }
    setOpened(r);
  };

  if (isLoading) return <OrdersPanelSkeleton withCreate />;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="scrollable-tabs flex min-w-0 items-center gap-2">
          <Chip
            label={t.orders.tabAll}
            type="single"
            selected={status === null}
            onClick={() => setParams({ status: null })}
          />
          {statusChips.map((s) => (
            <Chip
              key={s.id}
              label={s.label}
              type="single"
              selected={status === s.id}
              onClick={() => setParams({ status: s.id })}
            />
          ))}
        </div>

        <div className="flex items-stretch gap-2.5 lg:shrink-0">
          <Button
            variant="outline"
            size="lg"
            className="shrink-0"
            style={{ height: "auto" }}
            leftIcon={<FunnelSimpleIcon size={16} weight="bold" />}
            onClick={() => {
              setDraft({ asset, side });
              setFilterOpen(true);
            }}
          >
            {t.orders.list.filter}
            {activeFilters > 0 && (
              <span className="bg-primary-action text-on-primary-action ml-1.5 inline-flex min-w-[18px] items-center justify-center rounded-full px-1 text-meta font-bold tabular-nums">
                {activeFilters}
              </span>
            )}
          </Button>
          <div className={ORDER_SEARCH_BOX}>
            <SearchInput
              value={search}
              onChange={(v) => {
                setSearch(v);
                setPage(1);
              }}
              onClear={() => setSearch("")}
              placeholder={t.orders.list.searchPlaceholder}
              className="w-full"
            />
          </div>
          {/* No desk here — the button asks for the asset first. */}
          <CreateOrderButton clientId={clientId} />
        </div>
      </div>

      <ResponsiveDialog
        open={filterOpen}
        onOpenChange={setFilterOpen}
        title={t.orders.list.filter}
        headerAction={{
          label: t.orders.list.clearAll,
          onClick: () => setDraft({ asset: null, side: null }),
        }}
        closeOnBackdrop
        desktopContentClassName="w-[440px] max-w-full"
      >
        <div className="flex flex-col gap-4 pt-1">
          <FilterGroup
            label={t.orders.list.asset}
            options={ALL_ASSETS.map((a) => ({ value: a, label: ALL_ASSET_LABEL[a] }))}
            value={draft.asset}
            onChange={(v) => setDraft((d) => ({ ...d, asset: v }))}
          />
          <FilterGroup
            label={t.orders.list.sideListedOnly}
            options={SIDES.map((s) => ({ value: s, label: t.orders.side[s] }))}
            value={draft.side}
            onChange={(v) => setDraft((d) => ({ ...d, side: v }))}
          />
          <div className="mt-1 border-t border-border pt-4">
            <Button
              variant="primary"
              size="lg"
              className="w-full"
              onClick={() => {
                setParams({ asset: draft.asset, side: draft.side });
                setFilterOpen(false);
              }}
            >
              {t.orders.list.viewResults(previewed)}
            </Button>
          </div>
        </div>
      </ResponsiveDialog>

      {!isLoading && total === 0 ? (
        nothingYet ? (
          <EmptyState
            icon={<ReceiptIcon size={40} className="text-[var(--text-default-placeholder)]" />}
            title={t.orders.list.emptyTitle}
          />
        ) : (
          <EmptyState
            icon={<ReceiptIcon size={40} className="text-[var(--text-default-placeholder)]" />}
            title={query ? t.states.noResultTitle : t.states.noFilterResultTitle}
            body={query ? t.orders.list.noMatchHint : t.states.noFilterResultBody}
            action={{ label: t.states.clearFilters, onClick: clearFilters }}
          />
        )
      ) : (
        <FadeIn key={`${status}|${asset}|${side}`} className="flex flex-col gap-3">
          <div className="table-scroll relative overflow-x-auto overflow-y-hidden rounded-lg border border-[var(--border-default)]">
            <Table className="min-w-[960px] table-fixed">
              <TableHead>
                <TableRow>
                  <TableHeaderCell className="w-[15%] whitespace-nowrap">
                    {t.orders.list.col.time}
                  </TableHeaderCell>
                  <TableHeaderCell className="w-[19%] whitespace-nowrap">
                    {t.orders.list.col.client}
                  </TableHeaderCell>
                  <TableHeaderCell className="w-[25%] whitespace-nowrap">
                    {t.orders.list.col.product}
                  </TableHeaderCell>
                  <TableHeaderCell className="w-[14%] whitespace-nowrap">
                    {t.orders.list.col.asset}
                  </TableHeaderCell>
                  <TableHeaderCell className="w-[13%] text-right whitespace-nowrap">
                    {t.orders.list.col.amount}
                  </TableHeaderCell>
                  <TableHeaderCell className="w-[14%] whitespace-nowrap">
                    {t.orders.list.col.status}
                  </TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {isLoading ? (
                  <TableRow>
                    <TableCell colSpan={COLUMNS}>
                      <span className="type-caption text-muted-foreground">{t.common.loading}</span>
                    </TableCell>
                  </TableRow>
                ) : (
                  paged.map((r) => (
                    <Row
                      key={`${r.kind}:${r.id}`}
                      row={r}
                      isPrivate={isPrivate}
                      showClient
                      // A stock or fund Proposal has no receipt of its own.
                      onOpen={r.kind === "offered" ? undefined : () => openRow(r)}
                    />
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          {!isLoading && (
            <div className="flex flex-wrap-reverse items-center justify-end gap-3">
              <div className="flex items-center gap-2">
                <p className="text-label whitespace-nowrap text-muted-foreground">
                  {t.orders.list.perPage}
                </p>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  className="focus:ring-primary-action cursor-pointer rounded-md border border-border bg-background px-2 py-1 text-label text-foreground focus:ring-1 focus:outline-none"
                >
                  {PAGE_SIZE_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-3">
                <p className="text-label text-muted-foreground">
                  {t.products.pagination.showing(
                    {
                      from: (safePage - 1) * pageSize + 1,
                      to: Math.min(safePage * pageSize, total),
                      total,
                    },
                    (n) => (
                      <span className="font-medium text-foreground">{n}</span>
                    ),
                  )}
                </p>
                <Pagination totalPages={totalPages} currentPage={safePage} onPageChange={setPage} />
              </div>
            </div>
          )}
        </FadeIn>
      )}

      {/* Each kind opens the receipt its own tab opens. */}
      <TransactionDetailModal
        transaction={opened?.kind === "trade" ? opened.trade : null}
        onClose={() => setOpened(null)}
      />
      {opened?.kind === "booking" && (
        <BookingReceipt
          productId={opened.productId}
          bookingId={opened.bookingId}
          onClose={() => setOpened(null)}
          onNotice={notice}
        />
      )}
      {opened?.kind === "offer" && (
        <OfferReceipt
          productId={opened.productId}
          offer={opened.offer}
          onClose={() => setOpened(null)}
          onNotice={notice}
        />
      )}
      <Toaster items={toasts} onRemove={removeToast} />
    </div>
  );
}

function Row({
  row,
  isPrivate,
  showClient,
  onOpen,
}: {
  row: AllRow;
  isPrivate: boolean;
  showClient: boolean;
  onOpen?: () => void;
}) {
  const getAccountIdentity = useAccountIdentity();
  const locale = useLocale();
  const t = useT();
  const name = maskName(row.clientName, isPrivate);
  const cancelled = row.bucket === "cancelled";
  return (
    <TableRow
      hoverable={Boolean(onOpen)}
      tabIndex={onOpen ? 0 : undefined}
      aria-label={onOpen ? t.orders.list.openRowAria(row.title, name) : undefined}
      onClick={onOpen}
      onKeyDown={
        onOpen
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onOpen();
              }
            }
          : undefined
      }
      className={
        onOpen
          ? "cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:outline-none focus-visible:ring-inset active:bg-[var(--bg-default-pressed)]"
          : undefined
      }
    >
      <TableCell>
        <p className="type-caption whitespace-nowrap text-muted-foreground tabular-nums">
          {formatLogTime(row.at, locale)}
        </p>
      </TableCell>
      {showClient && (
        <TableCell>
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="type-body-2 truncate !font-semibold text-foreground">{name}</p>
            <p className="type-caption truncate text-muted-foreground">
              {t.orders.list.clientAccount(
                row.clientId,
                getAccountIdentity(row.clientId).accountNo,
              )}
            </p>
          </div>
        </TableCell>
      )}
      <TableCell>
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="type-body-2 truncate !font-semibold text-foreground">{row.title}</p>
          <p className="type-caption truncate text-muted-foreground">{row.subtitle}</p>
        </div>
      </TableCell>
      <TableCell>
        <span className="type-body-2 text-foreground">{ALL_ASSET_LABEL[row.asset]}</span>
      </TableCell>
      <TableCell className="text-right">
        {row.amount ? (
          <span
            className={`type-body-2 !font-semibold whitespace-nowrap tabular-nums ${
              cancelled ? "text-muted-foreground line-through" : "text-foreground"
            }`}
          >
            {formatOrderAmount(row.amount.value, row.amount.currency)}
          </span>
        ) : (
          <span className="type-body-2 text-muted-foreground">—</span>
        )}
      </TableCell>
      <TableCell>
        {row.kind === "trade" || row.kind === "booking" ? (
          <Tag
            text={row.status.text}
            variant={row.status.variant as "green" | "yellow" | "blue" | "gray"}
            size="large"
          />
        ) : row.kind === "offer" ? (
          <ProposalChip size="lg" />
        ) : (
          <Tag text={t.orders.statusBucket.proposed} variant={PROPOSAL_VARIANT} size="large" />
        )}
      </TableCell>
    </TableRow>
  );
}
