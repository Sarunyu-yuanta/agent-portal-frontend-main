"use client";

/**
 * Order Management's "Create" — start an order, or send a Proposal, without
 * leaving the page.
 *
 * Opens the same booking modal a product page opens (`OrderBookingModal`) with
 * the asset and product pickers as lead panes on its track, so asset → product
 * → client → form all slide inside one modal. Toasts go through
 * `useQuotaBooking`.
 *
 * **Two jobs, one button.** A toggle on the first step switches between
 * placing an order and sending a Proposal (clients, then channels — the steps
 * the product pages' send dialog has). Order is the default. Offered-only
 * assets (`offered-products`) are listed only in Proposal mode.
 *
 * Where it appears:
 * - "ทั้งหมด" and each bookable desk's tab: the full button.
 * - An offered-only asset's tab (Mutual Fund): `fixed.kind === "offered"` — a
 *   "Send Proposal" button with no Order/Proposal toggle.
 * - Stock and TFEX: none. They are neither booked through the portal nor
 *   proposed.
 */

import { useState } from "react";
import { Button, SearchInput, useIsMobile } from "@sarunyu/system-one";
import { CaretRightIcon, PaperPlaneTiltIcon, PlusIcon } from "@phosphor-icons/react";
import { ORDER_BOOKING_ENABLED } from "@/config/feature-flags";
import { MUTUAL_FUND_CATALOG } from "@/features/catalog/mutual-fund/lib/mutual-fund-data";
import type { BookableProduct, Desk } from "@/features/orders/lib/bookable-products";
import { offeredProductId, type OfferedAsset } from "@/features/orders/lib/offered-products";
import { useMinTicketLabels, useUnbookableIds } from "@/features/orders/hooks/use-order-books";
import { useBookableShelves } from "@/features/orders/hooks/use-bookable-products";
import { BackButton } from "./BackButton";
import { OrderBookingModal } from "./OrderBookingModal";
import type { ProposalSubject } from "./SendProposalDialog";
import { useQuotaBooking } from "@/features/orders/hooks/use-quota-booking";
import { useT } from "@/i18n/I18nProvider";
import type { Dictionary } from "@/i18n/dictionaries/th";

type Mode = "order" | "proposal";

/** Labels are `t.orders.create.mode[id]`. */
const MODES: Mode[] = ["order", "proposal"];

/** An offered-only asset as the picker names it (its slug is `OfferedAsset`). */
type OfferedDesk = "Mutual Fund";
type Asset = Desk | OfferedDesk;

/** The asset a tab fixes the button to, if any. */
export type CreateFor = { kind: "desk"; desk: Desk } | { kind: "offered"; asset: OfferedAsset };

/** The bookable desks, in Order Management's tab order — the asset step. */
const DESKS: { asset: Desk; label: string }[] = [
  { asset: "Fixed Income", label: "Fixed Income" },
  { asset: "Thai Structured", label: "Thai Structured Product" },
  { asset: "Global Structured", label: "Global Structured Product" },
  { asset: "Global Bond", label: "Global Bond" },
];

const OFFERED: { asset: OfferedDesk; slug: OfferedAsset; label: string }[] = [
  { asset: "Mutual Fund", slug: "mutual-fund", label: "Mutual Fund" },
];

/** One row of the product step, whatever the asset. */
type PickItem = {
  key: string;
  title: string;
  coupon?: string;
  meta: string;
  /** What a Proposal is sent for. */
  subject: ProposalSubject;
  /** What an order books — bookable desks only. */
  bookable?: BookableProduct;
};

