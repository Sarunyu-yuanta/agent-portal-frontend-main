/**
 * Bonds — Thai fixed income (`/catalog/fixed-income-bonds`, `/fixed-income-issuers`)
 * and global bonds (`/catalog/global-bonds`, `/global-bond-issuers`) in http
 * mode, the catalogue fixtures in mock mode.
 *
 * The BFF passes the backend's shape through (numbers, ISO dates, ratings as
 * values — contracts/product-catalog.md); this module writes it the way the
 * screens print the fixtures ("6.75%", "5.14 %", "ทุก 3 เดือน", "BBB+/Stable",
 * "16 - 18 มี.ค. 2026", "10 ก.ย. 2568 - 09:00"). Where the fixture writes one
 * fact several ways (maturity dates in three formats, a tenor that does not
 * match its maturity) the backend's value is written one way — the decision
 * log lists those. Words come from the dictionary of the language asked for.
 */

import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { ApiError } from "@/lib/api/errors";
import { documentHref } from "@/lib/api/documents";
import { apiFetch } from "@/lib/api/http";
import { formatDate, formatTime, monthNames } from "@/i18n/format";
import { formatInteger } from "@/lib/format/number";
import th from "@/i18n/dictionaries/th";
import en from "@/i18n/dictionaries/en";
import type { Locale } from "@/i18n/config";
import {
  FIXED_INCOME_BONDS,
  getCompanyPrimaryBonds,
  getCompanySecondaryBonds,
  getFixedIncomeBond,
  getFixedIncomeFilterCompanies,
  isCroppedBondLogo,
  resolveFixedIncomeCompany,
  type FixedIncomeBond,
  type FixedIncomeCompany,
  type FixedIncomeFilterCompany,
} from "@/features/catalog/fixed-income/lib/fixed-income-data";
import {
  ALL_OVERSEAS_BONDS,
  ALL_OVERSEAS_BONDS_UPDATED_AT,
  DETAIL_RECOMMENDED_CARDS,
  RECOMMENDED_ISSUER_ROWS,
  TOP_PICK_ROWS,
  allBookableGlobalBonds,
  getGlobalBondIssuer,
  globalBondToBookableProduct,
  type DetailRecommendedCard,
  type GlobalBondIssuer,
  type GlobalBondRow,
  type RecommendedIssuerRow,
} from "@/features/catalog/global-bond/lib/global-bond-data";
import type { StructuredProduct } from "@/features/catalog/structured-product/lib/structured-product-data";

// ── Schema (Upstream bond records, passed through by the BFF) ────────────────

const moneySchema = z.object({ amount: z.string(), currency: z.string() });
const ratingSchema = z.object({ rating: z.string(), outlook: z.string().nullish() });
const documentSchema = z.object({ documentId: z.string(), kind: z.string() });

export const fixedIncomeBondSchema = z.object({
  bondId: z.string(),
  productId: z.string(),
  symbol: z.string(),
  issuerId: z.string(),
  issuerName: z.string(),
  logoUrl: z.string().nullish(),
  market: z.enum(["PRIMARY", "SECONDARY"]),
  status: z.enum(["OPEN", "UPCOMING", "CLOSED"]),
  ytmPct: z.number(),
  couponPct: z.number(),
  couponFrequencyMonths: z.number(),
  maturityDate: z.string(),
  issuerRating: ratingSchema.nullish(),
  bondRating: ratingSchema,
  riskLevel: z.number(),
  secured: z.boolean(),
  offerTypes: z.array(z.string()),
  subscription: z.object({ start: z.string(), end: z.string() }).nullish(),
  documents: z.array(documentSchema).optional(),
  updatedAt: z.string(),
});

const fixedIncomeIssuerSchema = z.object({
  issuerId: z.string(),
  shortName: z.string(),
  fullName: z.string(),
  logoUrl: z.string().nullish(),
  description: z.string().nullish(),
  offerTypes: z.array(z.string()),
  minSubscription: moneySchema,
  subscriptionIncrement: moneySchema,
  updatedAt: z.string(),
});

export const globalBondSchema = z.object({
  bondId: z.string(),
  productId: z.string(),
  name: z.string(),
  issuerId: z.string(),
  logoUrl: z.string().nullish(),
  isin: z.string(),
  currency: z.string(),
  couponPct: z.number(),
  price: z.string(),
  yieldPct: z.number(),
  maturityDate: z.string(),
  durationYears: z.number(),
  topPick: z.boolean(),
  documents: z.array(documentSchema).optional(),
  updatedAt: z.string(),
});

