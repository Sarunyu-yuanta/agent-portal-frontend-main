// @vitest-environment node
/**
 * Documents, http mode: through the BFF routes and the mock backend, a file
 * streams through with the disposition asked for, a package comes back as a
 * ZIP of exactly the backend's files, and the screens' download buttons point
 * at them. Mock mode downloads nothing (the fixture's buttons are inert and
 * the package sheet shows a notice), so there is no fixture to compare bytes
 * with — the package sheet's file list is compared instead.
 */
import { inflateRawSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import { mockUpstream } from "@/server/be/mock";
import { setUpstreamForTests, UpstreamError } from "@/server/be/upstream";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as documentRoute from "@/app/api/v1/documents/[documentId]/route";
import * as packageRoute from "@/app/api/v1/documents/package/route";
import * as productRoute from "@/app/api/v1/catalog/structured-products/[productId]/route";
import * as fiOneRoute from "@/app/api/v1/catalog/fixed-income-bonds/[bondId]/route";
import * as gbListRoute from "@/app/api/v1/catalog/global-bonds/route";
import { fileSizeText } from "@/lib/api/documents";

let cookie = "";
const none = { params: Promise.resolve({}) };

type Route = {
  GET: (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
};
const ROUTES: [RegExp, Route, string?][] = [
  [/^\/api\/v1\/documents\/package$/, packageRoute as Route],
  [/^\/api\/v1\/documents\/([^/]+)$/, documentRoute as Route, "documentId"],
  [/^\/api\/v1\/catalog\/structured-products\/([^/]+)$/, productRoute as Route, "productId"],
  [/^\/api\/v1\/catalog\/fixed-income-bonds\/([^/]+)$/, fiOneRoute as Route, "bondId"],
  [/^\/api\/v1\/catalog\/global-bonds$/, gbListRoute as Route],
];

async function browserFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(
    new URL(String(input instanceof Request ? input.url : input), "http://localhost"),
    init,
  );
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  if (cookie) headers.set("cookie", cookie);
  if (request.method !== "GET") headers.set("origin", "http://localhost");
  const forward = new Request(request.url, {
    method: request.method,
    headers,
    body: request.method === "GET" ? undefined : await request.text(),
  });
  let response: Response | undefined;
  if (url.pathname === "/api/v1/session" && request.method === "POST") {
    response = await sessionRoute.POST(forward, none);
  } else {
    for (const [re, route, param] of ROUTES) {
      const m = re.exec(url.pathname);
      if (!m) continue;
      const params = param ? { [param]: decodeURIComponent(m[1]!) } : {};
      response = await route.GET(forward, { params: Promise.resolve(params) });
      break;
    }
  }
  if (!response) return new Response(null, { status: 404 });
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0] ?? "";
  return response;
}

async function signIn() {
  vi.resetModules();
  const auth = await import("@/features/auth/api/auth.api");
  await auth.signIn({ identifier: "100234", password: "correct-horse" });
}

/** The mock backend's own bytes for a file, read directly. */
async function backendBytes(documentId: string): Promise<Buffer> {
  const token = await mockUpstream({
    method: "POST",
    path: "/auth/token",
    body: { employeeId: "100234", password: "correct-horse" },
    requestId: "test",
  });
  const { accessToken } = token.body as { accessToken: string };
  const res = await mockUpstream({
    method: "GET",
    path: `/documents/${documentId}/content`,
    accessToken,
    binary: true,
    requestId: "test",
  });
  return Buffer.from(res.body as Uint8Array);
}

/** name → bytes, read from the central directory (enough for the BFF's own ZIPs). */
function unzip(zip: Buffer): Map<string, Buffer> {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const files = new Map<string, Buffer>();
  for (let i = 0; i < count; i += 1) {
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const extra = zip.readUInt16LE(at + 30);
    const comment = zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + size);
    files.set(name, method === 8 ? inflateRawSync(data) : Buffer.from(data));
    at += 46 + nameLength + extra + comment;
  }
  return files;
}

const bytesOf = async (res: Response) => Buffer.from(await res.arrayBuffer());

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "http");
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "/api/v1");
  vi.stubGlobal("fetch", browserFetch);
  cookie = "";
  resetServerEnvForTests();
  resetSessionStoreForTests();
});