function uniqueBy<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const k = key(item);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Every fund in the catalogue, once each. Subject as `MutualFundDetail` sends it. */
const FUND_ITEMS: PickItem[] = uniqueBy(
  [
    ...Object.values(MUTUAL_FUND_CATALOG.topPerformers).flatMap((funds) => funds ?? []),
    ...MUTUAL_FUND_CATALOG.themes.flatMap((t) => t.funds),
  ],
  (f) => f.symbol,
).map((f) => ({
  key: `fund-${f.symbol}`,
  title: f.symbol,
  meta: f.name,
  subject: {
    id: offeredProductId("mutual-fund", f.symbol),
    underlying: f.symbol,
    documents: "Fund Fact Sheet",
  },
}));

/** @param minimum The minimum as written — the BFF card's in http mode. */
function bookableItem(p: BookableProduct, t: Dictionary, minimum = p.minInvestment): PickItem {
  return {
    key: p.id,
    title: p.underlying,
    coupon: p.coupon,
    meta: [p.productType, p.currency, minimum && t.orders.create.minimum(minimum)]
      .filter(Boolean)
      .join(" · "),
    subject: p,
    bookable: p,
  };
}

/**
 * @param fixed The asset this tab is — the picker opens on its products. Left
 *   out on "ทั้งหมด": the dialog asks for the asset first, and the product
 *   list gets a back arrow to it.
 * @param clientId Book for this client only — from the client's profile. The
 *   booking modal skips its client list; a Proposal goes to them alone.
 */
