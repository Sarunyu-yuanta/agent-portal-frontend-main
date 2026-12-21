import "server-only";
import type { Bff, Up } from "@/server/contract";
import { UpstreamError } from "@/server/be/types";
import type { UpstreamCall } from "./handler";
import { settle } from "./aggregate";
import { toNumber, toThb, toThbOptional } from "./money";
import { validationFailed } from "./problem";

/** Guards against a backend that never stops returning `nextCursor`. */
const MAX_PAGES = 100;

/** Reads every page of a cursor-paged upstream list (conventions §4). */
export async function readAllPages<T>(
  upstream: UpstreamCall,
  path: string,
  query: Record<string, string | number> = {},
  /** Sees each whole page, for fields that sit beside `data` (e.g. `asOf`). */
  onPage?: (page: Record<string, unknown>) => void,
): Promise<T[]> {
  const rows: T[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result: { data: T[]; page: { nextCursor: string | null } } = await upstream({
      method: "GET",
      path,
      query: { ...query, limit: 200, ...(cursor && { cursor }) },
    });
    rows.push(...result.data);
    onPage?.(result);
    cursor = result.page.nextCursor;
    if (!cursor) return rows;
  }
  throw new Error(`${path}: more than ${MAX_PAGES} pages`);
}

/**
 * Upstream suitability level → the 3 buckets the screens use.
 *
 * PROVISIONAL until Q-CL-02 is answered (how many levels, and where the lines
 * are). Matches the contract example: level 4 "High" is AGGRESSIVE.
 */
