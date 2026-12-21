import { bffRoute, json } from "@/server/bff/handler";
import { getInvestmentSolutionView } from "@/server/bff/catalog";

/** One Investment Solution with its products (BFF contract `getInvestmentSolution`). */
export const GET = bffRoute<{ solutionId: string }>(async ({ params, upstream }) =>
  json(await getInvestmentSolutionView(upstream, params.solutionId)),
);
