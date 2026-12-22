/**
 * Assets tab / Client Hub side panel — `GET /clients/{id}/assets?view=` — and
 * the Product tab drawer — `GET /product-holdings?assetClass=` — in http mode;
 * the portfolio fixtures in mock mode.
 *
 * The screens keep their shapes (`AssetHeroSummary`, `AssetAccountItem`,
 * `AssetAccountDetail`, `LiabilitiesDetail`, `SubProduct`): amounts as display
 * strings, holdings grouped into sections by asset class.
 */

import { z } from "zod";
import type { Locale } from "@/i18n/config";
import { defineEndpoint } from "@/lib/api/endpoint";
import { apiFetch } from "@/lib/api/http";
import {
  ASSET_CLASS,
  buildHeroSummaryFromClient,
  formatLiabilitiesStr,
  formatThbAmount,
  formatUpdatedAt,
  parseAmount,
} from "@/lib/client-utils";
import { mockClientDetails, mockClients } from "@/mocks/mock-data";
import {
  DEFAULT_ASSET_ACCOUNTS,
  getAssetAccountDetail,
  getAssetProductDetail,
} from "@/mocks/asset-account-details";
import { getLiabilitiesDetail } from "@/mocks/liabilities-details";
import { PRODUCT_SUB_DATA } from "@/mocks/product-sub-data";
import { ALLOCATION_SLICES } from "@/features/portfolio/components/AssetSummarySection";
import { enrichDetailWithPositions } from "@/features/portfolio/lib/holding-position";
import type {
  AssetAccountDetail,
  AssetAccountItem,
  AssetAllocationSlice,
  AssetClassKey,
  AssetHeroSummary,
  HoldingItem,
  HoldingSection,
  LiabilitiesDetail,
  SubProduct,
} from "@/types/portfolio";

export type AssetViewMode = "account" | "product";

/** What the Assets view reads, for one way of grouping. */
export type ClientAssets = {
  summary: AssetHeroSummary;
  /** Total liabilities, formatted (`"8,865,000.00"`). */
  liabilitiesAmount: string;
  /** The breakdown behind the liabilities bar; `null` when it could not be loaded. */
  liabilitiesDetail: LiabilitiesDetail | null;
  slices: AssetAllocationSlice[];
  items: AssetAccountItem[];
  /** Each item's holdings, keyed by {@link assetItemKey}. */
  details: Record<string, AssetAccountDetail>;
};

/** An account / product row's key into {@link ClientAssets.details}. */
export const assetItemKey = (item: Pick<AssetAccountItem, "accountNo" | "name">) =>
  `${item.accountNo}|${item.name}`;

// ── Mock mode ───────────────────────────────────────────────────────────────

/** The Product view: one row per allocation slice (the fixture keeps no holdings per client). */
function buildProductItems(netValue: string, slices: AssetAllocationSlice[]): AssetAccountItem[] {
  const total = parseAmount(netValue);
  return slices
    .filter((slice) => slice.percent > 0)
    .map((slice) => ({
      name: slice.label,
      accountNo: `${slice.percent}%`,
      value: formatThbAmount(total * (slice.percent / 100)),
      changeAmount: "+1,234.00",
      changePercent: "0.05",
      changePositive: true,
      statusIcon: slice.statusIcon,
      ...(slice.label === ASSET_CLASS.bond ? { avgYield: "7.32" } : {}),
    }));
}

function mockAssets(clientId: string, view: AssetViewMode, locale: Locale): ClientAssets {
  const client = mockClients.find((c) => c.id === clientId);
  const detail = mockClientDetails[clientId];
  const summary =
    detail?.assetSummary ??
    buildHeroSummaryFromClient(client ?? { aum: 0, cashIdlePct: 0, plYtdPct: 0 }, locale);
  const liabilitiesAmount = formatLiabilitiesStr(client?.aum ?? 0);
  const slices = detail?.assetSummary?.allocationSlices ?? ALLOCATION_SLICES;
  const items =
    view === "account" ? DEFAULT_ASSET_ACCOUNTS : buildProductItems(summary.netValue, slices);
  return {
    summary,
    liabilitiesAmount,
    liabilitiesDetail: getLiabilitiesDetail(
      liabilitiesAmount,
      `${summary.lastUpdatedDate} - ${summary.lastUpdatedTime}`,
    ),
    slices,
    items,
    details: Object.fromEntries(
      items.map((item) => [
        assetItemKey(item),
        view === "account"
          ? getAssetAccountDetail(item.accountNo)
          : getAssetProductDetail(item.name),
      ]),
    ),
  };
}

