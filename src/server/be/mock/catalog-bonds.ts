/**
 * Mock backend — Product Catalog, bonds (docs/api/openapi/upstream/paths/catalog.yaml):
 * Thai fixed income (`/fixed-income-bonds`, `/fixed-income-issuers`) and
 * global bonds (`/global-bonds`, `/global-bond-issuers`).
 *
 * Built from the catalogue fixtures, turned into the contract's shape: rates
 * as numbers, money as `Money`, dates as ISO, ratings and offer types as
 * values, no pre-formatted text. The fixture writes the same fact several ways
 * (Thai and English months, Buddhist and Gregorian years); this reads them all.
 *
 * Global bonds are the issuers' own bonds — the one list where every bond is
 * distinct and bookable (`gb-<id>` in Orders). The fixture's Top pick rows and
 * the 100 "all overseas" rows are copies of a few of them under other names
 * and ISINs; they have no record here (decision log, product-catalog.md).
 */

import type { Up } from "@/server/contract";
import { monthNames } from "@/i18n/format";
import {
  fixedIncomeBookableId,
  getFixedIncomeBond,
  resolveFixedIncomeCompany,
  type FixedIncomeBond as FixtureBond,
  type FixedIncomeCompany as FixtureCompany,
} from "@/features/catalog/fixed-income/lib/fixed-income-data";
import {
  GLOBAL_BOND_ISSUERS,
  RECOMMENDED_ISSUERS,
  globalBondBookableId,
  type GlobalBondIssuer as FixtureIssuer,
  type GlobalBondRow,
} from "@/features/catalog/global-bond/lib/global-bond-data";
import fixedIncomeRaw from "@/mocks/fixed-income.json";
import { requireAccessToken } from "./auth";
import { offsetPage } from "./catalog";
import { documentId, globalBondDocuments } from "./document-refs";
import { ok, problem, type MockContext, type MockRoutes } from "./router";

type Bond = Up<"FixedIncomeBond">;
type Issuer = Up<"FixedIncomeIssuer">;
type GlobalBond = Up<"GlobalBond">;
type GlobalIssuer = Up<"GlobalBondIssuer">;

// ── Fixture text → contract values ──────────────────────────────────────────

const EN_SHORT = monthNames("en", "short");
const EN_LONG = monthNames("en", "long");
const TH_SHORT = monthNames("th", "short");
const TH_LONG = monthNames("th", "long");

/** A month written any way the fixture writes one → 0–11, or -1. */
function monthIndex(text: string): number {
  for (const names of [EN_SHORT, EN_LONG, TH_SHORT, TH_LONG]) {
    const i = names.indexOf(text);
    if (i >= 0) return i;
  }
  return -1;
}

/** Buddhist years (2500+) → Gregorian. */
const gregorian = (year: number) => (year > 2400 ? year - 543 : year);

const pad = (n: number) => String(n).padStart(2, "0");
const isoDay = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