export function riskBucket(level: number): Bff<"RiskProfile"> {
  if (level <= 2) return "CONSERVATIVE";
  if (level === 3) return "MODERATE";
  return "AGGRESSIVE";
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function toClientListItem(
  row: Up<"ClientSummary">,
  kycDue: ReadonlyMap<string, string>,
): Bff<"ClientListItem"> {
  const aumThb = toThb(row.aum);
  const cashThb = toThb(row.cashBalance);
  const item: Bff<"ClientListItem"> = {
    id: row.clientId,
    name: row.displayName,
    nameTh: row.displayNameTh ?? null,
    segment: row.segment,
    membershipTier: row.membershipTier,
    accountStatus: row.accountStatus,
    riskProfile: riskBucket(row.riskProfile.level),
    aumThb,
    cashThb,
    cashIdlePct: aumThb > 0 ? round2((cashThb / aumThb) * 100) : 0,
    plYtdPct: row.plYtdPct,
    allocation: (row.allocation?.slices ?? []).map((slice) => ({
      assetClass: slice.assetClass,
      valueThb: toThb(slice.marketValue),
      pct: slice.percent,
    })),
    kycNextReviewDue: kycDue.get(row.clientId) ?? null,
    lastContactAt: row.lastContactAt ?? null,
    accountNo: row.contact?.primaryAccountNo ?? "",
    phone: row.contact?.phone ?? "",
    email: row.contact?.email ?? null,
    lineId: row.contact?.lineId ?? null,
  };
  const plYtdThb = toThbOptional(row.plYtd);
  if (plYtdThb !== undefined) item.plYtdThb = plYtdThb;
  const liabilitiesThb = toThbOptional(row.totalLiabilities);
  if (liabilitiesThb !== undefined) item.liabilitiesThb = liabilitiesThb;
  if (row.advisoryAccounts) item.advisoryAccounts = row.advisoryAccounts;
  return item;
}

/**
 * `GET /api/v1/clients`: the IC's WHOLE book in one response (the Client Hub
 * sorts, filters and totals in the browser — see the operation description).
 */
export async function listClients(upstream: UpstreamCall): Promise<Bff<"ClientList">> {
  const [clients, due] = await Promise.all([
    readAllPages<Up<"ClientSummary">>(upstream, "/clients", { include: "allocation,contact" }),
    readAllPages<Up<"KycDueItem">>(upstream, "/kyc-reviews/due", { dueWithinDays: 365 }),
  ]);
  const kycDue = new Map(due.map((item) => [item.clientId, item.nextReviewDue]));
  const data = clients.map((row) => toClientListItem(row, kycDue));
  // The oldest source timestamp: the list is only as fresh as its stalest row.
  const asOf = clients.reduce<string | undefined>(
    (oldest, row) => (!oldest || row.asOf < oldest ? row.asOf : oldest),
    undefined,
  );
  return {
    data,
    page: { nextCursor: null, total: data.length },
    asOf: asOf ?? new Date().toISOString(),
  };
}

// ── One client ──────────────────────────────────────────────────────────────

/** Encodes a path segment taken from the URL. */
const seg = (value: string) => encodeURIComponent(value);

/** True for the upstream 404 that means "nothing on file", not a failure. */
function isNotFound(error: unknown): boolean {
  return error instanceof UpstreamError && error.status === 404;
}

function toKycProfile(p: Up<"ClientProfile">): Bff<"ClientKycView">["profile"] {
  const profile: Bff<"ClientKycView">["profile"] = {
    accountNo: p.primaryAccountNo,
    nameEn: p.nameEn,
    nameTh: p.nameTh,
    email: p.email ?? null,
    lineId: p.lineId ?? null,
    occupation: p.occupation ?? null,
    employer: p.employer ?? null,
    relationshipSince: p.relationshipSince,
    referredBy: p.referredBy ?? null,
    familyMembers: p.familyMembers ?? [],
  };
  if (p.phone) profile.phone = p.phone;
  if (p.birthDate) profile.birthDate = p.birthDate;
  if (p.nationality) profile.nationality = p.nationality;
  if (p.address) profile.address = p.address.formatted;
  return profile;
}

/**
 * `GET /api/v1/clients/{id}/kyc` — the KYC tab. The client and profile are
 * required (their 404 / 403 is the page's); a client with no KYC record yet
 * (upstream `/kyc` 404) comes back without `kyc` and with no forms.
 */
export async function getClientKycView(
  upstream: UpstreamCall,
  clientId: string,
): Promise<Bff<"ClientKycView">> {
  const base = `/clients/${seg(clientId)}`;
  const [client, profile, kyc] = await Promise.all([
    upstream<Up<"ClientSummary">>({ method: "GET", path: base }),
    upstream<Up<"ClientProfile">>({ method: "GET", path: `${base}/profile` }),
    upstream<Up<"Kyc">>({ method: "GET", path: `${base}/kyc` }).catch((error: unknown) => {
      if (isNotFound(error)) return null;
      throw error;
    }),
  ]);
  const view: Bff<"ClientKycView"> = { profile: toKycProfile(profile), forms: [] };
  if (kyc) {
    view.kyc = {
      status: kyc.status,
      riskRating: kyc.riskRating,
      riskProfile: riskBucket(client.riskProfile.level),
      nextReviewDue: kyc.nextReviewDue,
      wealthLevel: kyc.wealthLevel ?? null,
    };
    if (kyc.lastReviewedOn) view.kyc.lastReviewedOn = kyc.lastReviewedOn;
    view.forms = kyc.forms.map((form) => ({
      formType: form.formType,
      status: form.status,
      ...(form.updatedAt && { updatedAt: form.updatedAt }),
    }));
  }
  return view;
}

/** `GET /api/v1/clients/{id}/call-logs` — one page, newest first (`limit`, `cursor` passed on). */
export async function listClientCallLogs(
  upstream: UpstreamCall,
  clientId: string,
  search: URLSearchParams,
): Promise<Bff<"CallLogList">> {
  const query: Record<string, string> = {};
  for (const name of ["limit", "cursor"]) {
    const value = search.get(name);
    if (value) query[name] = value;
  }
  const page = await upstream<Up<"CallLogPage">>({
    method: "GET",
    path: `/clients/${seg(clientId)}/call-logs`,
    query,
  });
  return { data: page.data, page: page.page };
}

// ── Overview (aggregate) ────────────────────────────────────────────────────

/** Top Holdings card: the largest positions, at most this many. */
const TOP_HOLDINGS = 10;

function toPortfolio(p: Up<"PortfolioSummary">): Bff<"PortfolioSummary"> {
  const portfolio: Bff<"PortfolioSummary"> = {
    netAssetValueThb: toThb(p.netAssetValue),
    cashThb: toThb(p.cashBalance),
    liabilitiesThb: toThb(p.totalLiabilities),
    asOf: p.asOf,
  };
  const changeThb = toThbOptional(p.change?.amount);
  if (changeThb !== undefined) portfolio.changeThb = changeThb;
  if (p.change?.percent !== undefined) portfolio.changePct = p.change.percent;
  const lineThb = toThbOptional(p.availableCreditLine);
  if (lineThb !== undefined) portfolio.availableCreditLineThb = lineThb;
  return portfolio;
}

/** Largest first; `portfolioPct` is of the client's AUM. */
function toTopHoldings(rows: Up<"Holding">[], aumThb: number): Bff<"TopHolding">[] {
  return rows
    .map((row) => ({ row, valueThb: toThb(row.marketValue) }))
    .sort((a, b) => b.valueThb - a.valueThb)
    .slice(0, TOP_HOLDINGS)
    .map(({ row, valueThb }) => {
      const holding: Bff<"TopHolding"> = {
        symbol: row.symbol,
        name: row.name,
        assetClass: row.assetClass,
        valueThb,
        unrealizedPlPct: row.unrealizedPlPct ?? 0,
        portfolioPct: aumThb > 0 ? round2((valueThb / aumThb) * 100) : 0,
      };
      const plThb = toThbOptional(row.unrealizedPl);
      if (plThb !== undefined) holding.unrealizedPlThb = plThb;
      return holding;
    });
}

/**
 * `GET /api/v1/clients/{id}/overview` — the profile header and Overview tab.
 * Only `/v1/clients/{id}` can fail the call; every other part that fails is
 * named in `unavailable` (`contact`, `kyc`, `portfolio`, `allocation`,
 * `topHoldings`, `recentActivity`) and left out. No KYC record (404) is not a
 * failure: `kyc` is just absent.
 */
export async function getClientOverview(
  upstream: UpstreamCall,
  clientId: string,
): Promise<Bff<"ClientOverview">> {
  const base = `/clients/${seg(clientId)}`;
  const get = <T>(path: string, query?: Record<string, string | number>) =>
    upstream<T>({ method: "GET", path: `${base}${path}`, ...(query && { query }) });
  const [row, { values, unavailable }] = await Promise.all([
    get<Up<"ClientSummary">>(""),
    settle({
      contact: get<Up<"ClientProfile">>("/profile"),
      kyc: get<Up<"Kyc">>("/kyc").catch((error: unknown) => {
        if (isNotFound(error)) return null;
        throw error;
      }),
      portfolio: get<Up<"PortfolioSummary">>("/portfolio-summary"),
      allocation: get<Up<"Allocation">>("/allocation"),
      topHoldings: get<Up<"HoldingList">>("/holdings"),
      recentActivity: get<Up<"ClientActivityList">>("/activities", { limit: 20 }),
    }),
  ]);
  const profile = values.contact;
  const kyc = values.kyc;
  const client = toClientListItem(
    {
      ...row,
      ...(values.allocation && { allocation: values.allocation }),
      ...(profile && {
        contact: {
          primaryAccountNo: profile.primaryAccountNo,
          phone: profile.phone ?? "",
          email: profile.email ?? null,
          lineId: profile.lineId ?? null,
        },
      }),
    },
    new Map(kyc ? [[row.clientId, kyc.nextReviewDue]] : []),
  );
  const overview: Bff<"ClientOverview"> = { client, unavailable };
  if (kyc) overview.kyc = { status: kyc.status, nextReviewDue: kyc.nextReviewDue };
  if (values.portfolio) overview.portfolio = toPortfolio(values.portfolio);
  if (values.topHoldings) {
    overview.topHoldings = toTopHoldings(values.topHoldings.data, client.aumThb);
  }
  if (values.recentActivity) overview.recentActivity = values.recentActivity.data;
  return overview;
}

// ── Assets ──────────────────────────────────────────────────────────────────

const num = (text: string) => Number(text);

/** English asset-class names for `HoldingGroup.title` in the product view. */
const ASSET_CLASS_TITLE: Record<Up<"AssetClass">, string> = {
  THAI_EQUITY: "Thai Equity",
  GLOBAL_EQUITY: "Global Equity",
  MUTUAL_FUND: "Mutual Fund",
  FIXED_INCOME: "Fixed Income",
  GLOBAL_BOND: "Global Bond",
  STRUCTURED_PRODUCT: "Structured Product",
  DERIVATIVES: "Derivatives",
  CASH: "Cash",
  OTHER: "Other",
};

function toHolding(h: Up<"Holding">): Bff<"Holding"> {
  const holding: Bff<"Holding"> = {
    id: h.holdingId,
    symbol: h.symbol,
    name: h.name,
    assetClass: h.assetClass,
    accountNo: h.accountNo,
    quantity: num(h.quantity),
    valueThb: toThb(h.marketValue),
  };
  if (h.averageCost) holding.averageCost = toNumber(h.averageCost);
  if (h.marketPrice) holding.marketPrice = toNumber(h.marketPrice);
  const plThb = toThbOptional(h.unrealizedPl);
  if (plThb !== undefined) holding.unrealizedPlThb = plThb;
  if (h.unrealizedPlPct !== undefined) holding.unrealizedPlPct = h.unrealizedPlPct;
  if (h.isCollateral !== undefined) holding.isCollateral = h.isCollateral;
  if (h.fx) holding.fx = { currency: h.fx.currency, rate: num(h.fx.rate) };
  if (h.bond) {
    holding.bond = {
      parValuePerUnit: num(h.bond.parValuePerUnit),
      couponRatePct: h.bond.couponRatePct,
      maturityDate: h.bond.maturityDate,
    };
    if (h.bond.ytmPct !== undefined) holding.bond.ytmPct = h.bond.ytmPct;
    const accrued = toThbOptional(h.bond.accruedInterest);
    if (accrued !== undefined) holding.bond.accruedInterestThb = accrued;
  }
  if (h.fund) holding.fund = { nav: num(h.fund.nav), navDate: h.fund.navDate };
  if (h.derivative) {
    holding.derivative = { side: h.derivative.side, multiplier: num(h.derivative.multiplier) };
    if (h.derivative.settlementPrice !== undefined) {
      holding.derivative.settlementPrice = num(h.derivative.settlementPrice);
    }
  }
  return holding;
}

function toLiabilities(l: Up<"Liabilities">): Bff<"Liabilities"> {
  const totalThb = toThb(l.total);
  return {
    totalThb,
    categories: l.categories.map((c) => {
      const amountThb = toThb(c.amount);
      return {
        category: c.category,
        amountThb,
        pct: totalThb > 0 ? round2((amountThb / totalThb) * 100) : 0,
        items: c.items.map((item) => ({
          description: item.description,
          amountThb: toThb(item.amount),
        })),
      };
    }),
    asOf: l.asOf,
  };
}

function accountGroups(accounts: Up<"Account">[], rows: Bff<"Holding">[]): Bff<"HoldingGroup">[] {
  return accounts.map((account) => {
    const group: Bff<"HoldingGroup"> = {
      key: account.accountNo,
      title: account.name,
      valueThb: toThb(account.marketValue),
      holdings: rows.filter((h) => h.accountNo === account.accountNo),
    };
    const changeThb = toThbOptional(account.change?.amount);
    if (changeThb !== undefined) group.changeThb = changeThb;
    if (account.change?.percent !== undefined) group.changePct = account.change.percent;
    if (account.averageYieldPct !== undefined) group.averageYieldPct = account.averageYieldPct;
    return group;
  });
}

/** One group per asset class, in the order first held. */
function productGroups(rows: Bff<"Holding">[]): Bff<"HoldingGroup">[] {
  const groups = new Map<Up<"AssetClass">, Bff<"HoldingGroup">>();
  for (const h of rows) {
    const group = groups.get(h.assetClass) ?? {
      key: h.assetClass,
      title: ASSET_CLASS_TITLE[h.assetClass],
      assetClass: h.assetClass,
      valueThb: 0,
      holdings: [],
    };
    group.valueThb = round2(group.valueThb + h.valueThb);
    group.holdings.push(h);
    groups.set(h.assetClass, group);
  }
  return [...groups.values()];
}

/**
 * `GET /api/v1/clients/{id}/assets?view=account|product`. The summary and the
 * positions are required (and the accounts, for the account view); liabilities
 * that fail are named in `unavailable`.
 */
export async function getClientAssets(
  upstream: UpstreamCall,
  clientId: string,
  search: URLSearchParams,
): Promise<Bff<"ClientAssets">> {
  const view = search.get("view") ?? "account";
  if (view !== "account" && view !== "product") {
    throw validationFailed("view", "INVALID_VALUE", "view must be account or product");
  }
  const base = `/clients/${seg(clientId)}`;
  const get = <T>(path: string) => upstream<T>({ method: "GET", path: `${base}${path}` });
  const [summary, positions, accounts, { values, unavailable }] = await Promise.all([
    get<Up<"PortfolioSummary">>("/portfolio-summary"),
    get<Up<"HoldingList">>("/holdings"),
    view === "account" ? get<Up<"AccountList">>("/accounts") : Promise.resolve(null),
    settle({ liabilities: get<Up<"Liabilities">>("/liabilities") }),
  ]);
  const rows = positions.data.map(toHolding);
  const assets: Bff<"ClientAssets"> = {
    view,
    summary: toPortfolio(summary),
    groups: accounts ? accountGroups(accounts.data, rows) : productGroups(rows),
    unavailable,
  };
  if (values.liabilities) assets.liabilities = toLiabilities(values.liabilities);
  return assets;
}

/** `GET /api/v1/product-holdings?assetClass=` — the whole book, holders named. */
export async function listProductHoldings(
  upstream: UpstreamCall,
  search: URLSearchParams,
): Promise<Bff<"ProductHoldingList">> {
  const assetClass = search.get("assetClass");
  if (!assetClass) throw validationFailed("assetClass", "REQUIRED", "give assetClass");
  // The data's own time: the first page's `asOf` (every page reads one snapshot).
  let asOf: string | undefined;
  const [products, clients] = await Promise.all([
    readAllPages<Up<"ProductHolding">>(upstream, "/product-holdings", { assetClass }, (page) => {
      asOf ??= page.asOf as string;
    }),
    readAllPages<Up<"ClientSummary">>(upstream, "/clients"),
  ]);
  const byId = new Map(clients.map((c) => [c.clientId, c]));
  return {
    data: products.map((p) => ({
      symbol: p.symbol,
      name: p.name,
      clientCount: p.clientCount,
      totalValueThb: toThb(p.totalMarketValue),
      holders: p.holders.map((holder) => {
        const client = byId.get(holder.clientId);
        return {
          clientId: holder.clientId,
          clientName: client?.displayName ?? holder.clientId,
          ...(client && { segment: client.segment }),
          valueThb: toThb(holder.marketValue),
          portfolioPct: holder.portfolioPct,
        };
      }),
    })),
    asOf: asOf ?? new Date().toISOString(),
  };
}