// ── Http mode ───────────────────────────────────────────────────────────────

const assetClassSchema = z.enum([
  "THAI_EQUITY",
  "GLOBAL_EQUITY",
  "MUTUAL_FUND",
  "FIXED_INCOME",
  "GLOBAL_BOND",
  "STRUCTURED_PRODUCT",
  "DERIVATIVES",
  "CASH",
  "OTHER",
]);
type AssetClass = z.infer<typeof assetClassSchema>;

const holdingSchema = z.object({
  id: z.string(),
  symbol: z.string(),
  name: z.string(),
  assetClass: assetClassSchema,
  accountNo: z.string(),
  quantity: z.number(),
  valueThb: z.number(),
  unrealizedPlThb: z.number().optional(),
  unrealizedPlPct: z.number().optional(),
  isCollateral: z.boolean().optional(),
  fx: z.object({ currency: z.string().optional(), rate: z.number().optional() }).optional(),
  bond: z
    .object({
      parValuePerUnit: z.number().optional(),
      couponRatePct: z.number().optional(),
      maturityDate: z.string().optional(),
      ytmPct: z.number().optional(),
      accruedInterestThb: z.number().optional(),
    })
    .optional(),
  fund: z.object({ navDate: z.string().optional() }).optional(),
  derivative: z
    .object({
      side: z.enum(["LONG", "SHORT"]).optional(),
      multiplier: z.number().optional(),
      settlementPrice: z.number().optional(),
    })
    .optional(),
});

const assetsSchema = z.object({
  summary: z.object({
    netAssetValueThb: z.number(),
    changeThb: z.number().optional(),
    changePct: z.number().optional(),
    availableCreditLineThb: z.number().optional(),
    cashThb: z.number(),
    liabilitiesThb: z.number(),
    asOf: z.string(),
  }),
  liabilities: z
    .object({
      categories: z.array(
        z.object({
          category: z.enum(["DEBT", "PAYABLE", "RECEIVABLE", "SHORT_SELL"]),
          amountThb: z.number(),
          pct: z.number(),
          items: z.array(
            z.object({ description: z.string().optional(), amountThb: z.number().optional() }),
          ),
        }),
      ),
    })
    .optional(),
  groups: z.array(
    z.object({
      key: z.string(),
      title: z.string(),
      assetClass: assetClassSchema.optional(),
      valueThb: z.number(),
      changeThb: z.number().optional(),
      changePct: z.number().optional(),
      averageYieldPct: z.number().optional(),
      holdings: z.array(holdingSchema),
    }),
  ),
});

type Holding = z.infer<typeof holdingSchema>;

/** The data's Thai asset-class labels, and the status dot each slice has always had. */
const CLASS_META: Record<AssetClass, { label: string; icon: number; key: AssetClassKey }> = {
  CASH: { label: ASSET_CLASS.cash, icon: 0, key: "cash" },
  THAI_EQUITY: { label: ASSET_CLASS.thaiStock, icon: 1, key: "thai-equity" },
  GLOBAL_EQUITY: { label: ASSET_CLASS.foreignStock, icon: 2, key: "global-equity" },
  STRUCTURED_PRODUCT: { label: ASSET_CLASS.structuredBond, icon: 3, key: "thai-equity" },
  MUTUAL_FUND: { label: ASSET_CLASS.mutualFund, icon: 4, key: "mutual-fund" },
  FIXED_INCOME: { label: ASSET_CLASS.bond, icon: 5, key: "fixed-income" },
  DERIVATIVES: { label: ASSET_CLASS.derivatives, icon: 6, key: "derivatives" },
  GLOBAL_BOND: { label: ASSET_CLASS.foreignBond, icon: 7, key: "fixed-income" },
  OTHER: { label: "อื่น ๆ", icon: 0, key: "thai-equity" },
};

const statusIcon = (assetClass: AssetClass) =>
  `/asset-allocation/status-${CLASS_META[assetClass].icon}.svg`;

