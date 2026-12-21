import { env } from "@/config/env";

/**
 * Links to the BFF's document endpoints (contract: Documents). The browser
 * opens them itself — a download or a new tab — authorised by the session
 * cookie, so no token and no file URL is ever handed to the page.
 */

function bffUrl(path: string, query: Record<string, string>): string {
  const base = env.apiBaseUrl.replace(/\/$/, "");
  const search = new URLSearchParams(query).toString();
  return `${base}${path}${search ? `?${search}` : ""}`;
}

/** One file: `attachment` saves it (the default), `inline` opens it in the browser. */
export function documentHref(
  documentId: string,
  disposition: "inline" | "attachment" = "attachment",
): string {
  return bffUrl(`/documents/${encodeURIComponent(documentId)}`, { disposition });
}

/** The ZIP name the BFF accepts: letters, digits, `.`, `_`, `-` (others become `_`). */
export function zipFileName(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80) || "documents";
}

/** Several files as one ZIP named `fileName`.zip (at most 20). */
export function documentPackageHref(documentIds: readonly string[], fileName: string): string {
  return bffUrl("/documents/package", {
    ids: documentIds.join(","),
    fileName: zipFileName(fileName),
  });
}

/** Starts a download of `href` without leaving the page. */
export function downloadFrom(href: string): void {
  const link = document.createElement("a");
  link.href = href;
  link.rel = "noopener";
  link.download = "";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/** "1.2 MB" — how the package sheet writes a file's size. */
export function fileSizeText(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
