import type { Up } from "@/server/contract";
import { acknowledgeRiskAlert } from "@/server/bff/command-center";
import { bffRoute, json, readJson } from "@/server/bff/handler";

type Params = { alertId: string };

/** Acknowledge a risk alert (BFF contract `acknowledgeRiskAlert`). */
export const POST = bffRoute<Params>(async ({ request, params, upstream }) => {
  const body = await readJson<Up<"AcknowledgeRiskAlertRequest">>(request);
  return json(await acknowledgeRiskAlert(upstream, params.alertId, body), { status: 201 });
});