/** The liabilities modal's categories, in the template's words and colours. */
const LIABILITY_META = {
  DEBT: { id: "debt", label: "ภาระหนี้", color: "#8B1538" },
  PAYABLE: { id: "payable", label: "ยอดค้างจ่าย", color: "#E11D48" },
  RECEIVABLE: { id: "receivable", label: "ยอดค้างรับ", color: "#0A6EE7" },
  SHORT_SELL: { id: "short", label: "มูลค่าขายชอร์ต", color: "#F9A8D4" },
} as const;

const wholeBaht = (thb: number) =>
  thb.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

/** `"0.05"`-style: the size of a change, its sign carried by `changePositive`. */
const pctText = (pct: number) => Math.abs(pct).toFixed(2);

function toHoldingItem(h: Holding): HoldingItem {
  const pl = h.unrealizedPlThb ?? 0;
  const item: HoldingItem = {
    id: h.id,
    symbol: h.symbol,
    fullName: h.name,
    value: formatThbAmount(h.valueThb),
    changeAmount: formatThbAmount(pl, true),
    changePercent: pctText(h.unrealizedPlPct ?? 0),
    changePositive: pl >= 0,
    quantity: h.quantity,
  };
  if (h.isCollateral) item.collateral = true;
  if (h.fx?.rate) item.global = { currency: "USD", fxRate: h.fx.rate };
  if (h.fund?.navDate) item.fund = { navDate: h.fund.navDate };
  if (h.bond?.parValuePerUnit && h.bond.maturityDate) {
    item.bond = {
      parPerUnit: h.bond.parValuePerUnit,
      couponRate: h.bond.couponRatePct ?? 0,
      maturityDate: h.bond.maturityDate,
      ytm: h.bond.ytmPct ?? 0,
      accruedInterest: h.bond.accruedInterestThb ?? 0,
    };
  }
  if (h.derivative?.side && h.derivative.multiplier) {
    item.derivative = {
      side: h.derivative.side === "LONG" ? "long" : "short",
      multiplier: h.derivative.multiplier,
      settlementPrice: h.derivative.settlementPrice ?? 0,
    };
  }
  return item;
}

/** One section per asset class, in the order first held. */
function toDetail(title: string, holdings: Holding[]): AssetAccountDetail {
  const sections = new Map<AssetClass, HoldingSection>();
  for (const h of holdings) {
    const meta = CLASS_META[h.assetClass];
    const section = sections.get(h.assetClass) ?? {
      title: meta.label,
      assetClass: meta.key,
      items: [],
    };
    section.items.push(toHoldingItem(h));
    sections.set(h.assetClass, section);
  }
  return enrichDetailWithPositions({
    viewByLabel: `view by Asset Class - ${title}`,
    sections: [...sections.values()],
  });
}

/**
 * A sub-account number as the screen shows it: the first two and the last three
 * characters, the rest hidden — `11000122` → `11***122`, like the fixture's
 * `12***6-3`. The backend sends the full number (an order can quote it); the
 * portal hides it on screen (Q-CL-19, the exact rule waits on Compliance).
 */
export function maskAccountNo(accountNo: string): string {
  return accountNo.length > 5 ? `${accountNo.slice(0, 2)}***${accountNo.slice(-3)}` : accountNo;
}

