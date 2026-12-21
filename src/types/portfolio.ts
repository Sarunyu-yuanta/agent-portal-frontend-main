/** Portfolio summary shapes shared by the client profile, Client Hub and Command Center. */

export type AssetHeroSummary = {
  netValue: string;
  changeAmount: string;
  changePercent: string;
  changePositive: boolean;
  lineAvailable: string;
  cash: string;
  lastUpdatedDate: string;
  lastUpdatedTime: string;
};

export type AssetAllocationSlice = {
  label: string;
  percent: number;
  statusIcon: string;
};

/** A single client's stake in one product (aggregated in the Product view). */
export type ProductHolder = {
  clientId: string;
  clientName: string;
  tier: string;
  allocationPct: number;
  amountThb: number;
};

/** One product row: an asset class aggregated across all holders. */
export type ProductRow = {
  label: string;
  statusIcon: string;
  clientCount: number;
  totalAmountThb: number;
  avgAllocationPct: number;
  holders: ProductHolder[];
};

// ── Accounts and holdings ────────────────────────────────────────────────────

export type AssetAccountItem = {
  name: string;
  accountNo: string;
  value: string;
  changeAmount?: string;
  changePercent?: string;
  changePositive?: boolean;
  avgYield?: string;
  statusIcon: string;
};

/** What a holding is, which decides what its position summary shows. */
export type AssetClassKey =
  "thai-equity" | "global-equity" | "mutual-fund" | "fixed-income" | "derivatives" | "cash";

export type PositionFieldId =
  // Thai equity
  | "avgCost"
  | "currentPrice"
  | "costAmount"
  | "marketValue"
  | "quantity"
  // Global equity
  | "avgCostUsd"
  | "marketPriceUsd"
  | "fxRate"
  | "marketValueUsd"
  // Mutual fund
  | "avgCostPerUnit"
  | "nav"
  | "navDate"
  | "units"
  // Fixed income
  | "faceValue"
  | "couponRate"
  | "maturityDate"
  | "ytm"
  | "accruedInterest"
  | "avgCostPer100"
  | "marketPricePer100"
  // Derivatives
  | "side"
  | "contracts"
  | "avgPrice"
  | "settlementPrice"
  | "multiplier"
  | "unrealizedPl";

/**
 * One cell of a position summary. Exactly one of `value`, `date` or `side` is
 * set: a date and a side are formatted by the UI (locale, dictionary), not
 * baked into the data.
 */
export type PositionField = {
  /** Its label is `t.client.assets.position[id]`. */
  id: PositionFieldId;
  value?: string;
  /** ISO day, formatted per locale. */
  date?: string;
  side?: "long" | "short";
};

export type PositionSummary = {
  fields: PositionField[];
};

export type HoldingItem = {
  id: string;
  symbol: string;
  fullName: string;
  value: string;
  changeAmount: string;
  changePercent: string;
  changePositive: boolean;
  collateral?: boolean;
  /** Units held — shares, fund units, bond units or contracts. Combined with
   *  value/changeAmount to derive the cost and price figures. */
  quantity?: number;
  /** A bond's terms. Face value is `quantity` × `parPerUnit`. */
  bond?: {
    parPerUnit: number;
    /** Annual, in percent. */
    couponRate: number;
    /** ISO day. */
    maturityDate: string;
    /** Annual, in percent. */
    ytm: number;
    accruedInterest: number;
  };
  /** A foreign holding: `value` and `changeAmount` are THB, converted at this rate. */
  global?: { currency: "USD"; fxRate: number };
  /** A fund's last NAV date (ISO day). */
  fund?: { navDate: string };
  /** A futures position. `changeAmount` is its unrealized P/L. */
  derivative?: { side: "long" | "short"; multiplier: number; settlementPrice: number };
  position?: PositionSummary;
};

export type HoldingSection = {
  title: string;
  assetClass: AssetClassKey;
  items: HoldingItem[];
};

export type AssetAccountDetail = {
  viewByLabel: string;
  sections: HoldingSection[];
};

// ── Liabilities ──────────────────────────────────────────────────────────────

export type LiabilitySubItem = {
  label: string;
  amount: string;
};

export type LiabilityCategory = {
  id: string;
  label: string;
  percent: number;
  /** Outstanding amount in this category, formatted. */
  amount: string;
  color: string;
  subItems: LiabilitySubItem[];
};

export type LiabilitiesDetail = {
  categories: LiabilityCategory[];
  lastUpdated: string;
};

/** A product inside an asset class, aggregated across the IC's clients. */
export type SubProduct = {
  id: string;
  name: string;
  ticker?: string;
  clientCount: number;
  totalAmountThb: number;
  /** Who holds it — sent in http mode; the mock has none, so the drawer borrows the class's. */
  holders?: ProductHolder[];
};
