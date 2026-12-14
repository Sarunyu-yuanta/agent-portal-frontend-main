import { docsHeaders, isApiDocsEnabled, notFound, SWAGGER_HTML } from "@/lib/api-docs/api-docs";

// The gate is read per request, so one build can be deployed with docs on (UAT) or off (prod).
export const dynamic = "force-dynamic";

/** Swagger UI for the API contracts. 404 unless `API_DOCS_ENABLED=true`. */
export function GET() {
  if (!isApiDocsEnabled()) return notFound();
  return new Response(SWAGGER_HTML, { headers: docsHeaders("text/html; charset=utf-8") });
}
