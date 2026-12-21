import { getClientKycView } from "@/server/bff/clients";
import { bffRoute, json } from "@/server/bff/handler";

/** Full Profile → KYC tab (BFF contract `getClientKycView`). */
export const GET = bffRoute<{ clientId: string }>(async ({ params, upstream }) =>
  json(await getClientKycView(upstream, params.clientId)),
);
