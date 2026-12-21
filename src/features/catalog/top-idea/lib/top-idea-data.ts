import topIdeasRaw from "@/mocks/top-ideas.json";

/** The five sectors the portal has its own card and hero art for. */
export type TopIdeaSector =
  "Energy" | "Material" | "Industrials" | "Consumer Discretionary" | "Consumer Staples";

const KNOWN_SECTORS = new Set<string>([
  "Energy",
  "Material",
  "Industrials",
  "Consumer Discretionary",
  "Consumer Staples",
]);

/** Whether the portal draws its own art for this sector (`TopIdeaCard`, the page hero). */
export function isKnownTopIdeaSector(sector: string): sector is TopIdeaSector {
  return KNOWN_SECTORS.has(sector);
}

/**
 * One Top Idea as the card and the page read it — `TopIdea` of the catalog
 * contract, written for display.
 */
export type TopIdea = {
  /** The route's segment (`/product-catalog/top-idea/{id}`). */
  id: string;
  /** The card's label; also picks the art when it is one of the known five. */
  sector: string;
  theme: string;
  subtitle: string;
  /** "Up to …" — written as the card prints it ("30.5%"). */
  maxCoupon: string;
  /** The backend's artwork; `null` = the portal's own art for the sector. */
  imageUrl: string | null;
  updatedAt: { long: string; short: string };
};

/** "Consumer Staples" → "consumer-staples" — the id a sector's idea is routed under. */
export function topIdeaIdFor(sector: string): string {
  return sector
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Every idea once, in the feed's order. */
export const TOP_IDEA_LIST: TopIdea[] = topIdeasRaw.sectors.map((s) => ({
  id: topIdeaIdFor(s.id),
  sector: s.id,
  theme: s.theme,
  subtitle: s.subtitle,
  maxCoupon: topIdeasRaw.meta.maxCoupon,
  imageUrl: null,
  updatedAt: { long: topIdeasRaw.meta.updatedAt, short: topIdeasRaw.meta.updatedAtMobile },
}));

const BY_SECTOR = new Map(TOP_IDEA_LIST.map((idea) => [idea.sector, idea]));
const bySector = (id: string) => BY_SECTOR.get(id)!;

/** The catalogue's home strip — the mock repeats sectors to fill it. */
export const TOP_IDEAS: TopIdea[] = topIdeasRaw.homeStrip.map(bySector);

/** The "all Top Ideas" grid — repeats too, in the mock. */
export const ALL_TOP_IDEAS: TopIdea[] = topIdeasRaw.allGrid.map(bySector);

/** `undefined` for an id that is no idea — the route shows not-found. */
export function findTopIdea(id: string): TopIdea | undefined {
  return TOP_IDEA_LIST.find((idea) => idea.id === id);
}
