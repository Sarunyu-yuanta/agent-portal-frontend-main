import "server-only";
import { UpstreamError, type UpstreamResponse } from "@/server/be/upstream";
import { buildZip } from "@/server/zip";
import type { UpstreamRawCall } from "./handler";
import { BffError, validationFailed } from "./problem";

/**
 * Documents (docs/api/openapi/bff/paths/documents.yaml). The browser opens
 * these URLs itself — a link or a new tab — on the session cookie, so neither
 * the access token nor a file URL ever reaches it. Files stream through; the
 * BFF keeps none.
 */

const DOCUMENT_ID = /^[A-Za-z0-9._-]{1,128}$/;
const ZIP_NAME = /^[A-Za-z0-9._-]{1,80}$/;
const MAX_PACKAGE_FILES = 20;

/** The headers of the backend's answer that describe the file, passed on as they are. */
const PASSED = ["content-length", "content-range", "accept-ranges", "etag"] as const;

/** `attachment; filename*=UTF-8''KFS_KO-WMT.pdf` → "KFS_KO-WMT.pdf" */
export function fileNameOf(disposition: string | undefined): string | undefined {
  if (!disposition) return undefined;
  const star = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(disposition);
  if (star) {
    try {
      return decodeURIComponent(star[1]!.trim());
    } catch {
      return undefined;
    }
  }
  return /filename\s*=\s*"?([^";]+)"?/.exec(disposition)?.[1]?.trim();
}

/** RFC 6266: an ASCII fallback for old clients, the UTF-8 name for the rest. */
function contentDisposition(type: "inline" | "attachment", fileName: string): string {
  const fallback = fileName.replace(/[^\x20-\x7e]|["\\]/g, "_");
  return `${type}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

function contentPath(documentId: string) {
  return `/documents/${encodeURIComponent(documentId)}/content`;
}

async function bytesOf(body: unknown): Promise<Uint8Array> {
  if (body instanceof Uint8Array) return body;
  if (body instanceof ReadableStream) return new Uint8Array(await new Response(body).arrayBuffer());
  return new Uint8Array();
}

function streamOf(body: UpstreamResponse["body"]): BodyInit {
  if (body instanceof ReadableStream) return body;
  if (body instanceof Uint8Array) return body as Uint8Array<ArrayBuffer>;
  return new Uint8Array();
}

/**
 * `GET /documents/{documentId}?disposition=` → `GET /v1/documents/{id}/content`,
 * streamed through with the disposition asked for and the backend's file name.
 * `Range` goes to the backend and its 206 comes back.
 */
export async function openDocument(
  upstreamRaw: UpstreamRawCall,
  request: Request,
  documentId: string,
): Promise<Response> {
  if (!DOCUMENT_ID.test(documentId)) {
    throw validationFailed("documentId", "INVALID", "not a document id");
  }
  const disposition = new URL(request.url).searchParams.get("disposition") ?? "attachment";
  if (disposition !== "inline" && disposition !== "attachment") {
    throw validationFailed("disposition", "INVALID", "disposition must be inline or attachment");
  }
  const range = request.headers.get("range");
  const file = await upstreamRaw({
    method: "GET",
    path: contentPath(documentId),
    binary: true,
    ...(range && { headers: { Range: range } }),
  });
  const from = file.headers ?? {};
  const headers = new Headers({
    "Content-Type": from["content-type"] ?? "application/octet-stream",
    "Content-Disposition": contentDisposition(
      disposition,
      fileNameOf(from["content-disposition"]) ?? documentId,
    ),
    "Cache-Control": "private, max-age=300",
    "X-Content-Type-Options": "nosniff",
  });
  for (const name of PASSED) if (from[name]) headers.set(name, from[name]);
  return new Response(streamOf(file.body), { status: file.status, headers });
}

/** "KFS.pdf" twice → "KFS.pdf", "KFS (2).pdf" — an archive cannot hold the same name twice. */
function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    if (count === 1) return name;
    const dot = name.lastIndexOf(".");
    return dot > 0 ? `${name.slice(0, dot)} (${count})${name.slice(dot)}` : `${name} (${count})`;
  });
}

/**
 * `GET /documents/package?ids=&fileName=` — the files as one ZIP. All or
 * nothing: a package missing its Term Sheet must not look complete, so any
 * file that cannot be fetched fails the call (503; 404 when the backend says
 * the file does not exist, 401/403 as the backend said).
 */
export async function downloadPackage(
  upstreamRaw: UpstreamRawCall,
  request: Request,
): Promise<Response> {
  const search = new URL(request.url).searchParams;
  const ids = [
    ...new Set(
      search
        .getAll("ids")
        .flatMap((v) => v.split(","))
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  ];
  if (ids.length === 0) throw validationFailed("ids", "REQUIRED", "ids is required");
  if (ids.length > MAX_PACKAGE_FILES) {
    throw validationFailed("ids", "TOO_MANY", `at most ${MAX_PACKAGE_FILES} documents`);
  }
  if (!ids.every((id) => DOCUMENT_ID.test(id))) {
    throw validationFailed("ids", "INVALID", "not a document id");
  }
  const zipName = search.get("fileName") ?? "documents";
  if (!ZIP_NAME.test(zipName)) {
    throw validationFailed("fileName", "INVALID", "letters, digits, '.', '_' and '-' only");
  }

  const files = await Promise.all(
    ids.map(async (id) => {
      try {
        const file = await upstreamRaw({ method: "GET", path: contentPath(id), binary: true });
        return {
          name: fileNameOf(file.headers?.["content-disposition"]) ?? id,
          data: await bytesOf(file.body),
        };
      } catch (error) {
        if (error instanceof UpstreamError && [401, 403, 404].includes(error.status)) throw error;
        throw new BffError(503, "UPSTREAM_UNAVAILABLE", "Service unavailable", {
          detail: `Document ${id} could not be fetched; the package was not built.`,
        });
      }
    }),
  );
  const names = uniqueNames(files.map((f) => f.name));
  const zip = buildZip(files.map((f, i) => ({ name: names[i]!, data: f.data })));
  return new Response(zip as Uint8Array<ArrayBuffer>, {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": contentDisposition("attachment", `${zipName}.zip`),
      "Content-Length": String(zip.byteLength),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
