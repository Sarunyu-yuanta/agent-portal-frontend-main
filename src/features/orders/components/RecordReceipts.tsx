"use client";

/**
 * The receipts a record row opens — a booking's (`BookingDetailModal`) or an
 * offer's (`ProposalDetailModal`) — from the row's ids alone.
 *
 * A row from `/orders/records` carries no book, and the receipt has to show
 * the live one anyway: a snapshot kept "ยกเลิก" on offer after the back office
 * had already picked the order up. So the book is read here, by product
 * (`useOrderBook`), and the booking found in it. Rendered only while open; the
 * modal appears once the book is in hand.
 */

import { useEffect } from "react";
import type { ToastStatus } from "@sarunyu/system-one";
import { useT } from "@/i18n/I18nProvider";
import { useClients } from "@/features/clients/hooks/use-clients";
import { useOrderBook, useRosterReadiness } from "@/features/orders/hooks/use-order-books";
import { PLACEHOLDER_PRODUCT } from "@/features/orders/lib/bookable-products";
import { useBookableProduct } from "@/features/orders/hooks/use-bookable-products";
import {
  checksAtBooking,
  dealStatus,
  emailStatus,
  paymentStatus,
} from "@/features/orders/lib/booking-status";
import type { ProposalLog } from "@/types/order";
import { BookingDetailModal } from "./BookingDetailModal";
import { ProposalDetailModal } from "./ProposalDetailModal";

export function BookingReceipt({
  productId,
  bookingId,
  onClose,
  onNotice,
}: {
  productId: string;
  bookingId: string;
  onClose: () => void;
  onNotice: (message: string, status: ToastStatus) => void;
}) {
  const t = useT();
  const clients = useClients();
  const { data: book } = useOrderBook(productId);
  const product = useReceiptProduct(productId, onClose, onNotice);
  const readiness = useRosterReadiness(clients, product ?? PLACEHOLDER_PRODUCT);
  const booking = book?.allBookings.find((b) => b.id === bookingId);
  if (!book || !booking || !product) return null;
  return (
    <BookingDetailModal
      booking={booking}
      book={book}
      product={product}
      checks={checksAtBooking(booking, readiness.get(booking.clientId)?.items ?? [])}
      deal={dealStatus(booking, book, t)}
      payment={paymentStatus(booking, book, t)}
      email={emailStatus(booking, book, t)}
      onClose={onClose}
      onNotice={onNotice}
    />
  );
}

export function OfferReceipt({
  productId,
  offer,
  onClose,
  onNotice,
}: {
  productId: string;
  offer: ProposalLog;
  onClose: () => void;
  onNotice?: (message: string, status: ToastStatus) => void;
}) {
  const { data: book } = useOrderBook(productId);
  const product = useReceiptProduct(productId, onClose, onNotice);
  if (!book || !product) return null;
  return <ProposalDetailModal proposal={offer} book={book} product={product} onClose={onClose} />;
}

/**
 * The receipt's product. Mock mode has it at once (the row only opens when it
 * exists); http mode reads it, and a product gone from the catalogue closes the
 * receipt with the same notice mock mode gives at the click.
 */
function useReceiptProduct(
  productId: string,
  onClose: () => void,
  onNotice?: (message: string, status: ToastStatus) => void,
) {
  const t = useT();
  const { data: product, isLoading, error } = useBookableProduct(productId);
  const gone = !isLoading && !error && product === null;
  useEffect(() => {
    if (!gone) return;
    onNotice?.(t.states.notFoundProduct, "warning");
    onClose();
  }, [gone, onClose, onNotice, t]);
  return product;
}
