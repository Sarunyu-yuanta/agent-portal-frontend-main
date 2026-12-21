import { bffRoute } from "@/server/bff/handler";
import { openDocument } from "@/server/bff/documents";

/** Open or download one document (BFF contract `getDocument`). */
export const GET = bffRoute<{ documentId: string }>(async ({ request, params, upstreamRaw }) =>
  openDocument(upstreamRaw, request, params.documentId),
);