const rangeSchema = z.object({ min: z.number(), max: z.number() });

export const globalIssuerSchema = z.object({
  issuerId: z.string(),
  name: z.string(),
  fullName: z.string(),
  ticker: z.string(),
  logoUrl: z.string().nullish(),
  heroImageUrl: z.string().nullish(),
  currency: z.string(),
  description: z.string().nullish(),
  ratings: z.object({
    sp: z.string().nullish(),
    moodys: z.string().nullish(),
    fitch: z.string().nullish(),
  }),
  couponRange: rangeSchema,
  yieldRange: rangeSchema,
  maturityYears: z.object({ from: z.number(), to: z.number() }),
  recommended: z.boolean(),
  updatedAt: z.string(),
});

const pageOf = <T extends z.ZodTypeAny>(row: T) =>
  z.object({
    data: z.array(row),
    page: z.object({ nextCursor: z.string().nullable(), total: z.number() }),
  });

type ApiFixedIncomeBond = z.infer<typeof fixedIncomeBondSchema>;
type ApiFixedIncomeIssuer = z.infer<typeof fixedIncomeIssuerSchema>;
type ApiGlobalBond = z.infer<typeof globalBondSchema>;
type ApiGlobalIssuer = z.infer<typeof globalIssuerSchema>;

// ── Dates ────────────────────────────────────────────────────────────────────

const DICTIONARY = { th, en } as const;
const BANGKOK_MS = 7 * 60 * 60 * 1000;

/** An instant's Bangkok wall clock, as UTC fields. */
const bangkok = (iso: string) => new Date(Date.parse(iso) + BANGKOK_MS);
const hhmm = (at: Date, sep: string) =>
  `${String(at.getUTCHours()).padStart(2, "0")}${sep}${String(at.getUTCMinutes()).padStart(2, "0")}`;

/** "2026-03-16" → the day at UTC midnight. */
const day = (date: string) => new Date(`${date}T00:00:00Z`);

/** "10 ก.ย. 2568 - 09:00" · "10 Sep 2025 - 09:00" — a Thai bond's stamp. */
const bondStamp = (iso: string, lang: Locale) =>
  `${formatDate(lang, iso, "short")} - ${formatTime(lang, iso)}`;

/** "10 กันยายน 2026 - 09:00" — a Thai bond company's stamp (Gregorian year in both languages). */
function companyStamp(iso: string, lang: Locale) {
  const at = bangkok(iso);
  const month = monthNames(lang, "long")[at.getUTCMonth()];
  return `${at.getUTCDate()} ${month} ${at.getUTCFullYear()} - ${hhmm(at, ":")}`;
}

const EN_MONTHS_LONG = monthNames("en", "long");

/**
 * "10 September 2025 - 09.00" — the global bond feed's stamp, English in both
 * languages; the screens read it back and print it in the reader's language.
 */
function feedStamp(iso: string) {
  const at = bangkok(iso);
  return `${at.getUTCDate()} ${EN_MONTHS_LONG[at.getUTCMonth()]} ${at.getUTCFullYear()} - ${hhmm(at, ".")}`;
}

/** "16 - 18 มี.ค. 2026" · "28 ก.พ. - 2 มี.ค. 2026" — a sale window, Gregorian year. */
function salePeriod(start: string, end: string, lang: Locale) {
  const months = monthNames(lang, "short");
  const [a, b] = [day(start), day(end)];
  const startMonth = a.getUTCMonth() === b.getUTCMonth() ? "" : ` ${months[a.getUTCMonth()]}`;
  return `${a.getUTCDate()}${startMonth} - ${b.getUTCDate()} ${months[b.getUTCMonth()]} ${b.getUTCFullYear()}`;
}

/** Today in Bangkok, as a date at UTC midnight. */
function today(): Date {
  const now = bangkok(new Date().toISOString());
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** Whole calendar years, months and days from `from` to `to` (0s once passed). */
function between(from: Date, to: Date): [number, number, number] {
  if (to <= from) return [0, 0, 0];
  let months =
    (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
  const anchor = (m: number) =>
    new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + m, from.getUTCDate()));
  if (anchor(months) > to) months -= 1;
  const days = Math.round((to.getTime() - anchor(months).getTime()) / 86_400_000);
  return [Math.floor(months / 12), months % 12, days];
}

