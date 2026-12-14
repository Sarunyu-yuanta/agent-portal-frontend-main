import {
  docsHeaders,
  isApiDocsEnabled,
  notFound,
  readSwaggerAsset,
  SWAGGER_INIT_JS,
} from "@/lib/api-docs/api-docs";

export const dynamic = "force-dynamic";

/** Swagger UI's own files, served from this origin (the CSP allows no CDN). */
export async function GET(_request: Request, ctx: { params: Promise<{ file: string }> }) {
  if (!isApiDocsEnabled()) return notFound();
  const { file } = await ctx.params;

  if (file === "swagger-init.js") {
    return new Response(SWAGGER_INIT_JS, {
      headers: docsHeaders("text/javascript; charset=utf-8"),
    });
  }

  const asset = await readSwaggerAsset(file);
  if (!asset) return notFound();
  return new Response(new Uint8Array(asset.body), { headers: docsHeaders(asset.contentType) });
}
