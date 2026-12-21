"use client";

/**
 * The quota desks' tab body — Fixed Income or Global Bond: every client this IC
 * has sent an order for on that desk.
 *
 * Same frame as `BasketBooksPanel` (search, chips, one row per record), with
 * the chips in this desk's own wording: a bond order starts life already sent,
 * where a basket booking starts by waiting for the basket. See
 * `bookingPhaseSteps` and {@link ORDER_WORDS}.
 *
 * These desks lose the least in the inversion: a bond order is one client's
 * whole transaction, so "this client's records" and "this client's orders" are
 * the same list, where on a basket desk a booking is a share of someone else's
 * deal.
 */

import { ORDER_SEARCH_BOX } from "@/features/orders/components/orders-toolbar";
import { OrdersPanelSkeleton } from "./OrdersPanelSkeleton";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAppPathname } from "@/i18n/navigation";
import { ClipboardTextIcon } from "@phosphor-icons/react";
import { Button, Chip, SearchInput } from "@sarunyu/system-one";
import { LocaleLink as Link } from "@/i18n/navigation";
import { EmptyState } from "@/components/ui/empty-state";
import { FadeIn } from "@/components/ui/fade-in";
import { setQueryState, withQuery } from "@/lib/query-state";
import { OrderRecordsTable } from "./OrderRecordsTable";
import { useDeskRecords } from "@/features/orders/hooks/use-records";
import type { DeskQuery, DeskSort } from "@/features/orders/lib/record-rows";

const NO_SORT: DeskSort = { key: "at", dir: "none" };
import { CreateOrderButton } from "./CreateOrderButton";
import { bookingPhaseSteps } from "@/features/orders/lib/order-book";
import { bookingModeForDesk, type Desk } from "@/features/orders/lib/bookable-products";
import { useT } from "@/i18n/I18nProvider";

export function QuotaBooksPanel({
  desk,
  clientId,
  catalogHref,
  productIds,
}: {
  desk: Desk;
  /**
   * One client's records only — the client profile's Order tab, which mounts
   * this same panel so its chips, search and table match Order Management.
   * Booking from it ("สร้าง Order") books for this client.
   */
  clientId?: string;
  /**
   * Where the empty state sends the IC to start an order — the desk's
   * catalogue tab. Omitted where the IC is *already* looking at the products:
   * an issuer's page offers no link back to a list it is a page of.
   */
  catalogHref?: string;
  /**
   * Narrow to these books, by product id.
   *
   * Order Management's tab passes nothing and gets the whole desk. An issuer's
   * page passes its own bonds, so its Order tab answers "what have I ordered
   * from this issuer" with the same chips and the same table as the desk tab —
   * one implementation, two scopes.
   */
  productIds?: string[];
}) {
  const t = useT();
  const pathname = useAppPathname();
  const searchParams = useSearchParams();
  // One desk per panel, so one mode — the chips and the table both read it.
  const mode = bookingModeForDesk(desk);
  // Memoised on the mode: `step` is an object picked out of this array and
  // feeds the filter below, so a fresh array every render would cost the
  // memoisation of the whole list.
  const STEPS = useMemo(() => bookingPhaseSteps(mode, t, { offers: true }), [mode, t]);
  const [search, setSearch] = useState("");

  const step = STEPS.find((s) => s.id === searchParams.get("step")) ?? STEPS[0];
  /** `null` on "ทั้งหมด" — what the filters read as "no step filter". */
  const step_ = step.id === "all" ? null : step.id;

  // "Search All" — anything a row is recognised by: the client (name, id,
  // account), the product and the order references. See `useDeskRecords`.
  const query = useMemo<DeskQuery>(
    () => ({
      desk,
      mode,
      step: step_,
      query: search.trim().toLowerCase(),
      clientId,
      productIds,
    }),
    [desk, mode, step_, search, clientId, productIds],
  );
  const { empty, isLoading } = useDeskRecords(query, { sort: NO_SORT, page: 1, size: 12 });

  if (isLoading) return <OrdersPanelSkeleton withCreate />;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="scrollable-tabs flex min-w-0 flex-1 items-center gap-2">
          {STEPS.map((s) => (
            <Chip
              key={s.id}
              label={s.label}
              type="single"
              selected={s.id === step.id}
              onClick={() =>
                setQueryState(
                  withQuery(pathname, searchParams, { step: s.id === "all" ? null : s.id }),
                  "replace",
                )
              }
            />
          ))}
        </div>
        {/* Same fixed width as `BasketBooksPanel`'s, for the same reason. */}
        <div className="flex items-stretch gap-2.5 lg:shrink-0">
          <div className={ORDER_SEARCH_BOX}>
            <SearchInput
              value={search}
              onChange={setSearch}
              onClear={() => setSearch("")}
              // The same words as the transaction tabs' box: all seven tabs of
              // Order Management search the same two things, and "Search All" was
              // the only English left on the page.
              placeholder={t.orders.list.searchPlaceholder}
              className="w-full"
            />
          </div>
          {/* Bookable desks only — see `CreateOrderButton`. */}
          <CreateOrderButton fixed={{ kind: "desk", desk }} clientId={clientId} />
        </div>
      </div>

      {isLoading ? (
        <OrderRecordsTable query={query} isLoading />
      ) : empty ? (
        <EmptyState
          icon={<ClipboardTextIcon size={40} className="text-[var(--text-default-placeholder)]" />}
          title={search.trim() ? t.states.noResultTitle : step.empty}
          action={
            search.trim()
              ? { label: t.states.clearFilters, onClick: () => setSearch("") }
              : undefined
          }
          body={
            search.trim()
              ? t.orders.books.searchHint
              : catalogHref
                ? t.orders.books.quotaEmptyHint
                : t.orders.books.quotaEmptyHintInline
          }
          actionSlot={
            search.trim() || !catalogHref ? undefined : (
              <Link href={catalogHref}>
                <Button variant="outline" size="md">
                  {t.orders.books.goToCatalog}
                </Button>
              </Link>
            )
          }
        />
      ) : (
        <FadeIn key={step.id}>
          <OrderRecordsTable query={query} />
        </FadeIn>
      )}
    </div>
  );
}
