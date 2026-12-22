/**
 * Mock backend — `GET /v1/documents/{documentId}/content`
 * (docs/api/openapi/upstream/paths/documents.yaml).
 *
 * Serves every `DocumentRef` the mock catalogue hands out with a generated,
 * plainly fictional file: a one-page PDF (or a one-sheet XLSX for a
 * subscription form) naming the file and saying it is a sample, padded to the
 * ref's `sizeBytes` so the size the package sheet prints is the size you get.
 * `Range` answers 206 with the slice asked for.
 */

import type { Up } from "@/server/contract";
import { buildZip } from "@/server/zip";
import { requireAccessToken } from "./auth";
import { structuredProductDocuments } from "./catalog";
import { advisoryDocuments } from "./catalog-advisory";
import { bondDocuments } from "./catalog-bonds";
import { fundFileRefs } from "./catalog-funds";
import { PDF } from "./document-refs";
import { houseViewDocuments, researchDocuments } from "./insights";
import { ok, problem, type MockRoutes } from "./router";

type DocumentRef = Up<"DocumentRef">;

const SAMPLE_LINES = [
  "Yuanta Agent Portal - mock backend",
  "Fictional sample document for development and testing.",
  "Not an offer, not investment advice, not a real product document.",
];

/** Fixed, so a file's bytes (and its ETag) never change between calls. */
const MODIFIED = new Date(2026, 0, 1, 9, 0, 0);

const ascii = (text: string) => text.replace(/[^\x20-\x7e]/g, "?").replace(/[()\\]/g, "\\$&");

/**
 * A valid one-page PDF. The padding is a block of comment lines between the
 * last object and the cross-reference table, which readers skip.
 */
function pdf(ref: DocumentRef): Uint8Array {
  const text = [ref.fileName, `Kind: ${ref.kind}`, "", ...SAMPLE_LINES]
    .map((line, i) => `BT /F1 ${i === 0 ? 16 : 11} Tf 56 ${780 - i * 22} Td (${ascii(line)}) Tj ET`)
    .join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const tail = (startxref: number) =>
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("") +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${startxref}\n%%EOF\n`;
  // The tail's length depends on where it starts; two passes settle it.
  let padding = 0;
  for (let pass = 0; pass < 3; pass += 1) {
    padding = Math.max(0, ref.sizeBytes - body.length - tail(body.length + padding).length);
  }
  const line = `%${"0".repeat(78)}\n`;
  let pad = line.repeat(Math.floor(padding / line.length));
  const rest = padding - pad.length;
  if (rest >= 2) pad += `%${"0".repeat(rest - 2)}\n`;
  else pad += " ".repeat(rest);
  return new TextEncoder().encode(body + pad + tail(body.length + pad.length));
}

/** A one-sheet workbook, stored uncompressed and padded inside the sheet XML. */
function xlsx(ref: DocumentRef): Uint8Array {
  const xml = (s: string) =>
    new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>\n${s}`);
  const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const rows = [ref.fileName, ...SAMPLE_LINES]
    .map(
      (line, i) =>
        `<row r="${i + 1}"><c r="A${i + 1}" t="inlineStr"><is><t>${escape(line)}</t></is></c></row>`,
    )
    .join("");
  const parts = (padding: number) => [
    {
      name: "[Content_Types].xml",
      data: xml(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
          "</Types>",
      ),
      store: true,
    },
    {
      name: "_rels/.rels",
      data: xml(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
          "</Relationships>",
      ),
      store: true,
    },
    {
      name: "xl/workbook.xml",
      data: xml(
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
          '<sheets><sheet name="Form" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
      store: true,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: xml(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
          "</Relationships>",
      ),
      store: true,
    },
    {
      name: "xl/worksheets/sheet1.xml",
      data: xml(
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData>${" ".repeat(padding)}</worksheet>`,
      ),
      store: true,
    },
  ];
  const bare = buildZip(parts(0), MODIFIED).length;
  return buildZip(parts(Math.max(0, ref.sizeBytes - bare)), MODIFIED);
}

let byId: Map<string, DocumentRef> | undefined;
function findDocument(id: string): DocumentRef | undefined {
  byId ??= new Map(
    [
      ...structuredProductDocuments(),
      ...bondDocuments(),
      ...fundFileRefs(),
      ...advisoryDocuments(),
      ...houseViewDocuments(),
      ...researchDocuments(),
    ].map((d) => [d.documentId, d]),
  );
  return byId.get(id);
}

const cache = new Map<string, Uint8Array>();
function contentOf(ref: DocumentRef): Uint8Array {
  let bytes = cache.get(ref.documentId);
  if (!bytes) {
    bytes = ref.mediaType === PDF ? pdf(ref) : xlsx(ref);
    cache.set(ref.documentId, bytes);
  }
  return bytes;
}

/** "bytes=0-99" · "bytes=100-" · "bytes=-50" → [start, end] inclusive, or null. */
function range(header: string | undefined, size: number): [number, number] | null {
  const m = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null;
  if (!m || (!m[1] && !m[2])) return null;
  if (!m[1]) return [Math.max(0, size - Number(m[2])), size - 1];
  const start = Number(m[1]);
  const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start <= end && start < size ? [start, end] : null;
}

export const documentRoutes: MockRoutes = {
  "GET /documents/{documentId}/content": (ctx) => {
    requireAccessToken(ctx);
    const ref = findDocument(ctx.params.documentId ?? "");
    if (!ref) throw problem(404, "DOCUMENT_NOT_FOUND", "Document not found", ctx.requestId);
    const bytes = contentOf(ref);
    const headers: Record<string, string> = {
      "content-type": ref.mediaType,
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(ref.fileName)}`,
      "accept-ranges": "bytes",
      etag: `"${ref.documentId}-1"`,
    };
    const asked = Object.entries(ctx.headers ?? {}).find(([k]) => k.toLowerCase() === "range")?.[1];
    const slice = range(asked, bytes.length);
    if (slice) {
      const [start, end] = slice;
      return ok(bytes.subarray(start, end + 1), 206, {
        ...headers,
        "content-range": `bytes ${start}-${end}/${bytes.length}`,
        "content-length": String(end - start + 1),
      });
    }
    return ok(bytes, 200, { ...headers, "content-length": String(bytes.length) });
  },
};