/** "10 Feb 2029" · "25 เม.ย. 2574" · "5 Jan2581" → "2029-02-10" · null */
function businessDate(text: string): string | null {
  const m = /^(\d{1,2})\s*([^\d\s]+)\s*(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const month = monthIndex(m[2]!);
  return month < 0 ? null : isoDay(gregorian(Number(m[3])), month, Number(m[1]));
}

/** "05/05/2026" (day first) → "2026-05-05" */
function dayFirstDate(text: string): string {
  const [d, m, y] = text.split("/").map(Number);
  return isoDay(y!, m! - 1, d!);
}

/**
 * A stamp in Bangkok time → UTC — "10 ก.ย. 2568 - 09:00",
 * "10 กันยายน 2026 - 09:00", "10 September 2025 - 09.00".
 */
function timestamp(text: string): string {
  const m = /^(\d{1,2}) (\S+) (\d{4}) - (\d{2})[:.](\d{2})$/.exec(text.trim());
  const month = m ? monthIndex(m[2]!) : -1;
  if (!m || month < 0) throw new Error(`unreadable stamp: ${text}`);
  const utc = Date.UTC(
    gregorian(Number(m[3])),
    month,
    Number(m[1]),
    Number(m[4]) - 7,
    Number(m[5]),
  );
  return new Date(utc).toISOString().replace(".000Z", "Z");
}

/** "16 - 18 มี.ค. 2026" → { start, end } · "ตลอดเวลา" → null */
function subscription(text: string): Bond["subscription"] {
  const m = /^(\d{1,2})(?:\s+(\S+))?\s*-\s*(\d{1,2})\s+(\S+)\s+(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const endMonth = monthIndex(m[4]!);
  const startMonth = m[2] ? monthIndex(m[2]) : endMonth;
  const year = gregorian(Number(m[5]));
  return {
    start: isoDay(year, startMonth, Number(m[1])),
    end: isoDay(year, endMonth, Number(m[3])),
  };
}

/** "BBB+/Stable" → { rating: "BBB+", outlook: "STABLE" } · "AA-" → outlook null */
function rating(text: string): Up<"CreditRating"> {
  const [value, outlook] = text.split("/").map((s) => s.trim());
  return {
    rating: value!,
    outlook: outlook ? (outlook.toUpperCase() as Up<"CreditRating">["outlook"]) : null,
  };
}

/** "5.14 %" · "6.75%" → 5.14 · 6.75 */
const percent = (text: string) => Number(text.replace(/[%\s]/g, ""));

/** "ทุก 3 เดือน" → 3 */
const months = (text: string) => Number(/(\d+)/.exec(text)?.[1] ?? 0);

/** "1.4–4.7%" → { min: 1.4, max: 4.7 } */
function range(text: string): Up<"PercentRange"> {
  const [min, max] = text.replace("%", "").split(/[–-]/).map(Number);
  return { min: min!, max: max! };
}

/** The fixture's document labels → `DocumentKind`. */
const DOCUMENT_KIND: Record<string, Up<"DocumentRef">["kind"]> = {
  "Fund Fact Sheet": "FACTSHEET",
  Presentation: "PRESENTATION",
};

const money = (amount: number) => ({ amount: amount.toFixed(2), currency: "THB" });

// ── Thai fixed income ───────────────────────────────────────────────────────

function fixedIncomeBond(b: FixtureBond): Bond {
  return {
    bondId: b.id,
    productId: fixedIncomeBookableId(b),
    symbol: b.symbol,
    issuerId: b.companyName,
    issuerName: b.fullCompanyName,
    logoUrl: b.logo,
    market: b.category === "primary" ? "PRIMARY" : "SECONDARY",
    status: b.status === "open" ? "OPEN" : "UPCOMING",
    ytmPct: percent(b.ytm),
    couponPct: percent(b.couponRate),
    couponFrequencyMonths: months(b.couponPeriod),
    maturityDate: businessDate(b.maturity) ?? "1970-01-01",
    issuerRating: rating(b.companyRating),
    bondRating: rating(b.bondRating),
    riskLevel: Number(/(\d+)/.exec(b.risk)?.[1] ?? 1),
    secured: b.guarantee === "มีประกัน",
    offerTypes: b.offerType.split("/").map((s) => s.trim()),
    subscription: subscription(b.subscriptionPeriod),
    documents: b.documents.flatMap((d) => {
      const kind = DOCUMENT_KIND[d.label];
      if (!kind) return [];
      const slug = kind.toLowerCase();
      return [
        {
          documentId: documentId("fi", b.id, kind),
          kind,
          fileName: `${b.symbol}-${slug}.pdf`,
          mediaType: "application/pdf" as const,
          sizeBytes: 524288,
        },
      ];
    }),
    updatedAt: timestamp(b.updatedAt),
  };
}

/** "100,000 บาท | ทวีคูณครั้งละ 100,000 บาท" → [100000, 100000] */
function subscriptionSteps(text: string): [number, number] {
  const [min, step] = text.split("|").map((part) => Number(part.replace(/[^\d]/g, "")) || 100_000);
  return [min ?? 100_000, step ?? min ?? 100_000];
}

function fixedIncomeIssuer(c: FixtureCompany): Issuer {
  const [min, step] = subscriptionSteps(c.minSubscription);
  return {
    issuerId: c.id,
    shortName: c.ticker,
    fullName: c.fullName,
    logoUrl: c.logo,
    description: c.description || null,
    offerTypes: c.offeringType.split(",").map((s) => s.trim()),
    minSubscription: money(min),
    subscriptionIncrement: money(step),
    updatedAt: timestamp(c.updatedAt),
  };
}

let bonds: Bond[] | undefined;
/** Every Thai bond once: the primary list in the Fixed Income tab's order, then the secondary one. */
function orderedBonds(): Bond[] {
  bonds ??= [...fixedIncomeRaw.bonds, ...fixedIncomeRaw.secondaryMarketBonds].map((raw) =>
    fixedIncomeBond(getFixedIncomeBond(raw.id)!),
  );
  return bonds;
}

let issuers: Issuer[] | undefined;
/** Every company the feed names, in its filter order. */
function allIssuers(): Issuer[] {
  issuers ??= fixedIncomeRaw.companyOrder.flatMap((id) => {
    const company = resolveFixedIncomeCompany(id);
    return company ? [fixedIncomeIssuer(company)] : [];
  });
  return issuers;
}

// ── Global bonds ────────────────────────────────────────────────────────────

function globalBond(issuer: FixtureIssuer, row: GlobalBondRow): GlobalBond {
  return {
    bondId: row.id,
    productId: globalBondBookableId(row),
    name: row.name,
    issuerId: issuer.id,
    logoUrl: row.logo,
    isin: row.isin,
    currency: row.currency,
    couponPct: percent(row.couponRate),
    price: row.price,
    yieldPct: row.yieldValue,
    maturityDate: dayFirstDate(row.maturity),
    durationYears: row.durationYears,
    topPick: row.topPick === true,
    documents: globalBondDocuments(row.id, row.name),
    updatedAt: timestamp(issuer.updatedAt),
  };
}

function globalIssuer(issuer: FixtureIssuer): GlobalIssuer {
  const [from, to] = issuer.maturityRange.split(/[–-]/).map(Number);
  const rated = (value: string) => (value && value !== "-" ? value : null);
  return {
    issuerId: issuer.id,
    name: issuer.title,
    fullName: issuer.fullName,
    ticker: issuer.ticker,
    logoUrl: issuer.logo,
    heroImageUrl: issuer.heroImage ?? null,
    currency: issuer.currency,
    description: issuer.description || null,
    ratings: { sp: rated(issuer.sp), moodys: rated(issuer.moodys), fitch: rated(issuer.fitch) },
    couponRange: range(issuer.couponRateRange),
    yieldRange: range(issuer.estimatedYield),
    maturityYears: { from: from!, to: to! },
    recommended: RECOMMENDED_ISSUERS.includes(issuer.id),
    updatedAt: timestamp(issuer.updatedAt),
  };
}

const FIXTURE_ISSUERS = () => Object.values(GLOBAL_BOND_ISSUERS);

let globalBonds: GlobalBond[] | undefined;
function allGlobalBonds(): GlobalBond[] {
  globalBonds ??= FIXTURE_ISSUERS().flatMap((issuer) =>
    issuer.bonds.map((row) => globalBond(issuer, row)),
  );
  return globalBonds;
}

/** Every Thai and global bond file — what `documents.ts` serves. */
export function bondDocuments(): Up<"DocumentRef">[] {
  return [...orderedBonds(), ...allGlobalBonds()].flatMap((b) => b.documents ?? []);
}

let globalIssuers: GlobalIssuer[] | undefined;
function allGlobalIssuers(): GlobalIssuer[] {
  globalIssuers ??= FIXTURE_ISSUERS().map(globalIssuer);
  return globalIssuers;
}

// ── Query helpers ────────────────────────────────────────────────────────────

function invalidQuery(ctx: MockContext, field: string, message: string) {
  return problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
    errors: [{ field, code: "INVALID", message }],
  });
}

