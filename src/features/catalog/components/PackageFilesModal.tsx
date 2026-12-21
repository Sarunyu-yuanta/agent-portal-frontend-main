"use client";

import { BottomSheet, Modal, useIsMobile } from "@sarunyu/system-one";
import { DownloadSimpleIcon, FilePdfIcon, FileXlsIcon } from "@phosphor-icons/react";
import type { StructuredProduct } from "@/features/catalog/structured-product/lib/structured-product-data";
import { useT } from "@/i18n/I18nProvider";
import type { Dictionary } from "@/i18n/dictionaries/th";
import { Skeleton } from "@/components/ui/skeleton";
import { useEndpoint } from "@/lib/api/endpoint";
import { documentPackageHref, downloadFrom, fileSizeText } from "@/lib/api/documents";
import {
  packageDocumentsEndpoint,
  type PackageDocument,
} from "@/features/catalog/api/structured-products.api";

type PackageFile = {
  name: string;
  type: "pdf" | "xlsx";
  description: string;
  size: string;
};

function getPackageFiles(slug: string, t: Dictionary): PackageFile[] {
  const docs = t.products.packageFiles.docs;
  return [
    {
      name: `FCN_Presentation_${slug}.pdf`,
      type: "pdf",
      description: docs.presentation,
      size: "1.2 MB",
    },
    { name: `Term_Sheet_${slug}.pdf`, type: "pdf", description: docs.termSheet, size: "0.8 MB" },
    { name: `Prospectus_${slug}.pdf`, type: "pdf", description: docs.prospectus, size: "3.4 MB" },
    {
      name: `Risk_Disclosure_${slug}.pdf`,
      type: "pdf",
      description: docs.riskDisclosure,
      size: "0.5 MB",
    },
    { name: `KFS_${slug}.pdf`, type: "pdf", description: docs.kfs, size: "0.3 MB" },
    {
      name: `Subscription_Form_${slug}.xlsx`,
      type: "xlsx",
      description: docs.subscriptionForm,
      size: "0.1 MB",
    },
  ];
}

/** The row label for each kind of package file. */
function kindLabel(kind: string, t: Dictionary): string {
  const docs = t.products.packageFiles.docs;
  const labels: Record<string, string> = {
    PRESENTATION: docs.presentation,
    TERM_SHEET: docs.termSheet,
    PROSPECTUS: docs.prospectus,
    RISK_DISCLOSURE: docs.riskDisclosure,
    KEY_FACT_STATEMENT: docs.kfs,
    SUBSCRIPTION_FORM: docs.subscriptionForm,
  };
  return labels[kind] ?? kind;
}

/** A backend file as the sheet lists it (http mode). */
function toPackageFile(d: PackageDocument, t: Dictionary): PackageFile {
  return {
    name: d.fileName,
    type: d.mediaType === "application/pdf" ? "pdf" : "xlsx",
    description: kindLabel(d.kind, t),
    size: fileSizeText(d.sizeBytes),
  };
}

/** Stands in for the file rows while the list loads (http mode). */
function FileListSkeleton() {
  return (
    <div className="flex flex-col gap-1" aria-busy="true">
      <Skeleton className="mb-3 h-4 w-56" />
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-xl px-3 py-3">
          <Skeleton className="size-10 shrink-0 rounded-lg" />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-3 w-32" />
          </div>
          <Skeleton className="h-3 w-12 shrink-0" />
        </div>
      ))}
    </div>
  );
}

function FileIcon({ type }: { type: PackageFile["type"] }) {
  if (type === "xlsx") {
    return (
      <div
        className="flex size-10 shrink-0 items-center justify-center rounded-lg"
        style={{ backgroundColor: "#dcfce7" }}
      >
        <FileXlsIcon size={22} weight="fill" color="#16a34a" />
      </div>
    );
  }
  return (
    <div
      className="flex size-10 shrink-0 items-center justify-center rounded-lg"
      style={{ backgroundColor: "#fee2e2" }}
    >
      <FilePdfIcon size={22} weight="fill" color="#dc2626" />
    </div>
  );
}

function FileList({ files, slug }: { files: PackageFile[]; slug: string }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-0">
      <p className="mb-3 text-xs text-neutral-500">
        {t.products.packageFiles.summary(
          files.length,
          (s) => (
            <strong className="text-neutral-600">{s}</strong>
          ),
          `${slug}_Package.zip`,
        )}
      </p>
      <div className="flex flex-col gap-1">
        {files.map((file, i) => (
          <div
            key={file.name}
            className="flex items-center gap-3 rounded-xl px-3 py-3"
            style={{ backgroundColor: i % 2 === 0 ? "#f9fafb" : "white" }}
          >
            <FileIcon type={file.type} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="truncate text-sm font-medium text-neutral-900">{file.name}</p>
              <p className="text-xs text-neutral-500">{file.description}</p>
            </div>
            <span className="shrink-0 text-xs text-[#9ca3af]">{file.size}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

type PackageFilesModalProps = {
  product: StructuredProduct;
  open: boolean;
  onClose: () => void;
};

export function PackageFilesModal({ product, open, onClose }: PackageFilesModalProps) {
  const t = useT();
  const labels = t.products.packageFiles;
  const isMobile = useIsMobile();
  const slug = product.underlying.replace(/ - /g, "-");
  // http mode: the product's own files from the backend, read when the sheet
  // opens; mock mode lists the fixed six (and its download is the old notice).
  const isMock = packageDocumentsEndpoint.isMock;
  const { data: documents, error } = useEndpoint(packageDocumentsEndpoint, [product.id], {
    fallback: null,
    enabled: open && !isMock,
  });
  const files = isMock
    ? getPackageFiles(slug, t)
    : (documents ?? []).map((d) => toPackageFile(d, t));

  const handleDownload = () => {
    onClose();
    if (isMock) {
      alert(labels.downloading(`${slug}_Package.zip`, files.length));
      return;
    }
    if (documents?.length) {
      downloadFrom(
        documentPackageHref(
          documents.map((d) => d.documentId),
          `${slug}_Package`,
        ),
      );
    }
  };

  const body =
    isMock || (documents && documents.length > 0) ? (
      <FileList files={files} slug={slug} />
    ) : error || documents ? (
      <p className="py-6 text-center text-sm text-neutral-500">{labels.unavailable}</p>
    ) : (
      <FileListSkeleton />
    );

  if (isMobile) {
    return (
      <BottomSheet
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
        headerType="icon"
        leftIcon={<DownloadSimpleIcon size={20} color="#0a6ee7" />}
        title={labels.title}
        rightSide="action"
        actionLabel={labels.downloadZip}
        onActionClick={handleDownload}
        showHandle
        contentClassName="flex flex-col gap-0 overflow-y-auto pb-4 px-2"
      >
        {body}
      </BottomSheet>
    );
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: "rgba(0,0,0,0.45)", backdropFilter: "blur(2px)" }}
      onClick={onClose}
      role="presentation"
    >
      <div onClick={(e) => e.stopPropagation()}>
        <Modal
          variant="content"
          title={labels.title}
          showClose
          onClose={onClose}
          actionLayout="single"
          primaryLabel={labels.downloadAll}
          onPrimaryClick={handleDownload}
          className="w-[calc(var(--vw)*100-2rem)] max-w-[480px]"
        >
          {body}
        </Modal>
      </div>
    </div>
  );
}
