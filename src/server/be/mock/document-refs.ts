/**
 * The mock backend's `DocumentRef`s — one id scheme for every product file,
 * `doc-<sp|fi|gb|ap|mf>-<product / plan / fund id>-<kind>`, so `documents.ts` can serve any of them.
 */

import type { Up } from "@/server/contract";

type DocumentRef = Up<"DocumentRef">;
type Kind = DocumentRef["kind"];

export const PDF = "application/pdf" as const;
export const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" as const;
const MB = 1024 * 1024;

/** A structured product's package — the six files the package sheet has always listed. */
const PACKAGE: [kind: Kind, prefix: string, ext: "pdf" | "xlsx", megabytes: number][] = [
  ["PRESENTATION", "FCN_Presentation", "pdf", 1.2],
  ["TERM_SHEET", "Term_Sheet", "pdf", 0.8],
  ["PROSPECTUS", "Prospectus", "pdf", 3.4],
  ["RISK_DISCLOSURE", "Risk_Disclosure", "pdf", 0.5],
  ["KEY_FACT_STATEMENT", "KFS", "pdf", 0.3],
  ["SUBSCRIPTION_FORM", "Subscription_Form", "xlsx", 0.1],
];

export const documentId = (
  scope: "sp" | "fi" | "gb" | "ap" | "mf",
  productId: string,
  kind: Kind,
) => `doc-${scope}-${productId}-${kind.toLowerCase()}`;

/** `underlying` as the card writes it ("KO - WMT"); the files are named after it ("KO-WMT"). */
export function packageDocuments(productId: string, underlying: string): DocumentRef[] {
  const slug = underlying.replace(/ - /g, "-");
  return PACKAGE.map(([kind, prefix, ext, megabytes]) => ({
    documentId: documentId("sp", productId, kind),
    kind,
    fileName: `${prefix}_${slug}.${ext}`,
    mediaType: ext === "pdf" ? PDF : XLSX,
    sizeBytes: Math.round(megabytes * MB),
  }));
}

/** A global bond's Factsheet (list rows) and Term Sheet (issuer page). */
export function globalBondDocuments(bondId: string, name: string): DocumentRef[] {
  // "AAPL 1 3/8 05/05/26" → "AAPL_1_3-8_05-05-26_Factsheet.pdf"
  const base = name.replace(/\//g, "-").replace(/[^A-Za-z0-9.-]+/g, "_");
  const suffix = { FACTSHEET: "Factsheet", TERM_SHEET: "Term_Sheet" } as const;
  return (["FACTSHEET", "TERM_SHEET"] as const).map((kind) => ({
    documentId: documentId("gb", bondId, kind),
    kind,
    fileName: `${base}_${suffix[kind]}.pdf`,
    mediaType: PDF,
    sizeBytes: 524288,
  }));
}

/** A fund's prospectus — the detail page's "ดูหนังสือชี้ชวน" row. */
export function fundDocuments(fundId: string, symbol: string): DocumentRef[] {
  return [
    {
      documentId: documentId("mf", fundId, "PROSPECTUS"),
      kind: "PROSPECTUS",
      fileName: `${symbol.replace(/[^A-Za-z0-9.-]+/g, "_")}_Prospectus.pdf`,
      mediaType: PDF,
      sizeBytes: 2097152,
    },
  ];
}

/** An advisory plan's sheet files — its factsheet and risk disclosure. */
export function advisoryPlanDocuments(planId: string): DocumentRef[] {
  const suffix = { FACTSHEET: "Factsheet", RISK_DISCLOSURE: "Risk_Disclosure" } as const;
  return (["FACTSHEET", "RISK_DISCLOSURE"] as const).map((kind) => ({
    documentId: documentId("ap", planId, kind),
    kind,
    fileName: `${planId}_${suffix[kind]}.pdf`,
    mediaType: PDF,
    sizeBytes: 419430,
  }));
}