const daysUntil = (date: string) =>
  Math.round((day(date).getTime() - today().getTime()) / 86_400_000);

// ── Thai fixed income ────────────────────────────────────────────────────────

/** How far ahead a sale is counted down ("อีก 4 วัน"); further than that it is "เร็ว ๆ นี้". */
const COUNTDOWN_DAYS = 30;

/** The fixture's document labels, by kind — document names, the same in both languages. */
const DOCUMENT_LABEL: Record<string, string> = {
  FACTSHEET: "Fund Fact Sheet",
  PRESENTATION: "Presentation",
  TERM_SHEET: "Term Sheet",
  PROSPECTUS: "Prospectus",
};

const outlookText = (outlook: string) => outlook.charAt(0) + outlook.slice(1).toLowerCase();

export function toFixedIncomeBond(b: ApiFixedIncomeBond, lang: Locale): FixedIncomeBond {
  const t = DICTIONARY[lang].products;
  const category = b.market === "PRIMARY" ? "primary" : "secondary";
  const untilSale = b.subscription ? daysUntil(b.subscription.start) : null;
  const countdown =
    b.status === "UPCOMING" && untilSale !== null && untilSale > 0 && untilSale <= COUNTDOWN_DAYS;
  const status: FixedIncomeBond["status"] =
    b.status === "OPEN" ? "open" : countdown ? "upcoming" : "soon";
  const logo = b.logoUrl ?? null;
  return {
    id: b.bondId,
    symbol: b.symbol,
    fullCompanyName: b.issuerName,
    companyName: b.issuerId,
    logo,
    ...(isCroppedBondLogo(logo) ? { logoCrop: true } : {}),
    status,
    statusLabel:
      status === "open"
        ? t.fixedIncome.active
        : status === "upcoming"
          ? t.fixedIncome.opensIn(untilSale!)
          : t.fixedIncome.opensSoon,
    bondCategory: t.fixedIncome.category[category],
    category,
    ytm: `${b.ytmPct.toFixed(2)}%`,
    couponRate: `${b.couponPct.toFixed(2)} %`,
    couponPeriod: t.structured.couponEveryMonths(b.couponFrequencyMonths),
    tenor: t.fixedIncome.remaining(...between(today(), day(b.maturityDate))),
    maturity: formatDate(lang, day(b.maturityDate), "short", "UTC"),
    companyRating: b.issuerRating
      ? b.issuerRating.outlook
        ? `${b.issuerRating.rating}/${outlookText(b.issuerRating.outlook)}`
        : b.issuerRating.rating
      : "-",
    bondRating: b.bondRating.rating,
    risk: t.fixedIncome.riskLevel(b.riskLevel),
    guarantee: b.secured ? t.fixedIncome.secured : t.fixedIncome.unsecured,
    offerType: b.offerTypes.join("/"),
    subscriptionPeriod: b.subscription
      ? salePeriod(b.subscription.start, b.subscription.end, lang)
      : t.fixedIncome.anytime,
    documents: (b.documents ?? []).map((d) => ({
      label: DOCUMENT_LABEL[d.kind] ?? d.kind,
      href: documentHref(d.documentId),
    })),
    updatedAt: bondStamp(b.updatedAt, lang),
    // Following an issue is not in the contract (decision log): every bond
    // not yet on sale offers "ติดตาม".
    action: b.status === "OPEN" ? "invest" : "follow",
  };
}

export function toFixedIncomeCompany(c: ApiFixedIncomeIssuer, lang: Locale): FixedIncomeCompany {
  const amount = (m: z.infer<typeof moneySchema>) => formatInteger(Number(m.amount));
  return {
    id: c.issuerId,
    fullName: c.fullName,
    logo: c.logoUrl ?? null,
    description: c.description ?? "",
    ticker: c.shortName,
    offeringType: c.offerTypes.join(", "),
    minSubscription: DICTIONARY[lang].products.fixedIncome.minSubscription(
      amount(c.minSubscription),
      amount(c.subscriptionIncrement),
    ),
    updatedAt: companyStamp(c.updatedAt, lang),
  };
}

/** `null` for a 404 — the caller shows not-found. */
async function orNull<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** Guards against a backend whose `total` keeps growing. */
const MAX_PAGES = 20;

