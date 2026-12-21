import fixedIncomeRaw from "@/mocks/fixed-income.json";
import type { StructuredProduct } from "@/features/catalog/structured-product/lib/structured-product-data";
import type { Dictionary } from "@/i18n/dictionaries/th";

export type FixedIncomeStatus = "open" | "upcoming" | "soon";
export type FixedIncomeAction = "invest" | "follow" | "followed";
/** Which market a bond trades in — the id behind the `bondCategory` label. */
export type FixedIncomeBondCategory = "primary" | "secondary";

export type FixedIncomeDocument = {
  label: string;
  href?: string;
};

export type FixedIncomeBond = {
  id: string;
  symbol: string;
  fullCompanyName: string;
  companyName: string;
  /** The issuer's logo; `null` draws the placeholder. */
  logo: string | null;
  logoCrop?: boolean;
  status: FixedIncomeStatus;
  statusLabel: string;
  bondCategory: string;
  category: FixedIncomeBondCategory;
  ytm: string;
  couponRate: string;
  couponPeriod: string;
  tenor: string;
  maturity: string;
  companyRating: string;
  bondRating: string;
  risk: string;
  guarantee: string;
  offerType: string;
  subscriptionPeriod: string;
  documents: FixedIncomeDocument[];
  updatedAt: string;
  action: FixedIncomeAction;
};

export type FixedIncomeCompany = {
  id: string;
  fullName: string;
  logo: string | null;
  description: string;
  ticker: string;
  offeringType: string;
  minSubscription: string;
  updatedAt: string;
};

export const BOND_LOGOS: string[] = fixedIncomeRaw.logos;

type RawFixedIncomeBond = Omit<FixedIncomeBond, "category" | "logo"> & { logoIdx: number };
type RawFixedIncomeCompany = Omit<FixedIncomeCompany, "logo"> & { logoIdx: number };

/** The feed indexes into its logo table; screens read the URL. */
const logoAt = (idx: number): string | null => BOND_LOGOS[idx] ?? null;

/**
 * Logos drawn cropped to their mark (the feed's `logoCrop`) — the portal's
 * presentation for that image, so a bond from the backend with the same logo
 * is drawn the same way.
 */
const CROPPED_LOGOS = new Set(
  [
    ...(fixedIncomeRaw.bonds as RawFixedIncomeBond[]),
    ...(fixedIncomeRaw.secondaryMarketBonds as RawFixedIncomeBond[]),
  ].flatMap((b) => (b.logoCrop && BOND_LOGOS[b.logoIdx] ? [BOND_LOGOS[b.logoIdx]!] : [])),
);

export function isCroppedBondLogo(url: string | null): boolean {
  return url !== null && CROPPED_LOGOS.has(url);
}

/** The feed splits bonds by market, so the category id comes from which list a bond is in. */
const withCategory =
  (category: FixedIncomeBondCategory) =>
  ({ logoIdx, ...bond }: RawFixedIncomeBond): FixedIncomeBond => ({
    ...bond,
    logo: logoAt(logoIdx),
    category,
  });

export const FIXED_INCOME_BONDS = (fixedIncomeRaw.bonds as RawFixedIncomeBond[]).map(
  withCategory("primary"),
);

const COMPANY_ONLY_BONDS = (fixedIncomeRaw.secondaryMarketBonds as RawFixedIncomeBond[]).map(
  withCategory("secondary"),
);
const FIXED_INCOME_COMPANIES: FixedIncomeCompany[] = (
  fixedIncomeRaw.companies as RawFixedIncomeCompany[]
).map(({ logoIdx, ...company }) => ({ ...company, logo: logoAt(logoIdx) }));
const FIXED_INCOME_COMPANY_ORDER: string[] = fixedIncomeRaw.companyOrder;

function allBonds(): FixedIncomeBond[] {
  return [...FIXED_INCOME_BONDS, ...COMPANY_ONLY_BONDS];
}

export function getFixedIncomeCompany(companyId: string): FixedIncomeCompany | undefined {
  return FIXED_INCOME_COMPANIES.find((c) => c.id === companyId);
}

export function resolveFixedIncomeCompany(companyId: string): FixedIncomeCompany | null {
  const existing = getFixedIncomeCompany(companyId);
  if (existing) return existing;

  const bonds = FIXED_INCOME_BONDS.filter((b) => b.companyName === companyId);
  if (bonds.length === 0) return null;

  const first = bonds[0];
  return {
    id: companyId,
    fullName: first.fullCompanyName,
    logo: first.logo,
    description: "",
    ticker: companyId,
    offeringType: first.offerType,
    minSubscription: "100,000 บาท | ทวีคูณครั้งละ 100,000 บาท",
    updatedAt: first.updatedAt,
  };
}

export function getCompanyPrimaryBonds(companyId: string): FixedIncomeBond[] {
  return allBonds().filter((b) => b.companyName === companyId && b.category === "primary");
}

