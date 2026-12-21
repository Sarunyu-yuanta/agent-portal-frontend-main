import { bffRoute } from "@/server/bff/handler";
import { downloadPackage } from "@/server/bff/documents";

/** Several documents as one ZIP (BFF contract `downloadDocumentPackage`). */
export const GET = bffRoute(async ({ request, upstreamRaw }) =>
  downloadPackage(upstreamRaw, request),
);