export function CreateOrderButton({ fixed, clientId }: { fixed?: CreateFor; clientId?: string }) {
  const t = useT();
  const booking = useQuotaBooking();
  const [picking, setPicking] = useState(false);
  const desk = fixed?.kind === "desk" ? fixed.desk : undefined;
  const proposalOnly = fixed?.kind === "offered";
  const startMode: Mode = proposalOnly ? "proposal" : "order";
  /** The asset the tab fixes, if it fixes one — the picker starts on its products. */
  const fixedAsset: Asset | undefined =
    fixed?.kind === "offered" ? OFFERED.find((o) => o.slug === fixed.asset)?.asset : desk;
  const [mode, setMode] = useState<Mode>(startMode);
  const [search, setSearch] = useState("");
  /** The asset chosen in the dialog, when the tab did not fix one. */
  const [chosenAsset, setChosenAsset] = useState<Asset | null>(null);
  const activeAsset: Asset | null = fixedAsset ?? chosenAsset;
  /**
   * The asset the product pane is about, which lags `chosenAsset` on the way
   * back: both panes stay mounted to slide, and clearing it with the selection
   * would empty the product list while it is still sliding out. Set together
   * with `chosenAsset` going forward; never cleared on Back.
   */
  const [shownAsset, setShownAsset] = useState<Asset | null>(null);
  const listAsset: Asset | null = fixedAsset ?? shownAsset;
  /** The product chosen to book — which moves the flow on to the client list. */
  const [product, setProduct] = useState<BookableProduct | null>(null);
  /** The product the client panes are about; lags `product` on Back the same
   *  way `shownAsset` lags `chosenAsset`. */
  const [shownProduct, setShownProduct] = useState<BookableProduct | null>(null);
  /** The same pair for a Proposal. */
  const [subject, setSubject] = useState<ProposalSubject | null>(null);
  const [shownSubject, setShownSubject] = useState<ProposalSubject | null>(null);
  const isMobile = useIsMobile();
  const closed = useUnbookableIds();
  const minimums = useMinTicketLabels();
  /** Each desk's products — read while the dialog is open (http mode); `undefined` while loading. */
  const shelf = useBookableShelves(picking);
  /**
   * Only what can still be booked. A product that is full, or whose order has
   * gone, is not something to start an order on — it was listed greyed out at
   * first, and the IC had to scroll past the dead ones to find the live.
   *
   * A product with no book yet has had nothing booked on it, so it is open.
   */
  const itemsFor = (a: Asset): PickItem[] | undefined =>
    a === "Mutual Fund"
      ? FUND_ITEMS
      : shelf(a)
          ?.filter((p) => !closed.has(p.id))
          .map((p) => bookableItem(p, t, minimums?.get(p.id)));
  const listed = listAsset ? itemsFor(listAsset) : [];
  /** The chosen desk's products have not arrived yet (http mode only). */
  const listLoading = listed === undefined;
  const items = listed ?? [];

  const query = search.trim().toLowerCase();
  const shown = query
    ? items.filter((item) =>
        [item.title, item.coupon, item.meta].some((text) =>
          (text ?? "").toLowerCase().includes(query),
        ),
      )
    : items;

  if (!ORDER_BOOKING_ENABLED) return null;

  const close = () => {
    setPicking(false);
    setMode(startMode);
    setSearch("");
    setChosenAsset(null);
    setShownAsset(null);
    setProduct(null);
    setShownProduct(null);
    setSubject(null);
    setShownSubject(null);
  };

  const backToAssets = () => {
    setChosenAsset(null);
    setSearch("");
  };

  /** A different job is a different flow — start it from its first step. */
  const switchMode = (next: Mode) => {
    if (next === mode) return;
    setMode(next);
    setSearch("");
    setChosenAsset(null);
    setProduct(null);
    setSubject(null);
  };

  const assets = mode === "order" ? DESKS : [...DESKS, ...OFFERED];
  const assetLabel = (a: Asset) => [...DESKS, ...OFFERED].find((x) => x.asset === a)?.label ?? a;

  /** Order or Proposal — the same pill toggle as the evidence step's. */
  const modeToggle = (
    <div
      role="group"
      aria-label={t.orders.create.modeAria}
      className="flex gap-1 rounded-lg bg-[var(--bg-default-secondary)] p-1"
    >
      {MODES.map((m) => (
        <button
          key={m}
          type="button"
          aria-pressed={mode === m}
          onClick={() => switchMode(m)}
          className={`flex-1 cursor-pointer rounded-md px-3 py-1.5 text-body-sm font-semibold transition-colors ${
            mode === m
              ? "bg-white text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {t.orders.create.mode[m]}
        </button>
      ))}
    </div>
  );

  const assetPane = (
    <div className="flex flex-col gap-3 px-4 pt-3 pb-4 md:px-6">
      {modeToggle}
      <p className="pt-1 text-label font-semibold text-muted-foreground">
        {t.orders.create.pickAsset}
      </p>
      <div className="flex flex-col gap-2">
        {assets.map(({ asset: a, label }) => {
          const loaded = itemsFor(a);
          const count = loaded?.length ?? 0;
          return (
            <button
              key={a}
              type="button"
              disabled={!loaded || count === 0}
              onClick={() => {
                setShownAsset(a);
                setChosenAsset(a);
              }}
              className={`flex items-center gap-3 rounded-xl border px-3 py-3 text-left transition-colors ${
                count > 0
                  ? "cursor-pointer border-border/60 hover:border-border hover:bg-muted/40"
                  : "cursor-not-allowed border-border/40 opacity-60"
              }`}
            >
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-body-sm font-semibold text-foreground">{label}</span>
                <span className="text-label text-muted-foreground">
                  {!loaded
                    ? t.common.loading
                    : count > 0
                      ? mode === "order"
                        ? t.orders.create.openCount(count)
                        : t.orders.create.availableCount(count)
                      : t.orders.create.noneOpen}
                </span>
              </span>
              <CaretRightIcon size={14} className="shrink-0 text-muted-foreground" />
            </button>
          );
        })}
      </div>
    </div>
  );

  const productPane = (
    <div className="flex flex-col pb-4">
      {/* Pinned to the modal's scroller, as the client list's search is — the
          list can run for screens and narrowing it is the reason to scroll up. */}
      <div className="sticky top-0 z-10 flex flex-col gap-3 bg-white px-4 pt-3 pb-2 md:px-6">
        {/* On a desk tab this is the first step, so the toggle is here. */}
        {desk && modeToggle}
        {/* A phone's sheet has no arrow in its title row. */}
        {isMobile && !fixedAsset && (
          <div>
            <BackButton label={t.orders.back} onClick={backToAssets} />
          </div>
        )}
        <SearchInput
          value={search}
          onChange={setSearch}
          onClear={() => setSearch("")}
          placeholder={t.orders.create.searchProduct}
          size="sm"
          className="w-full"
        />
        <p className="text-label font-semibold text-muted-foreground">
          {listLoading ? t.common.loading : t.orders.create.pickProduct(shown.length)}
        </p>
      </div>
      <div className="flex flex-col gap-2 px-4 pt-1 md:px-6">
        {shown.length === 0 ? (
          <p className="py-8 text-center text-body-sm text-muted-foreground">
            {listLoading
              ? t.common.loading
              : query
                ? t.orders.create.noProductMatch
                : t.orders.create.noneOpenNow}
          </p>
        ) : (
          shown.map((item) => (
            <ProductRow
              key={item.key}
              item={item}
              onPick={() => {
                // Together, so the next pane is about this product before it
                // starts sliding in. The search and the asset are kept, so Back
                // lands on the same list.
                if (mode === "proposal") {
                  setShownSubject(item.subject);
                  setSubject(item.subject);
                } else if (item.bookable) {
                  setShownProduct(item.bookable);
                  setProduct(item.bookable);
                }
              }}
            />
          ))
        )}
      </div>
    </div>
  );

  const picked = mode === "order" ? product : subject;
  const baseTitle = mode === "order" ? t.orders.create.createOrder : t.orders.proposal.send;

  return (
    <>
      <Button
        variant="primary"
        size="lg"
        className="shrink-0"
        // Inline, as on the transaction tabs' filter button: the library's
        // fixed height is unlayered and beats a class, and the button has to
        // stand as tall as the search beside it.
        style={{ height: "auto" }}
        leftIcon={
          proposalOnly ? (
            <PaperPlaneTiltIcon size={16} weight="fill" />
          ) : (
            <PlusIcon size={16} weight="bold" />
          )
        }
        onClick={() => setPicking(true)}
      >
        {proposalOnly ? t.orders.proposal.send : t.orders.create.button}
      </Button>

      {/* One modal for the whole flow — asset, product, then either the
          booking (client, form, summary) or the Proposal (clients, channels) —
          so each step slides on from the last. */}
      <OrderBookingModal
        open={picking}
        mode={mode}
        product={shownProduct}
        subject={shownSubject}
        lead={{
          panes: fixedAsset ? [productPane] : [assetPane, productPane],
          index: picked ? null : fixedAsset ? 0 : chosenAsset ? 1 : 0,
          title: activeAsset ? `${baseTitle} · ${assetLabel(activeAsset)}` : baseTitle,
          // Back to the asset step — only where this flow asked for one.
          onBack: !fixedAsset && chosenAsset ? backToAssets : undefined,
        }}
        fixedClientId={clientId}
        // From the client list (or a fixed client's form) back to the products.
        onBack={() => (mode === "order" ? setProduct(null) : setSubject(null))}
        onClose={close}
        onNotice={booking.notice}
        onBooked={booking.markBooked}
      />

      {booking.ui}
    </>
  );
}

/** One product to pick — every row here is still open. */
function ProductRow({ item, onPick }: { item: PickItem; onPick: () => void }) {
  return (
    <button
      type="button"
      onClick={onPick}
      className="flex cursor-pointer items-center gap-3 rounded-xl border border-border/60 px-3 py-2.5 text-left transition-colors hover:border-border hover:bg-muted/40"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-body-sm font-semibold text-foreground">
          {item.title}
          {item.coupon && (
            <span className="text-primary-action ml-1.5 font-semibold">{item.coupon}</span>
          )}
        </span>
        {item.meta && (
          <span className="truncate text-label text-muted-foreground">{item.meta}</span>
        )}
      </span>
      <CaretRightIcon size={14} className="shrink-0 text-muted-foreground" />
    </button>
  );
}
