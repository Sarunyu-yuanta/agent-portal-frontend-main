import { bffRoute, json } from "@/server/bff/handler";
import { getTopIdeaView } from "@/server/bff/catalog";

/** One Top Idea with its products (BFF contract `getTopIdea`). */
export const GET = bffRoute<{ ideaId: string }>(async ({ params, upstream }) =>
  json(await getTopIdeaView(upstream, params.ideaId)),
);