export function getCompanySecondaryBonds(companyId: string): FixedIncomeBond[] {
  return allBonds().filter((b) => b.companyName === companyId && b.category === "secondary");
}

export function getFixedIncomeBond(id: string): FixedIncomeBond | undefined {
  return allBonds().find((b) => b.id === id);
}

/**
 * The id a bond is booked and routed under in Order Management.
 *
 * Prefixed because `/orders/:id` is one namespace shared with every bookable
 * desk; `findBookableProduct` splits on the prefix.
 */
export function fixedIncomeBookableId(bond: Pick<FixedIncomeBond, "id">): string {
  return `fi-${bond.id}`;
}

/**
 * Mock issue quota per bond, in THB — the most the desk can place before the
 * bond is sold out. Not in the catalogue data yet; picked from a fixed ladder by
 * the bond's id so it is stable across renders and between server and browser.
 */
const FI_QUOTA_LADDER_THB = [5_000_000, 8_000_000, 10_000_000, 15_000_000, 20_000_000, 30_000_000];

export function fixedIncomeQuotaThb(bond: Pick<FixedIncomeBond, "id">): number {
  const seed = [...bond.id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  return FI_QUOTA_LADDER_THB[seed % FI_QUOTA_LADDER_THB.length];
}

/** The company's minimum subscription, e.g. `"100,000 บาท | ทวีคูณ…"` → `"100,000 THB"`. */
function minSubscriptionThb(bond: FixedIncomeBond): string {
  const text = resolveFixedIncomeCompany(bond.companyName)?.minSubscription ?? "";
  const digits = text.split("|")[0].replace(/[^0-9,]/g, "");
  return `${digits || "100,000"} THB`;
}

/**
 * A bond in the shape the order machinery reads a product in — the same
 * conversion `toBookableProduct` does for the Thai structured desk. Barrier
 * fields have no meaning for a bond and read "-".
 */
export function fixedIncomeToBookableProduct(bond: FixedIncomeBond): StructuredProduct {
  return {
    id: fixedIncomeBookableId(bond),
    underlying: bond.symbol,
    coupon: bond.couponRate,
    tenor: bond.tenor,
    ko: "-",
    strike: "-",
    ki: "-",
    tags: [],
    logos: bond.logo ? [bond.logo] : [],
    offerDate: bond.subscriptionPeriod,
    couponPeriod: bond.couponPeriod,
    detailTenor: bond.tenor,
    productName: `${bond.bondCategory} · ${bond.companyName}`,
    productType: bond.bondCategory,
    currency: "THB",
    minInvestment: minSubscriptionThb(bond),
    // Only the denominator is read (see `orderTargetFor`): for a bond it is the
    // quota rather than a basket to fill.
    requestNotionalSize: `0 / ${fixedIncomeQuotaThb(bond).toLocaleString("en-US")}`,
    issuer: bond.fullCompanyName,
    updatedAt: bond.updatedAt,
  };
}

export function getBookingLabel(bond: FixedIncomeBond, t: Dictionary): string {
  const labels = t.products.fixedIncome.booking;
  return bond.status === "open"
    ? labels.open(bond.subscriptionPeriod)
    : labels.expected(bond.subscriptionPeriod);
}

export function getRiskNumber(risk: string): string {
  return risk.replace("ระดับ ", "");
}

export type FixedIncomeCouponFilter = "lt2" | "2to4" | "5to7" | "gt7";
export type FixedIncomeOfferFilter = "po" | "ii-hnw" | "iuihnw";
export type FixedIncomeRiskFilter = "lt3" | "4to5" | "6to7" | "8";

export type FixedIncomeFilters = {
  companies: string[];
  coupons: FixedIncomeCouponFilter[];
  offerTypes: FixedIncomeOfferFilter[];
  risks: FixedIncomeRiskFilter[];
};

export const EMPTY_FIXED_INCOME_FILTERS: FixedIncomeFilters = {
  companies: [],
  coupons: [],
  offerTypes: [],
  risks: [],
};

export const FIXED_INCOME_COUPON_FILTERS = fixedIncomeRaw.filters.coupon as {
  id: FixedIncomeCouponFilter;
  label: string;
}[];

export const FIXED_INCOME_OFFER_FILTERS = fixedIncomeRaw.filters.offerType as {
  id: FixedIncomeOfferFilter;
  label: string;
}[];

export const FIXED_INCOME_RISK_FILTERS = fixedIncomeRaw.filters.risk as {
  id: FixedIncomeRiskFilter;
  label: string;
}[];

export function countFixedIncomeFilters(filters: FixedIncomeFilters): number {
  return (
    filters.companies.length +
    filters.coupons.length +
    filters.offerTypes.length +
    filters.risks.length
  );
}

export type FixedIncomeFilterChipCategory = "company" | "coupon" | "offerType" | "risk";

export type FixedIncomeFilterChip = {
  id: string;
  label: string;
  category: FixedIncomeFilterChipCategory;
  value: string;
};

function getRiskChipLabel(id: FixedIncomeRiskFilter, t: Dictionary): string {
  const label = t.products.fixedIncome.filter.riskOptions[id];
  return label ? t.products.fixedIncome.filter.riskChip(label) : id;
}

export function getFixedIncomeFilterChips(
  filters: FixedIncomeFilters,
  t: Dictionary,
): FixedIncomeFilterChip[] {
  const chips: FixedIncomeFilterChip[] = [];

  for (const companyId of filters.companies) {
    chips.push({
      id: `company:${companyId}`,
      label: companyId,
      category: "company",
      value: companyId,
    });
  }

  for (const couponId of filters.coupons) {
    chips.push({
      id: `coupon:${couponId}`,
      label: t.products.fixedIncome.filter.couponChips[couponId],
      category: "coupon",
      value: couponId,
    });
  }

  for (const offerTypeId of filters.offerTypes) {
    const option = FIXED_INCOME_OFFER_FILTERS.find((item) => item.id === offerTypeId);
    chips.push({
      id: `offerType:${offerTypeId}`,
      label: option?.label ?? offerTypeId,
      category: "offerType",
      value: offerTypeId,
    });
  }

  for (const riskId of filters.risks) {
    chips.push({
      id: `risk:${riskId}`,
      label: getRiskChipLabel(riskId, t),
      category: "risk",
      value: riskId,
    });
  }

  return chips;
}

export function removeFixedIncomeFilterChip(
  filters: FixedIncomeFilters,
  chip: FixedIncomeFilterChip,
): FixedIncomeFilters {
  switch (chip.category) {
    case "company":
      return {
        ...filters,
        companies: filters.companies.filter((companyId) => companyId !== chip.value),
      };
    case "coupon":
      return { ...filters, coupons: filters.coupons.filter((c) => c !== chip.value) };
    case "offerType":
      return { ...filters, offerTypes: filters.offerTypes.filter((o) => o !== chip.value) };
    case "risk":
      return {
        ...filters,
        risks: filters.risks.filter((riskId) => riskId !== chip.value),
      };
  }
}

export type FixedIncomeFilterCompany = {
  id: string;
  name: string;
  logo: string | null;
  logoCrop?: boolean;
};

export function getFixedIncomeFilterCompanies(): FixedIncomeFilterCompany[] {
  const byId = new Map<string, FixedIncomeFilterCompany>();
  for (const bond of FIXED_INCOME_BONDS) {
    if (!byId.has(bond.companyName)) {
      byId.set(bond.companyName, {
        id: bond.companyName,
        name: bond.companyName,
        logo: bond.logo,
        logoCrop: bond.logoCrop,
      });
    }
  }
  return FIXED_INCOME_COMPANY_ORDER.filter((id) => byId.has(id)).map((id) => byId.get(id)!);
}

function parseCouponPercent(couponRate: string): number {
  return parseFloat(couponRate.replace(/[^\d.]/g, ""));
}

function parseRiskLevel(risk: string): number {
  return parseInt(risk.replace(/\D/g, ""), 10);
}

function matchesCouponFilter(couponRate: string, filter: FixedIncomeCouponFilter): boolean {
  const rate = parseCouponPercent(couponRate);
  switch (filter) {
    case "lt2":
      return rate < 2;
    case "2to4":
      return rate >= 2 && rate <= 4;
    case "5to7":
      return rate >= 5 && rate <= 7;
    case "gt7":
      return rate > 7;
  }
}

function matchesOfferFilter(offerType: string, filter: FixedIncomeOfferFilter): boolean {
  switch (filter) {
    case "po":
      return offerType === "PO";
    case "ii-hnw":
      return offerType === "PO/HNW";
    case "iuihnw":
      return offerType === "HNW/UHNW";
  }
}

function matchesRiskFilter(risk: string, filter: FixedIncomeRiskFilter): boolean {
  const level = parseRiskLevel(risk);
  switch (filter) {
    case "lt3":
      return level < 3;
    case "4to5":
      return level >= 4 && level <= 5;
    case "6to7":
      return level >= 6 && level <= 7;
    case "8":
      return level === 8;
  }
}

export function filterFixedIncomeBonds(
  bonds: FixedIncomeBond[],
  filters: FixedIncomeFilters,
): FixedIncomeBond[] {
  if (countFixedIncomeFilters(filters) === 0) return bonds;

  return bonds.filter((bond) => {
    if (filters.companies.length > 0 && !filters.companies.includes(bond.companyName)) {
      return false;
    }
    if (
      filters.coupons.length > 0 &&
      !filters.coupons.some((c) => matchesCouponFilter(bond.couponRate, c))
    ) {
      return false;
    }
    if (
      filters.offerTypes.length > 0 &&
      !filters.offerTypes.some((o) => matchesOfferFilter(bond.offerType, o))
    ) {
      return false;
    }
    if (
      filters.risks.length > 0 &&
      !filters.risks.some((risk) => matchesRiskFilter(bond.risk, risk))
    ) {
      return false;
    }
    return true;
  });
}
