"use client";

/**
 * The product's terms, over the book — what "ดูรายละเอียดสินค้า" opens on
 * `/orders/[productId]`.
 *
 * A modal rather than a link to the catalogue page: the IC opening it is in the
 * middle of a book and wants the coupon or the barriers for a moment, not to
 * leave the bookings behind. The full page is still one click away at the
 * bottom.
 *
 * The rows are the product page's own (`structuredProductRows`,
 * `thaiProductRows`), so the two can never disagree about a term — and the
 * documents are offered through the same `ProductDocumentActions`, since an IC
 * looking at the terms mid-book is often about to send them to a client — which
 * on that button is now a logged Proposal rather than a download.
 */

import { useT } from "@/i18n/I18nProvider";
import type { Dictionary } from "@/i18n/dictionaries/th";
import { useState } from "react";
import { LocaleLink as Link } from "@/i18n/navigation";
import { Button } from "@sarunyu/system-one";
import { ArrowRightIcon } from "@phosphor-icons/react";
import { ResponsiveBottomSheetModal } from "@/components/ui/responsive-bottom-sheet-modal";
import {
  DetailTable,
  structuredProductRows,
  type DetailRow,
} from "@/features/catalog/structured-product/components/StructuredProductDetail";
import { ProductDocumentActions } from "@/features/catalog/components/ProductDocumentActions";
import { FCNPresentationModal } from "@/features/catalog/structured-product/components/FCNPresentationModal";
import { PackageFilesModal } from "@/features/catalog/components/PackageFilesModal";
import { thaiProductRows } from "@/features/catalog/structured-product/components/ThaiStructuredProductDetail";
import { getThaiStructuredProduct } from "@/features/catalog/structured-product/lib/thai-structured-data";
import { catalogHrefFor, type BookableProduct } from "@/features/orders/lib/bookable-products";
import { ProposalTallyLine } from "./ProposalTallyLine";
import { useOrderBook } from "@/features/orders/hooks/use-order-books";
import { useSendProposal } from "@/features/orders/hooks/use-send-proposal";
import { ProductLogos } from "./ProductLogos";

/**
 * The rows for whichever desk wrote the product. The Thai desk's bookable shape
 * is a conversion that drops the theme's own columns, so those come from the
 * source row rather than from `product`.
 */
function termsFor(product: BookableProduct, t: Dictionary, minTicket?: number): DetailRow[] {
  if (product.id.startsWith("thai-")) {
    const source = getThaiStructuredProduct(product.id);
    if (source) return thaiProductRows(source);
  }
  // `link` is the catalogue page's pointer to the product family; it goes
  // nowhere from here, so it reads as plain text.
  return structuredProductRows(product, t, minTicket).map((row) => ({ ...row, link: false }));
}

export function ProductTermsModal({
  product,
  open,
  onClose,
}: {
  product: BookableProduct;
  open: boolean;
  onClose: () => void;
}) {
  const t = useT();
  // The minimum row reads the book's own figure — see `structuredProductRows`.
  const { data: book } = useOrderBook(product.id);
  const [doc, setDoc] = useState<"presentation" | "package" | null>(null);
  // Its own toast stack: this modal is mounted by hosts that have none, and
  // the send has to be able to report from inside it.
  const proposal = useSendProposal();

  // One modal at a time: the document opens in place of the terms, so two
  // sheets never stack on a phone. The same applies to the send dialog, which
  // is why it closes the terms the way a document does.
  const openDoc = (which: "presentation" | "package") => {
    onClose();
    setDoc(which);
  };

  return (
    <>
      <ResponsiveBottomSheetModal
        open={open}
        onClose={onClose}
        title={t.orders.terms.title}
        titleId="product-terms-title"
        desktopMaxWidth="max-w-[614px]"
      >
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pt-3 pb-4 md:px-6">
          <div className="flex items-center gap-3">
            <ProductLogos logos={product.logos} />
            <div className="flex min-w-0 flex-1 flex-col">
              <p className="type-body-1 truncate font-bold text-foreground">{product.underlying}</p>
              <p className="type-caption text-muted-foreground">{t.orders.terms.underlying}</p>
            </div>
            <div className="flex shrink-0 flex-col items-end">
              <p className="type-body-1 font-bold text-brand-600">{product.coupon}</p>
              <p className="type-caption text-muted-foreground">{t.orders.terms.coupon}</p>
            </div>
          </div>

          <DetailTable rows={termsFor(product, t, book?.minTicket)} />

          {/* Stacked and centred: the documents first, as the one primary
              action; the full page under it as a plain button, since leaving
              is the quieter choice here. */}
          {/* One shared width so the pair reads as a set; the height is
              inline on the plain button because the library's own size
              classes sit outside Tailwind's layers and would win over a class. */}
          <div className="mx-auto flex w-[240px] max-w-full flex-col gap-2">
            <ProductDocumentActions
              onSendProposal={() => {
                onClose();
                proposal.send(product);
              }}
              onPresentation={() => openDoc("presentation")}
              onPackage={() => openDoc("package")}
            />
            <ProposalTallyLine productId={product.id} />
            <Link href={catalogHrefFor(product)} className="block">
              <Button
                variant="plain"
                size="md"
                className="w-full"
                style={{ height: 48 }}
                rightIcon={<ArrowRightIcon size={16} />}
              >
                {t.orders.terms.goToProduct}
              </Button>
            </Link>
          </div>
        </div>
      </ResponsiveBottomSheetModal>

      <FCNPresentationModal
        product={product}
        open={doc === "presentation"}
        onClose={() => setDoc(null)}
      />
      <PackageFilesModal product={product} open={doc === "package"} onClose={() => setDoc(null)} />
      {proposal.ui}
    </>
  );
}