/** Every page of a numbered list, in the backend's order. */
async function readAll<T extends z.ZodTypeAny>(
  path: string,
  row: T,
  query: Record<string, string>,
  signal: AbortSignal | undefined,
): Promise<z.infer<T>[]> {
  const rows: z.infer<T>[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await apiFetch(path, {
      query: { ...query, limit: 200, offset: rows.length },
      schema: pageOf(row),
      signal,
    });
    rows.push(...result.data);
    if (result.data.length === 0 || rows.length >= result.page.total) break;
  }
  return rows;
}

/** The Fixed Income tab's list — the primary market, in the backend's order. */
export const fixedIncomeBondsEndpoint = defineEndpoint("fixed-income-bonds", {
  mock: (_lang: Locale): FixedIncomeBond[] => FIXED_INCOME_BONDS,
  http: async (signal, lang: Locale) =>
    (
      await readAll(
        "/catalog/fixed-income-bonds",
        fixedIncomeBondSchema,
        { market: "PRIMARY", status: "ALL" },
        signal,
      )
    ).map((b) => toFixedIncomeBond(b, lang)),
});

export const fixedIncomeBondEndpoint = defineEndpoint("fixed-income-bond", {
  mock: (id: string, _lang: Locale) => getFixedIncomeBond(id),
  http: async (signal, id: string, lang: Locale) => {
    const bond = await orNull(
      apiFetch(`/catalog/fixed-income-bonds/${encodeURIComponent(id)}`, {
        schema: fixedIncomeBondSchema,
        signal,
      }),
    );
    return bond ? toFixedIncomeBond(bond, lang) : undefined;
  },
});

/** A company's page: the company (`null` when there is none) and its bonds on each market. */
export type FixedIncomeCompanyPage = {
  company: FixedIncomeCompany | null;
  primaryBonds: FixedIncomeBond[];
  secondaryBonds: FixedIncomeBond[];
};

export const fixedIncomeCompanyEndpoint = defineEndpoint("fixed-income-company", {
  mock: (id: string, _lang: Locale): FixedIncomeCompanyPage => ({
    company: resolveFixedIncomeCompany(id),
    primaryBonds: getCompanyPrimaryBonds(id),
    secondaryBonds: getCompanySecondaryBonds(id),
  }),
  http: async (signal, id: string, lang: Locale): Promise<FixedIncomeCompanyPage> => {
    const view = await orNull(
      apiFetch(`/catalog/fixed-income-issuers/${encodeURIComponent(id)}`, {
        schema: z.object({
          issuer: fixedIncomeIssuerSchema,
          primaryBonds: z.array(fixedIncomeBondSchema),
          secondaryBonds: z.array(fixedIncomeBondSchema),
          unavailable: z.array(z.string()),
        }),
        signal,
      }),
    );
    if (!view) return { company: null, primaryBonds: [], secondaryBonds: [] };
    return {
      company: toFixedIncomeCompany(view.issuer, lang),
      primaryBonds: view.primaryBonds.map((b) => toFixedIncomeBond(b, lang)),
      secondaryBonds: view.secondaryBonds.map((b) => toFixedIncomeBond(b, lang)),
    };
  },
});

/** The companies the Fixed Income filter offers. */
export const fixedIncomeFilterCompaniesEndpoint = defineEndpoint("fixed-income-filter-companies", {
  mock: (): FixedIncomeFilterCompany[] => getFixedIncomeFilterCompanies(),
  http: async (signal) =>
    (
      await apiFetch("/catalog/fixed-income-issuers", {
        schema: z.object({ data: z.array(fixedIncomeIssuerSchema) }),
        signal,
      })
    ).data.map((c) => {
      const logo = c.logoUrl ?? null;
      return {
        id: c.issuerId,
        name: c.shortName,
        logo,
        ...(isCroppedBondLogo(logo) ? { logoCrop: true } : {}),
      };
    }),
});

// ── Global bonds ─────────────────────────────────────────────────────────────

