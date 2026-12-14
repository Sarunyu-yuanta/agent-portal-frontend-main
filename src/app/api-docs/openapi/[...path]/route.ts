import { docsHeaders, isApiDocsEnabled, notFound, readSpecFile } from "@/lib/api-docs/api-docs";

export const dynamic = "force-dynamic";

/**
 * The multi-file specs in `docs/api/openapi`, as they are in git — for
 * reading a single file or pointing another tool at it. Swagger UI itself
 * loads the bundled documents from `/api-docs/bundle/[name]`.
 */
export async function GET(_request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  if (!isApiDocsEnabled()) return notFound();
  const { path } = await ctx.params;
  const body = await readSpecFile(path);
  if (body === null) return notFound();
  return new Response(body, {
    headers: docsHeaders("application/yaml; charset=utf-8"),
  });
}