function listParam(ctx: MockContext, name: string): string[] | undefined {
  const raw = ctx.query?.[name];
  if (raw === undefined || raw === null || raw === "") return undefined;
  return String(raw)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function numberParam(ctx: MockContext, name: string): number | undefined {
  const raw = ctx.query?.[name];
  if (raw === undefined || raw === null || raw === "") return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw invalidQuery(ctx, name, `${name} must be a number`);
  return value;
}

function boolParam(ctx: MockContext, name: string): boolean | undefined {
  const raw = ctx.query?.[name];
  if (raw === undefined || raw === null || raw === "") return undefined;
  return String(raw) === "true";
}

/** `ids` (at most 50), answered in the order asked; the other filters still apply. */
function byIds<T extends { bondId: string }>(ctx: MockContext, rows: T[]): T[] {
  const ids = listParam(ctx, "ids");
  if (!ids) return rows;
  if (ids.length > 50) throw invalidQuery(ctx, "ids", "at most 50 ids");
  const byId = new Map(rows.map((b) => [b.bondId, b]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

const COUPON_BANDS: Record<string, (rate: number) => boolean> = {
  LT_2: (r) => r < 2,
  FROM_2_TO_4: (r) => r >= 2 && r <= 4,
  FROM_5_TO_7: (r) => r >= 5 && r <= 7,
  GT_7: (r) => r > 7,
};

// ── Routes ───────────────────────────────────────────────────────────────────

export const catalogBondRoutes: MockRoutes = {
  "GET /fixed-income-bonds": (ctx) => {
    requireAccessToken(ctx);
    const market = ctx.query?.market;
    if (
      market !== undefined &&
      market !== null &&
      !["PRIMARY", "SECONDARY"].includes(String(market))
    ) {
      throw invalidQuery(ctx, "market", "market must be PRIMARY or SECONDARY");
    }
    const status = String(ctx.query?.status ?? "ALL");
    if (!["OPEN", "UPCOMING", "ALL"].includes(status)) {
      throw invalidQuery(ctx, "status", "status must be OPEN, UPCOMING or ALL");
    }
    const issuerIds = listParam(ctx, "issuerId");
    const offerTypes = listParam(ctx, "offerType");
    const riskLevels = listParam(ctx, "riskLevel")?.map(Number);
    const bands = listParam(ctx, "couponBand");
    if (bands?.some((b) => !COUPON_BANDS[b])) {
      throw invalidQuery(ctx, "couponBand", "unknown coupon band");
    }
    const rows = orderedBonds().filter(
      (b) =>
        (!market || b.market === market) &&
        (status === "ALL" || b.status === status) &&
        (!issuerIds || issuerIds.includes(b.issuerId)) &&
        // "Contains": PO matches an issue offered to PO/HNW.
        (!offerTypes || offerTypes.some((o) => b.offerTypes.includes(o))) &&
        (!riskLevels || riskLevels.includes(b.riskLevel)) &&
        (!bands || bands.some((band) => COUPON_BANDS[band]!(b.couponPct))),
    );
    return ok(offsetPage(byIds(ctx, rows), ctx));
  },

  "GET /fixed-income-bonds/{bondId}": (ctx) => {
    requireAccessToken(ctx);
    const bond = orderedBonds().find((b) => b.bondId === ctx.params.bondId);
    if (!bond) throw problem(404, "NOT_FOUND", "Bond not found", ctx.requestId);
    return ok(bond);
  },

  "GET /fixed-income-issuers": (ctx) => {
    requireAccessToken(ctx);
    return ok({ data: allIssuers() });
  },

  "GET /fixed-income-issuers/{issuerId}": (ctx) => {
    requireAccessToken(ctx);
    const issuer = allIssuers().find((i) => i.issuerId === ctx.params.issuerId);
    if (!issuer) throw problem(404, "NOT_FOUND", "Issuer not found", ctx.requestId);
    return ok(issuer);
  },

  "GET /global-bonds": (ctx) => {
    requireAccessToken(ctx);
    const issuerId = ctx.query?.issuerId ? String(ctx.query.issuerId) : undefined;
    const topPick = boolParam(ctx, "topPick");
    const q = ctx.query?.q ? String(ctx.query.q).toLowerCase() : undefined;
    const n = (name: string) => numberParam(ctx, name);
    const [couponMin, couponMax, yieldMin, yieldMax] = [
      n("couponMin"),
      n("couponMax"),
      n("yieldMin"),
      n("yieldMax"),
    ];
    const [maturityFrom, maturityTo, durationMin, durationMax] = [
      n("maturityFrom"),
      n("maturityTo"),
      n("durationMin"),
      n("durationMax"),
    ];
    const year = (b: GlobalBond) => Number(b.maturityDate.slice(0, 4));
    const rows = allGlobalBonds().filter(
      (b) =>
        (!issuerId || b.issuerId === issuerId) &&
        (topPick === undefined || b.topPick === topPick) &&
        (!q || b.name.toLowerCase().includes(q) || b.isin.toLowerCase().includes(q)) &&
        (couponMin === undefined || b.couponPct >= couponMin) &&
        (couponMax === undefined || b.couponPct < couponMax) &&
        (yieldMin === undefined || b.yieldPct >= yieldMin) &&
        (yieldMax === undefined || b.yieldPct < yieldMax) &&
        (maturityFrom === undefined || year(b) >= maturityFrom) &&
        (maturityTo === undefined || year(b) <= maturityTo) &&
        (durationMin === undefined || b.durationYears >= durationMin) &&
        (durationMax === undefined || b.durationYears <= durationMax),
    );
    return ok(offsetPage(byIds(ctx, rows), ctx));
  },

  "GET /global-bond-issuers": (ctx) => {
    requireAccessToken(ctx);
    const recommended = boolParam(ctx, "recommended");
    return ok({
      data: allGlobalIssuers().filter(
        (i) => recommended === undefined || i.recommended === recommended,
      ),
    });
  },

  "GET /global-bond-issuers/{issuerId}": (ctx) => {
    requireAccessToken(ctx);
    const issuer = allGlobalIssuers().find((i) => i.issuerId === ctx.params.issuerId);
    if (!issuer) throw problem(404, "NOT_FOUND", "Issuer not found", ctx.requestId);
    return ok(issuer);
  },
};
