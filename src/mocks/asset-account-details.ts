import { formatThbDecimal, parseAmount } from "@/lib/client-utils";
import type {
  AssetAccountDetail,
  AssetClassKey,
  AssetAccountItem,
  HoldingItem,
  HoldingSection,
  PositionSummary,
} from "@/types/portfolio";

/** Yesterday, or Friday from a weekend — the NAV a fund last published. */
function lastBusinessDay(): string {
  const d = new Date();
  do d.setDate(d.getDate() - 1);
  while (d.getDay() === 0 || d.getDay() === 6);
  // Local date parts: `toISOString()` is UTC, which in Bangkok (UTC+7) is
  // still the day before until 07:00.
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const DEFAULT_ASSET_ACCOUNTS: AssetAccountItem[] = [
  {
    name: "Cash Balance a/c",
    accountNo: "12***6-3",
    value: "350,000.00",
    changeAmount: "+12,450.00",
    changePercent: "0.05",
    changePositive: true,
    statusIcon: "/asset-allocation/status-0.svg",
  },
  {
    name: "Global a/c",
    accountNo: "12***6-2",
    value: "200,000.00",
    changeAmount: "-2,100.00",
    changePercent: "0.05",
    changePositive: false,
    statusIcon: "/asset-allocation/status-2.svg",
  },
  {
    name: "Cash a/c",
    accountNo: "12***6-1",
    value: "180,000.00",
    changeAmount: "+890.00",
    changePercent: "0.05",
    changePositive: true,
    statusIcon: "/asset-allocation/status-0.svg",
  },
  {
    name: "Margin Trading a/c",
    accountNo: "12***6-4",
    value: "90,000.00",
    changeAmount: "+2,340.00",
    changePercent: "0.05",
    changePositive: true,
    statusIcon: "/asset-allocation/status-1.svg",
  },
  {
    name: "Derivative a/c",
    accountNo: "12***6-5",
    value: "50,000.00",
    changeAmount: "-500.00",
    changePercent: "0.05",
    changePositive: false,
    statusIcon: "/asset-allocation/status-6.svg",
  },
  {
    name: "Fixed Income a/c",
    accountNo: "12***6-6",
    value: "280,000.00",
    avgYield: "7.32",
    statusIcon: "/asset-allocation/status-5.svg",
  },
  {
    name: "Derivatives Trading a/c",
    accountNo: "12***6-7",
    value: "30,000.00",
    changeAmount: "+120.00",
    changePercent: "0.05",
    changePositive: true,
    statusIcon: "/asset-allocation/status-6.svg",
  },
];

const THAI_STOCK_SECTION: HoldingSection = {
  title: "หุ้นไทย",
  assetClass: "thai-equity",
  items: [
    {
      id: "ae-1",
      symbol: "AE",
      fullName: "All Energy & Utilities public company limited",
      value: "10,000.00",
      changeAmount: "+2,498.10",
      changePercent: "0.05",
      changePositive: true,
      collateral: true,
      quantity: 100000,
    },
    {
      id: "ae-2",
      symbol: "AE",
      fullName: "All Energy & Utilities public company limited",
      value: "10,000.00",
      changeAmount: "-2,000.00",
      changePercent: "0.05",
      changePositive: false,
      quantity: 100000,
    },
    {
      id: "ae-3",
      symbol: "AE",
      fullName: "All Energy & Utilities public company limited",
      value: "10,000.00",
      changeAmount: "+2,998.10",
      changePercent: "0.05",
      changePositive: true,
      quantity: 100000,
    },
    {
      id: "ae-4",
      symbol: "AE",
      fullName: "All Energy & Utilities public company limited",
      value: "10,000.00",
      changeAmount: "-2,000.00",
      changePercent: "0.05",
      changePositive: false,
      quantity: 100000,
    },
  ],
};

const MUTUAL_FUND_SECTION: HoldingSection = {
  title: "กองทุนรวม",
  assetClass: "mutual-fund",
  items: [
    {
      id: "kflt-1",
      symbol: "KFLTFDIV",
      fullName: "Asset Plus Digital Blockchain Super Saving Fund",
      value: "200,000.00",
      changeAmount: "-498.10",
      changePercent: "0.05",
      changePositive: false,
      quantity: 20000,
      fund: { navDate: lastBusinessDay() },
    },
    {
      id: "kflt-2",
      symbol: "KFLTFDIV",
      fullName: "Asset Plus Digital Blockchain Super Saving Fund",
      value: "200,000.00",
      changeAmount: "+8,000.00",
      changePercent: "0.05",
      changePositive: true,
      quantity: 20000,
      fund: { navDate: lastBusinessDay() },
    },
  ],
};

export const ASSET_ACCOUNT_DETAILS: Record<string, AssetAccountDetail> = {
  "12***6-3": {
    viewByLabel: "view by Asset Class - Cash",
    sections: [
      {
        title: "เงินสด",
        assetClass: "cash",
        items: [
          {
            id: "cash-1",
            symbol: "THB",
            fullName: "Cash Balance",
            value: "250,000.00",
            changeAmount: "+0.00",
            changePercent: "0.00",
            changePositive: true,
          },
          {
            id: "cash-2",
            symbol: "THB",
            fullName: "Pending Settlement",
            value: "100,000.00",
            changeAmount: "+0.00",
            changePercent: "0.00",
            changePositive: true,
          },
        ],
      },
    ],
  },
  "12***6-2": {
    viewByLabel: "view by Asset Class - Global Equity",
    sections: [
      {
        title: "หุ้นต่างประเทศ",
        assetClass: "global-equity",
        items: [
          {
            id: "aapl",
            symbol: "AAPL",
            fullName: "Apple Inc.",
            value: "120,000.00",
            changeAmount: "+4,200.00",
            changePercent: "0.12",
            changePositive: true,
            quantity: 14,
            global: { currency: "USD", fxRate: 36.5 },
          },
          {
            id: "msft",
            symbol: "MSFT",
            fullName: "Microsoft Corporation",
            value: "80,000.00",
            changeAmount: "-6,300.00",
            changePercent: "0.08",
            changePositive: false,
            quantity: 5,
            global: { currency: "USD", fxRate: 36.5 },
          },
        ],
      },
    ],
  },
  "12***6-1": {
    viewByLabel: "view by Asset Class - Cash",
    sections: [
      {
        title: "เงินสด",
        assetClass: "cash",
        items: [
          {
            id: "cash-ac-1",
            symbol: "THB",
            fullName: "Available Cash",
            value: "180,000.00",
            changeAmount: "+890.00",
            changePercent: "0.05",
            changePositive: true,
          },
        ],
      },
    ],
  },
  "12***6-4": {
    viewByLabel: "view by Asset Class - Equity",
    sections: [THAI_STOCK_SECTION, MUTUAL_FUND_SECTION],
  },
  "12***6-5": {
    viewByLabel: "view by Asset Class - Derivatives",
    sections: [
      {
        title: "อนุพันธ์",
        assetClass: "derivatives",
        items: [
          {
            id: "der-1",
            symbol: "S50H26",
            fullName: "SET50 Index Futures Mar 26",
            value: "30,000.00",
            changeAmount: "-320.00",
            changePercent: "0.04",
            changePositive: false,
            quantity: 3,
            derivative: { side: "long", multiplier: 200, settlementPrice: 852.4 },
          },
          {
            id: "der-2",
            symbol: "USDTHB",
            fullName: "USD/THB Futures",
            value: "20,000.00",
            changeAmount: "-180.00",
            changePercent: "0.03",
            changePositive: false,
            quantity: 2,
            derivative: { side: "short", multiplier: 1000, settlementPrice: 36.52 },
          },
        ],
      },
    ],
  },
  "12***6-6": {
    viewByLabel: "view by Asset Class - Fixed Income",
    sections: [
      {
        title: "ตราสารหนี้",
        assetClass: "fixed-income",
        items: [
          {
            id: "bond-1",
            symbol: "TG2030",
            fullName: "Thai Government Bond 2030",
            value: "150,000.00",
            changeAmount: "+1,200.00",
            changePercent: "0.02",
            changePositive: true,
            quantity: 150,
            bond: {
              parPerUnit: 1000,
              couponRate: 3.65,
              maturityDate: "2030-06-17",
              ytm: 2.41,
              accruedInterest: 1_245.21,
            },
          },
          {
            id: "bond-2",
            symbol: "CPALL28DA",
            fullName: "CP ALL Public Company Limited Debenture 2028",
            value: "130,000.00",
            changeAmount: "+980.00",
            changePercent: "0.03",
            changePositive: true,
            quantity: 130,
            bond: {
              parPerUnit: 1000,
              couponRate: 3.3,
              maturityDate: "2028-03-15",
              ytm: 2.98,
              accruedInterest: 902.47,
            },
          },
        ],
      },
    ],
  },
  "12***6-7": {
    viewByLabel: "view by Asset Class - Derivatives",
    sections: [
      {
        title: "อนุพันธ์",
        assetClass: "derivatives",
        items: [
          {
            id: "der-t-1",
            symbol: "S50M26",
            fullName: "SET50 Index Futures Jun 26",
            value: "30,000.00",
            changeAmount: "+120.00",
            changePercent: "0.05",
            changePositive: true,
            quantity: 1,
            derivative: { side: "long", multiplier: 200, settlementPrice: 855.1 },
          },
        ],
      },
    ],
  },
};

const ASSET_PRODUCT_DETAILS: Record<string, AssetAccountDetail> = {
  เงินสด: {
    viewByLabel: "view by Asset Class - Cash",
    sections: [
      {
        title: "เงินสด",
        assetClass: "cash",
        items: [
          {
            id: "cash-p-1",
            symbol: "THB",
            fullName: "Cash Balance",
            value: "250,000.00",
            changeAmount: "+0.00",
            changePercent: "0.00",
            changePositive: true,
          },
        ],
      },
    ],
  },
  หุ้นไทย: {
    viewByLabel: "view by Asset Class - Equity",
    sections: [THAI_STOCK_SECTION],
  },
  หุ้นต่างประเทศ: {
    viewByLabel: "view by Asset Class - Global Equity",
    sections: [
      {
        title: "หุ้นต่างประเทศ",
        assetClass: "global-equity",
        items: [
          {
            id: "global-p-1",
            symbol: "AAPL",
            fullName: "Apple Inc.",
            value: "120,000.00",
            changeAmount: "+3,200.00",
            changePercent: "0.05",
            changePositive: true,
            quantity: 14,
            global: { currency: "USD", fxRate: 36.5 },
          },
          {
            id: "global-p-2",
            symbol: "MSFT",
            fullName: "Microsoft Corporation",
            value: "80,000.00",
            changeAmount: "-1,500.00",
            changePercent: "0.05",
            changePositive: false,
            quantity: 5,
            global: { currency: "USD", fxRate: 36.5 },
          },
        ],
      },
    ],
  },
  กองทุนรวม: {
    viewByLabel: "view by Asset Class - Mutual Fund",
    sections: [MUTUAL_FUND_SECTION],
  },
  ตราสารหนี้: {
    viewByLabel: "view by Asset Class - Fixed Income",
    sections: [
      {
        title: "ตราสารหนี้",
        assetClass: "fixed-income",
        items: [
          {
            id: "bond-p-1",
            symbol: "SCB246A",
            fullName: "SCB Bank Public Company Limited",
            value: "180,000.00",
            changeAmount: "+890.00",
            changePercent: "0.05",
            changePositive: true,
            quantity: 180,
            bond: {
              parPerUnit: 1000,
              couponRate: 2.85,
              maturityDate: "2027-04-24",
              ytm: 2.12,
              accruedInterest: 520.68,
            },
          },
        ],
      },
    ],
  },
  อนุพันธ์: {
    viewByLabel: "view by Asset Class - Derivatives",
    sections: [
      {
        title: "อนุพันธ์",
        assetClass: "derivatives",
        items: [
          {
            id: "der-p-1",
            symbol: "S50M26",
            fullName: "SET50 Index Futures Jun 26",
            value: "30,000.00",
            changeAmount: "+120.00",
            changePercent: "0.05",
            changePositive: true,
            quantity: 1,
            derivative: { side: "long", multiplier: 200, settlementPrice: 855.1 },
          },
        ],
      },
    ],
  },
};

// An account or asset class with no holdings on file returns no sections, and
// the detail view says so. It used to fall back to the Equity sections, which
// put Thai stocks and funds under any account — someone else's positions, as
// far as the IC could tell.
export function getAssetAccountDetail(accountNo: string): AssetAccountDetail {
  const detail = ASSET_ACCOUNT_DETAILS[accountNo] ?? {
    viewByLabel: "view by Asset Class",
    sections: [],
  };

  return enrichDetailWithPositions(detail);
}

export function getAssetProductDetail(productName: string): AssetAccountDetail {
  const detail = ASSET_PRODUCT_DETAILS[productName] ?? {
    viewByLabel: `view by Asset Class - ${productName}`,
    sections: [],
  };

  return enrichDetailWithPositions(detail);
}

/**
 * The summary a holding's card unfolds to, in the terms its asset class is
 * read in. Every class derives cost from the same two inputs — `value` (market
 * value, THB) less `changeAmount` (unrealized P/L, THB) — and then states it
 * the way that market quotes it: a bond per 100 of face value, a US stock in
 * dollars, a fund per unit against its NAV, a future in index points.
 */
function computePosition(
  item: HoldingItem,
  assetClass: AssetClassKey,
): PositionSummary | undefined {
  if (item.quantity == null || item.quantity === 0) return undefined;

  const qty = item.quantity;
  const marketValue = parseAmount(item.value);
  const pl = parseAmount(item.changeAmount);
  const costAmount = marketValue - pl;
  const num = (n: number) => formatThbDecimal(n);
  const count = qty.toLocaleString("en-US");
  const pct = (n: number) => `${n.toFixed(2)}%`;

  switch (assetClass) {
    case "fixed-income": {
      const bond = item.bond;
      if (!bond) break;
      const faceValue = qty * bond.parPerUnit;
      return {
        fields: [
          { id: "faceValue", value: num(faceValue) },
          { id: "units", value: count },
          { id: "couponRate", value: pct(bond.couponRate) },
          { id: "maturityDate", date: bond.maturityDate },
          { id: "ytm", value: pct(bond.ytm) },
          { id: "accruedInterest", value: num(bond.accruedInterest) },
          { id: "avgCostPer100", value: num((costAmount / faceValue) * 100) },
          { id: "marketPricePer100", value: num((marketValue / faceValue) * 100) },
        ],
      };
    }
    case "global-equity": {
      const fx = item.global?.fxRate;
      if (!fx) break;
      return {
        fields: [
          { id: "avgCostUsd", value: num(costAmount / fx / qty) },
          { id: "marketPriceUsd", value: num(marketValue / fx / qty) },
          { id: "quantity", value: count },
          { id: "fxRate", value: num(fx) },
          { id: "marketValueUsd", value: num(marketValue / fx) },
          { id: "marketValue", value: num(marketValue) },
        ],
      };
    }
    case "mutual-fund":
      return {
        fields: [
          { id: "avgCostPerUnit", value: num(costAmount / qty) },
          { id: "nav", value: num(marketValue / qty) },
          ...(item.fund ? [{ id: "navDate" as const, date: item.fund.navDate }] : []),
          { id: "units", value: count },
          { id: "costAmount", value: num(costAmount) },
          { id: "marketValue", value: num(marketValue) },
        ],
      };
    case "derivatives": {
      const der = item.derivative;
      if (!der) break;
      // P/L = (settle − avg) × multiplier × contracts, sign flipped for a short.
      const perPoint = der.multiplier * qty * (der.side === "long" ? 1 : -1);
      return {
        fields: [
          { id: "side", side: der.side },
          { id: "contracts", value: count },
          { id: "avgPrice", value: num(der.settlementPrice - pl / perPoint) },
          { id: "settlementPrice", value: num(der.settlementPrice) },
          { id: "multiplier", value: der.multiplier.toLocaleString("en-US") },
          { id: "unrealizedPl", value: item.changeAmount },
        ],
      };
    }
    case "cash":
      return undefined;
    default:
      break;
  }

  // Thai equity, and any holding missing the terms its class needs.
  return {
    fields: [
      { id: "avgCost", value: num(costAmount / qty) },
      { id: "currentPrice", value: num(marketValue / qty) },
      { id: "costAmount", value: num(costAmount) },
      { id: "marketValue", value: num(marketValue) },
      { id: "quantity", value: count },
    ],
  };
}

function enrichDetailWithPositions(detail: AssetAccountDetail): AssetAccountDetail {
  return {
    ...detail,
    sections: detail.sections.map((section) => ({
      ...section,
      items: section.items.map((item) => ({
        ...item,
        position: item.position ?? computePosition(item, section.assetClass),
      })),
    })),
  };
}