const pad2 = (n: number) => String(n).padStart(2, "0");
/** "2026-05-05" → "05/05/2026" (day first, as the feed writes it). */
const dayFirst = (date: string) => {
  const d = day(date);
  return `${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
};
/** { min: 1.4, max: 4.7 } → "1.4–4.7%" */
const rangeText = (r: z.infer<typeof rangeSchema>) => `${r.min.toFixed(1)}–${r.max.toFixed(1)}%`;

export function toGlobalBondRow(b: ApiGlobalBond): GlobalBondRow {
  return {
    id: b.bondId,
    issuerId: b.issuerId,
    name: b.name,
    logo: b.logoUrl ?? "",
    // The market-convention name starts with the issuer's ticker ("AAPL 1 3/8 05/05/26").
    ticker: b.name.split(" ")[0],
    isin: b.isin,
    currency: b.currency,
    couponRate: `${b.couponPct}%`,
    couponValue: b.couponPct,
    price: b.price,
    yieldPct: `${b.yieldPct.toFixed(2)}%`,
    yieldValue: b.yieldPct,
    maturity: dayFirst(b.maturityDate),
    duration: b.durationYears.toFixed(1),
    durationYears: b.durationYears,
    ...(b.topPick ? { topPick: true } : {}),
    ...documentLinks(b.documents),
  };
}

/** A bond's Factsheet and Term Sheet buttons, where the backend has the file. */
function documentLinks(documents: z.infer<typeof documentSchema>[] | undefined) {
  const of = (kind: string) => documents?.find((d) => d.kind === kind);
  const factsheet = of("FACTSHEET");
  const termSheet = of("TERM_SHEET");
  return {
    ...(factsheet && { factsheetHref: documentHref(factsheet.documentId) }),
    ...(termSheet && { termSheetHref: documentHref(termSheet.documentId) }),
  };
}

const rated = (value: string | null | undefined) => value ?? "-";

export function toGlobalBondIssuer(i: ApiGlobalIssuer, bonds: ApiGlobalBond[]): GlobalBondIssuer {
  const { sp, moodys, fitch } = i.ratings;
  return {
    id: i.issuerId,
    title: i.name,
    fullName: i.fullName,
    description: i.description ?? "",
    logo: i.logoUrl ?? "",
    ticker: i.ticker,
    currency: i.currency,
    creditRating: `Credit Rating : S&P = ${rated(sp)} | Moody's = ${rated(moodys)} | Fitch = ${rated(fitch)}`,
    updatedAt: feedStamp(i.updatedAt),
    ...(i.heroImageUrl ? { heroImage: i.heroImageUrl } : {}),
    bonds: bonds.map(toGlobalBondRow),
    couponRateRange: rangeText(i.couponRange),
    maturityRange: `${i.maturityYears.from}–${i.maturityYears.to}`,
    estimatedYield: rangeText(i.yieldRange),
    sp: rated(sp),
    moodys: rated(moodys),
    fitch: rated(fitch),
  };
}

const toRecommendedRow = (i: ApiGlobalIssuer, index: number): RecommendedIssuerRow => ({
  id: i.issuerId,
  issuer: i.fullName,
  logo: i.logoUrl ?? "",
  couponRate: rangeText(i.couponRange),
  maturity: `${i.maturityYears.from}–${i.maturityYears.to}`,
  sp: rated(i.ratings.sp),
  moodys: rated(i.ratings.moodys),
  fitch: rated(i.ratings.fitch),
  estimatedYield: rangeText(i.yieldRange),
  alt: index % 2 === 0,
  asOf: i.updatedAt,
});

const EN_MONTHS_SHORT = monthNames("en", "short");

/**
 * The Recommended table's "updated" time — its most recently updated issuer, in
 * the feed's English form ("25 August 2026 - 09.00" / "25 Aug 2026 - 09.00").
 * `null` when no row carries one (mock mode keeps its fixed time).
 */
export function recommendedUpdatedAt(
  rows: RecommendedIssuerRow[],
): { long: string; short: string } | null {
  const latest = rows.reduce<string | null>(
    (max, r) => (r.asOf && (!max || Date.parse(r.asOf) > Date.parse(max)) ? r.asOf : max),
    null,
  );
  if (!latest) return null;
  const at = bangkok(latest);
  const short = `${at.getUTCDate()} ${EN_MONTHS_SHORT[at.getUTCMonth()]} ${at.getUTCFullYear()} - ${hhmm(at, ".")}`;
  return { long: feedStamp(latest), short };
}

/** The cards' own artwork per issuer — the portal's; any other issuer shows its logo. */
const CARD_ART = new Map(DETAIL_RECOMMENDED_CARDS.map((c) => [c.id, c]));

/** How many recommended issuers the issuer page shows as cards. */
const RECOMMENDED_CARDS = 3;

