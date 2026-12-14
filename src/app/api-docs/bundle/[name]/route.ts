import { bundleSpec, docsHeaders, isApiDocsEnabled, notFound } from "@/lib/api-docs/api-docs";

export const dynamic = "force-dynamic";

/**
 * One contract (`upstream` | `bff`) bundled into a single YAML document for
 * Swagger UI. Bundled on every request, so an edit to any spec file shows on
 * the next reload.
 */
export async function GET(_request: Request, ctx: { params: Promise<{ name: string }> }) {
  if (!isApiDocsEnabled()) return notFound();
  const { name } = await ctx.params;
  let body: string | null;
  try {
    body = await bundleSpec(name);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return new Response(`Bundling failed — run \`npm run api:lint\`.\n\n${detail}`, {
      status: 500,
      headers: docsHeaders("text/plain; charset=utf-8"),
    });
  }
  if (body === null) return notFound();
  return new Response(body, { headers: docsHeaders("application/yaml; charset=utf-8") });
}