function toAssets(
  wire: z.infer<typeof assetsSchema>,
  view: AssetViewMode,
  locale: Locale,
): ClientAssets {
  const s = wire.summary;
  const updated = formatUpdatedAt(new Date(s.asOf), locale);
  const summary: AssetHeroSummary = {
    netValue: formatThbAmount(s.netAssetValueThb),
    changeAmount: formatThbAmount(s.changeThb ?? 0, true),
    changePercent: pctText(s.changePct ?? 0),
    changePositive: (s.changeThb ?? 0) >= 0,
    lineAvailable: formatThbAmount(s.availableCreditLineThb ?? 0),
    cash: formatThbAmount(s.cashThb),
    lastUpdatedDate: updated.date,
    lastUpdatedTime: updated.time,
  };

  // The allocation bar: every position, by asset class, as a share of the total.
  const all = wire.groups.flatMap((g) => g.holdings);
  const total = all.reduce((sum, h) => sum + h.valueThb, 0);
  const byClass = new Map<AssetClass, number>();
  for (const h of all) byClass.set(h.assetClass, (byClass.get(h.assetClass) ?? 0) + h.valueThb);
  const share = (value: number) => (total > 0 ? Math.round((value / total) * 1000) / 10 : 0);
  const slices = [...byClass].map(([assetClass, value]) => ({
    label: CLASS_META[assetClass].label,
    percent: share(value),
    statusIcon: statusIcon(assetClass),
  }));

  const items: AssetAccountItem[] = [];
  const details: Record<string, AssetAccountDetail> = {};
  for (const group of wire.groups) {
    const assetClass = group.assetClass ?? group.holdings[0]?.assetClass ?? "OTHER";
    const item: AssetAccountItem = {
      name: view === "product" ? CLASS_META[assetClass].label : group.title,
      accountNo: view === "product" ? `${share(group.valueThb)}%` : maskAccountNo(group.key),
      value: formatThbAmount(group.valueThb),
      statusIcon: statusIcon(assetClass),
    };
    if (group.changeThb !== undefined) {
      item.changeAmount = formatThbAmount(group.changeThb, true);
      item.changePercent = pctText(group.changePct ?? 0);
      item.changePositive = group.changeThb >= 0;
    }
    if (group.averageYieldPct !== undefined) item.avgYield = group.averageYieldPct.toFixed(2);
    items.push(item);
    details[assetItemKey(item)] = toDetail(item.name, group.holdings);
  }

  const lastUpdated = `${summary.lastUpdatedDate} - ${summary.lastUpdatedTime}`;
  return {
    summary,
    liabilitiesAmount: formatThbAmount(s.liabilitiesThb),
    liabilitiesDetail: wire.liabilities
      ? {
          categories: wire.liabilities.categories.map((c) => ({
            ...LIABILITY_META[c.category],
            percent: Math.round(c.pct),
            amount: wholeBaht(c.amountThb),
            subItems: c.items.map((item) => ({
              label: item.description ?? "",
              amount: wholeBaht(item.amountThb ?? 0),
            })),
          })),
          lastUpdated,
        }
      : null,
    slices,
    items,
    details,
  };
}

/** One client's assets, grouped by account or by product (asset class). */
export const clientAssetsEndpoint = defineEndpoint("client-assets", {
  mock: (clientId: string, view: AssetViewMode, locale: Locale) =>
    mockAssets(clientId, view, locale),
  http: async (signal, clientId: string, view: AssetViewMode, locale: Locale) =>
    toAssets(
      await apiFetch(`/clients/${encodeURIComponent(clientId)}/assets`, {
        query: { view },
        schema: assetsSchema,
        signal,
      }),
      view,
      locale,
    ),
});

// ── Product tab drawer ──────────────────────────────────────────────────────

const productHoldingsSchema = z.object({
  data: z.array(
    z.object({
      symbol: z.string(),
      name: z.string(),
      clientCount: z.number(),
      totalValueThb: z.number(),
      holders: z.array(
        z.object({
          clientId: z.string(),
          clientName: z.string(),
          segment: z.enum(["HNW", "UHNW"]).optional(),
          valueThb: z.number(),
          portfolioPct: z.number(),
        }),
      ),
    }),
  ),
});

/** The Product table's labels (the data's Thai asset-class names) → the contract's enum. */
const CLASS_BY_LABEL = new Map(
  (Object.entries(CLASS_META) as [AssetClass, (typeof CLASS_META)[AssetClass]][])
    .filter(([assetClass]) => assetClass !== "OTHER")
    .map(([assetClass, meta]) => [meta.label, assetClass]),
);

/** Products inside one asset class, aggregated across the IC's clients. */
export const assetClassProductsEndpoint = defineEndpoint("asset-class-products", {
  mock: (assetClassLabel: string): SubProduct[] => PRODUCT_SUB_DATA[assetClassLabel] ?? [],
  http: async (signal, assetClassLabel: string): Promise<SubProduct[]> => {
    const assetClass = CLASS_BY_LABEL.get(assetClassLabel);
    if (!assetClass) return [];
    const { data } = await apiFetch("/product-holdings", {
      query: { assetClass },
      schema: productHoldingsSchema,
      signal,
    });
    return data.map((p) => ({
      id: p.symbol.toLowerCase(),
      name: p.name,
      ticker: p.symbol,
      clientCount: p.clientCount,
      totalAmountThb: p.totalValueThb,
      holders: p.holders.map((h) => ({
        clientId: h.clientId,
        clientName: h.clientName,
        tier: h.segment ?? "",
        allocationPct: h.portfolioPct,
        amountThb: h.valueThb,
      })),
    }));
  },
});
