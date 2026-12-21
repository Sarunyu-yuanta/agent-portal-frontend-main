import { getStrategyView } from "@/server/bff/insights";
import { bffRoute, json } from "@/server/bff/handler";

type Params = { strategyId: string };

/** The article page in one call (BFF contract `getStrategyView`). */
export const GET = bffRoute<Params>(async ({ params, upstream }) =>
  json(await getStrategyView(upstream, params.strategyId)),
);