afterEach(() => {
  setUpstreamForTests(undefined);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const KO_WMT = [
  "doc-sp-ko-wmt-presentation",
  "doc-sp-ko-wmt-term_sheet",
  "doc-sp-ko-wmt-prospectus",
  "doc-sp-ko-wmt-risk_disclosure",
  "doc-sp-ko-wmt-key_fact_statement",
  "doc-sp-ko-wmt-subscription_form",
];

describe("GET /documents/{documentId}", () => {
  it("streams the backend's file, as an attachment unless asked inline", async () => {
    await signIn();
    const id = "doc-sp-ko-wmt-key_fact_statement";
    const res = await fetch(`/api/v1/documents/${id}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toBe(
      `attachment; filename="KFS_KO-WMT.pdf"; filename*=UTF-8''KFS_KO-WMT.pdf`,
    );
    expect(res.headers.get("cache-control")).toBe("private, max-age=300");
    expect(res.headers.get("etag")).toBe(`"${id}-1"`);
    expect(await bytesOf(res)).toEqual(await backendBytes(id));

    const inline = await fetch(`/api/v1/documents/${id}?disposition=inline`);
    expect(inline.headers.get("content-disposition")).toMatch(/^inline; filename="KFS_KO-WMT.pdf"/);
  });

  it("passes a Range through and answers 206", async () => {
    await signIn();
    const id = "doc-sp-ko-wmt-prospectus";
    const whole = await backendBytes(id);
    const res = await fetch(`/api/v1/documents/${id}`, { headers: { Range: "bytes=100-199" } });
    expect(res.status).toBe(206);
    expect(res.headers.get("content-range")).toBe(`bytes 100-199/${whole.length}`);
    expect(await bytesOf(res)).toEqual(whole.subarray(100, 200));
  });

  it("refuses a bad disposition, an unknown file and a caller with no session", async () => {
    await signIn();
    const bad = await fetch("/api/v1/documents/doc-sp-ko-wmt-kfs?disposition=preview");
    expect(bad.status).toBe(400);
    const missing = await fetch("/api/v1/documents/doc-nope");
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { code: string }).code).toBe("DOCUMENT_NOT_FOUND");
    cookie = "";
    const anonymous = await fetch("/api/v1/documents/doc-sp-ko-wmt-term_sheet");
    expect(anonymous.status).toBe(401);
  });
});

describe("GET /documents/package", () => {
  it("zips exactly the backend's files, under their names", async () => {
    await signIn();
    const res = await fetch(
      `/api/v1/documents/package?ids=${KO_WMT.join(",")}&fileName=KO-WMT_Package`,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");
    expect(res.headers.get("content-disposition")).toMatch(
      /^attachment; filename="KO-WMT_Package.zip"/,
    );
    const files = unzip(await bytesOf(res));
    expect([...files.keys()]).toEqual([
      "FCN_Presentation_KO-WMT.pdf",
      "Term_Sheet_KO-WMT.pdf",
      "Prospectus_KO-WMT.pdf",
      "Risk_Disclosure_KO-WMT.pdf",
      "KFS_KO-WMT.pdf",
      "Subscription_Form_KO-WMT.xlsx",
    ]);
    const contents = [...files.values()];
    for (const [i, id] of KO_WMT.entries()) expect(contents[i]).toEqual(await backendBytes(id));
  });

  it("validates ids and the ZIP name", async () => {
    await signIn();
    const tooMany = Array.from({ length: 21 }, (_, i) => `doc-${i}`).join(",");
    expect((await fetch(`/api/v1/documents/package?ids=${tooMany}`)).status).toBe(400);
    expect((await fetch("/api/v1/documents/package")).status).toBe(400);
    expect((await fetch(`/api/v1/documents/package?ids=${KO_WMT[0]}&fileName=a%20b`)).status).toBe(
      400,
    );
    expect((await fetch(`/api/v1/documents/package?ids=${KO_WMT[0]},doc-nope`)).status).toBe(404);
  });

  it("builds nothing when one file cannot be fetched (503)", async () => {
    await signIn();
    setUpstreamForTests(async (request) => {
      if (request.path.endsWith("-prospectus/content")) {
        throw new UpstreamError(500, {
          type: "about:blank",
          title: "Internal error",
          status: 500,
          code: "INTERNAL_ERROR",
          requestId: request.requestId,
        });
      }
      return mockUpstream(request);
    });
    const res = await fetch(`/api/v1/documents/package?ids=${KO_WMT.join(",")}`);
    expect(res.status).toBe(503);
    expect(((await res.json()) as { code: string }).code).toBe("UPSTREAM_UNAVAILABLE");
  });
});

describe("Download buttons (http mode)", () => {
  it("the package sheet lists the files mock mode lists, and its ZIP link works", async () => {
    await signIn();
    const api = await import("@/features/catalog/api/structured-products.api");
    const links = await import("@/lib/api/documents");
    for (const [id, slug] of [
      ["ko-wmt", "KO-WMT"],
      ["thai-sharing-economy", "UBER US-ABNB US-GRAB US"],
    ] as const) {
      const docs = (await api.packageDocumentsEndpoint.fetch([id]))!;
      // The six files the sheet has always listed (`getPackageFiles`), sizes as printed.
      expect(docs.map((d) => [d.fileName, fileSizeText(d.sizeBytes)])).toEqual([
        [`FCN_Presentation_${slug}.pdf`, "1.2 MB"],
        [`Term_Sheet_${slug}.pdf`, "0.8 MB"],
        [`Prospectus_${slug}.pdf`, "3.4 MB"],
        [`Risk_Disclosure_${slug}.pdf`, "0.5 MB"],
        [`KFS_${slug}.pdf`, "0.3 MB"],
        [`Subscription_Form_${slug}.xlsx`, "0.1 MB"],
      ]);
      const href = links.documentPackageHref(
        docs.map((d) => d.documentId),
        `${slug}_Package`,
      );
      const zip = await fetch(href);
      expect(zip.status).toBe(200);
      expect(unzip(await bytesOf(zip)).size).toBe(6);
    }
  });

  it("Thai bond documents and global bond Factsheet / Term Sheet link to their files", async () => {
    await signIn();
    const bonds = await import("@/features/catalog/api/bonds.api");
    const bond = (await bonds.fixedIncomeBondEndpoint.fetch(["mqdc482b-0", "th"]))!;
    expect(bond.documents.length).toBeGreaterThan(0);
    for (const doc of bond.documents) {
      const res = await fetch(doc.href!);
      expect(res.status, doc.label).toBe(200);
      expect((await bytesOf(res)).subarray(0, 4).toString("latin1")).toBe("%PDF");
    }
    const { bonds: rows } = await bonds.overseasBondsEndpoint.fetch([]);
    expect(rows.every((r) => r.factsheetHref && r.termSheetHref)).toBe(true);
    for (const href of [rows[0]!.factsheetHref!, rows[0]!.termSheetHref!]) {
      expect((await fetch(href)).status).toBe(200);
    }
  });
});
