import { bffRoute, json } from "@/server/bff/handler";
import { getFundThemeView } from "@/server/bff/catalog";

/** A fund theme with its funds (BFF contract `getFundTheme`). */
export const GET = bffRoute<{ themeId: string }>(async ({ params, upstream }) =>
  json(await getFundThemeView(upstream, params.themeId)),
);