const toRecommendedCard = (i: ApiGlobalIssuer): DetailRecommendedCard => {
  const art = CARD_ART.get(i.issuerId);
  return {
    id: i.issuerId,
    title: i.name,
    ticker: i.ticker,
    estimatedYield: rangeText(i.yieldRange),
    maturityRange: `${i.maturityYears.from}–${i.maturityYears.to}`,
    logoSrc: art?.logoSrc ?? i.logoUrl ?? "",
    logoVariant: art?.logoVariant ?? "image",
  };
};

/** The "all overseas bonds" page: the bonds, and the stamp above them (the feed's form). */
export type GlobalBondListing = { bonds: GlobalBondRow[]; updatedAt: string };

export const overseasBondsEndpoint = defineEndpoint("overseas-bonds", {
  mock: (): GlobalBondListing => ({
    bonds: ALL_OVERSEAS_BONDS,
    updatedAt: ALL_OVERSEAS_BONDS_UPDATED_AT,
  }),
  http: async (signal): Promise<GlobalBondListing> => {
    const rows = await readAll("/catalog/global-bonds", globalBondSchema, {}, signal);
    // The list is as fresh as its newest row.
    const latest = rows.reduce((max, b) => (b.updatedAt > max ? b.updatedAt : max), "");
    return { bonds: rows.map(toGlobalBondRow), updatedAt: latest ? feedStamp(latest) : "-" };
  },
});

/** The Global Bond tab's Top pick table. */
export const globalBondTopPicksEndpoint = defineEndpoint("global-bond-top-picks", {
  mock: (): GlobalBondRow[] => TOP_PICK_ROWS,
  http: async (signal) =>
    (await readAll("/catalog/global-bonds", globalBondSchema, { topPick: "true" }, signal)).map(
      toGlobalBondRow,
    ),
});

/** The Global Bond tab's recommended issuers. */
export const recommendedIssuersEndpoint = defineEndpoint("global-bond-recommended-issuers", {
  mock: (): RecommendedIssuerRow[] => RECOMMENDED_ISSUER_ROWS,
  http: async (signal) =>
    (
      await apiFetch("/catalog/global-bond-issuers", {
        query: { recommended: "true" },
        schema: z.object({ data: z.array(globalIssuerSchema) }),
        signal,
      })
    ).data.map(toRecommendedRow),
});

/** An issuer's page: the issuer with its bonds, and the recommended issuers' cards under them. */
export type GlobalBondIssuerPage = {
  issuer: GlobalBondIssuer;
  recommended: DetailRecommendedCard[];
};

export const globalBondIssuerEndpoint = defineEndpoint("global-bond-issuer", {
  mock: (id: string): GlobalBondIssuerPage | null => {
    const issuer = getGlobalBondIssuer(id);
    return issuer ? { issuer, recommended: DETAIL_RECOMMENDED_CARDS } : null;
  },
  http: async (signal, id: string): Promise<GlobalBondIssuerPage | null> => {
    const view = await orNull(
      apiFetch(`/catalog/global-bond-issuers/${encodeURIComponent(id)}`, {
        schema: z.object({
          issuer: globalIssuerSchema,
          bonds: z.array(globalBondSchema),
          recommendedIssuers: z.array(globalIssuerSchema),
          unavailable: z.array(z.string()),
        }),
        signal,
      }),
    );
    if (!view) return null;
    return {
      issuer: toGlobalBondIssuer(view.issuer, view.bonds),
      recommended: view.recommendedIssuers.slice(0, RECOMMENDED_CARDS).map(toRecommendedCard),
    };
  },
});

/**
 * Every global bond Order Management can book, in the shape the order machinery
 * reads a product in — each issuer's own bonds, issuer by issuer. http mode
 * joins the issuer list with the bond list on `issuerId`.
 */
export const bookableGlobalBondsEndpoint = defineEndpoint("bookable-global-bonds", {
  mock: (): StructuredProduct[] => allBookableGlobalBonds(),
  http: async (signal): Promise<StructuredProduct[]> => {
    const [issuers, bonds] = await Promise.all([
      apiFetch("/catalog/global-bond-issuers", {
        schema: z.object({ data: z.array(globalIssuerSchema) }),
        signal,
      }),
      readAll("/catalog/global-bonds", globalBondSchema, {}, signal),
    ]);
    return issuers.data.flatMap((i) => {
      const issuer = toGlobalBondIssuer(
        i,
        bonds.filter((b) => b.issuerId === i.issuerId),
      );
      return issuer.bonds.map((row) => globalBondToBookableProduct(issuer, row));
    });
  },
});
