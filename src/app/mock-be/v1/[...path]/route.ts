import { serveMockBackend } from "@/server/be/mock/gateway";

export const dynamic = "force-dynamic";

/**
 * The mock backend (Upstream contract, fictional data) over HTTP, for the BFF
 * with `UPSTREAM_MODE=http` and for trying the contract by hand. 404 unless
 * `MOCK_BE_ENABLED=true`. See src/server/be/mock/gateway.ts.
 */
type Ctx = { params: Promise<{ path: string[] }> };

async function handle(request: Request, ctx: Ctx) {
  const { path } = await ctx.params;
  return serveMockBackend(request, path);
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
