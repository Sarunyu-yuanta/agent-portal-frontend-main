/**
 * Mock backend — Clients (`/v1/clients`, `/v1/clients/{id}` + `/profile`,
 * `/kyc`, `/call-logs`, `/portfolio-summary`, `/allocation`, `/holdings`,
 * `/activities`, `/v1/kyc-reviews/due`). Built from the
 * fictional data in src/mocks and reshaped into the Upstream contract
 * (docs/api/openapi/upstream/paths/clients.yaml): `Money` as decimal strings,
 * UPPER_SNAKE enums, ISO dates.
 */

import type { Up } from "@/server/contract";
import { mockClientDetails, mockClients, mockKYCData } from "@/mocks/mock-data";
import { OTHER_DESK_CLIENT_NAMES, getClientProfile } from "@/mocks/client-profiles";
import { getCallLogs } from "@/mocks/call-log-data";
import { getLiabilitiesDetail } from "@/mocks/liabilities-details";
import {
  IMPORTANT_FORMS,
  type FormStatus,
  type ImportantFormId,
} from "@/features/client-profile/lib/client-detail-data";
import type { Client, ClientProfile } from "@/types/client";
import { requireAccessToken } from "./auth";
import { toCallLog } from "./orders-state";
import { cursorPage, ok, problem, type MockContext, type MockRoutes } from "./router";

type AssetClass = Up<"AssetClass">;

/** The asset-class labels of the mock data → the contract's enum. */
const ASSET_CLASS_BY_LABEL: Record<string, AssetClass> = {
  เงินสด: "CASH",
  หุ้นไทย: "THAI_EQUITY",
  หุ้นต่างประเทศ: "GLOBAL_EQUITY",
  หุ้นกู้ที่มีอนุพันธ์แฝง: "STRUCTURED_PRODUCT",
  กองทุนรวม: "MUTUAL_FUND",
  ตราสารหนี้: "FIXED_INCOME",
  อนุพันธ์: "DERIVATIVES",
  ตราสารหนี้ต่างประเทศ: "GLOBAL_BOND",
};

/** The mix the screens fall back to for clients without their own (same as the UI's default). */
const DEFAULT_MIX: { label: string; percent: number }[] = [
  { label: "เงินสด", percent: 35 },
  { label: "หุ้นไทย", percent: 20 },
  { label: "หุ้นต่างประเทศ", percent: 20 },
  { label: "หุ้นกู้ที่มีอนุพันธ์แฝง", percent: 10 },
  { label: "กองทุนรวม", percent: 8 },
  { label: "ตราสารหนี้", percent: 6 },
  { label: "อนุพันธ์", percent: 3 },
  { label: "ตราสารหนี้ต่างประเทศ", percent: 1 },
];

/** Placeholder ratio the UI uses today (`LIABILITIES_MULTIPLIER`) — fictional. */
const LIABILITIES_RATIO = 0.0197;

const ACCOUNT_STATUS: Record<Client["status"], Up<"AccountStatus">> = {
  success: "ACTIVE",
  error: "RESTRICTED",
  hold: "ON_HOLD",
  processing: "PENDING",
};

/** Suitability level per bucket (the real scale is Q-CL-02). */
const RISK_PROFILE: Record<Client["riskProfile"], Up<"RiskProfile">> = {
  Conservative: { level: 2, name: "Moderately Low" },
  Moderate: { level: 3, name: "Moderately High" },
  Aggressive: { level: 4, name: "High" },
};

const KYC_STATUS: Record<string, Up<"KycStatus">> = {
  success: "APPROVED",
  processing: "IN_REVIEW",
  error: "PENDING_DOCUMENTS",
  hold: "PENDING_DOCUMENTS",
};

const KYC_RISK: Record<string, Up<"KycRiskRating">> = {
  High: "HIGH",
  Medium: "MEDIUM",
  Low: "LOW",
};

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Today's date in Thailand as `YYYY-MM-DD`, shifted by `days`. */
function bangkokDate(days = 0): string {
  return new Date(Date.now() + BANGKOK_OFFSET_MS + days * DAY_MS).toISOString().slice(0, 10);
}

/** Last night's close: midnight in Thailand, in UTC. */
function asOf(): string {
  return new Date(`${bangkokDate()}T00:00:00+07:00`).toISOString();
}

function thb(amount: number): Up<"Money"> {
  return { amount: amount.toFixed(2), currency: "THB" };
}

/** "81,000,000.00" → 81000000 */
function parseAmount(text: string | undefined): number | undefined {
  if (!text) return undefined;
  const value = Number(text.replace(/[^\d.-]/g, ""));
  return Number.isFinite(value) ? value : undefined;
}

function allocation(client: Client): Up<"Allocation"> {
  const own = mockClientDetails[client.id]?.assetSummary?.allocationSlices;
  const mix = own?.length ? own : DEFAULT_MIX;
  return {
    clientId: client.id,
    totalValue: thb(client.aum),
    slices: mix.map((slice) => ({
      assetClass: ASSET_CLASS_BY_LABEL[slice.label] ?? "OTHER",
      marketValue: thb((client.aum * slice.percent) / 100),
      percent: slice.percent,
    })),
    asOf: asOf(),
  };
}

function contact(clientId: string): Up<"ClientContact"> | undefined {
  const profile = getClientProfile(clientId);
  if (!profile) return undefined;
  return {
    primaryAccountNo: profile.accountNo,
    phone: (profile.phone ?? "").replace(/\s+/g, ""),
    email: profile.email ?? null,
    lineId: profile.lineId ?? null,
  };
}

function summary(client: Client, include: ReadonlySet<string>): Up<"ClientSummary"> {
  const profile = getClientProfile(client.id);
  const cash =
    parseAmount(mockClientDetails[client.id]?.assetSummary?.cash) ??
    (client.aum * client.cashIdlePct) / 100;
  const row: Up<"ClientSummary"> = {
    clientId: client.id,
    displayName: client.name,
    displayNameTh: profile?.nameTh ?? null,
    segment: client.tier,
    membershipTier: client.membershipTier.toUpperCase() as Up<"MembershipTier">,
    accountStatus: ACCOUNT_STATUS[client.status],
    riskProfile: RISK_PROFILE[client.riskProfile],
    aum: thb(client.aum),
    cashBalance: thb(cash),
    plYtdPct: client.plYtdPct,
    plYtd: thb((client.aum * client.plYtdPct) / 100),
    totalLiabilities: thb(client.aum * LIABILITIES_RATIO),
    advisoryAccounts: {
      robo: client.advisoryAccounts.robo === "open",
      definit: client.advisoryAccounts.definit === "open",
    },
    kycNextReviewDue: mockKYCData.find((k) => k.clientId === client.id)?.nextReview ?? null,
    lastContactAt: null,
    asOf: asOf(),
  };
  if (include.has("allocation")) row.allocation = allocation(client);
  const found = include.has("contact") ? contact(client.id) : undefined;
  if (found) row.contact = found;
  return row;
}

function includeSet(ctx: MockContext): Set<string> {
  const raw = ctx.query?.include;
  const values = typeof raw === "string" ? raw.split(",").filter(Boolean) : [];
  for (const value of values) {
    if (value !== "allocation" && value !== "contact") {
      throw problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
        errors: [{ field: "include", code: "INVALID_VALUE", message: `unknown include: ${value}` }],
      });
    }
  }
  return new Set(values);
}

// ── One client ──────────────────────────────────────────────────────────────

/**
 * The client behind `{clientId}`, or the contract's error: 403
 * `CLIENT_NOT_IN_BOOK` for another desk's client (they exist, just not for
 * this IC), 404 `CLIENT_NOT_FOUND` for a number nobody has.
 */
function ownClient(ctx: MockContext): Client {
  requireAccessToken(ctx);
  const clientId = ctx.params.clientId ?? "";
  const client = mockClients.find((c) => c.id === clientId);
  if (client) return client;
  if (clientId in OTHER_DESK_CLIENT_NAMES) {
    throw problem(403, "CLIENT_NOT_IN_BOOK", "Client not in your book", ctx.requestId);
  }
  throw problem(404, "CLIENT_NOT_FOUND", "Client not found", ctx.requestId);
}

const MONTH_INDEX: Record<string, string> = {
  Jan: "01",
  Feb: "02",
  Mar: "03",
  Apr: "04",
  May: "05",
  Jun: "06",
  Jul: "07",
  Aug: "08",
  Sep: "09",
  Oct: "10",
  Nov: "11",
  Dec: "12",
};

/** `"12 Mar 1975"` → `"1975-03-12"`; `"Jan 2018"` → `"2018-01-01"` (the fixture keeps no day). */
function isoDay(text: string): string {
  const parts = text.split(" ");
  const [day, mon, year] = parts.length === 2 ? ["1", parts[0], parts[1]] : parts;
  return `${year}-${MONTH_INDEX[mon ?? ""] ?? "01"}-${String(day).padStart(2, "0")}`;
}

/** The fixture's nationality words → ISO 3166-1 alpha-2. */
const NATIONALITY: Record<string, string> = { Thai: "TH" };

/** "Son" / "Daughter" are kept as written, upper-cased — the contract leaves `relation` open. */
function profileOf(client: Client, profile: ClientProfile): Up<"ClientProfile"> {
  const row: Up<"ClientProfile"> = {
    clientId: client.id,
    primaryAccountNo: profile.accountNo,
    nameEn: client.name,
    nameTh: profile.nameTh,
    email: profile.email ?? null,
    lineId: profile.lineId ?? null,
    occupation: profile.occupation ?? null,
    employer: profile.company ?? null,
    relationshipSince: isoDay(profile.relationshipSince),
    referredBy: profile.referredBy ?? null,
    familyMembers: (profile.familyMembers ?? []).map((m) => ({
      relation: m.relation.toUpperCase(),
      name: m.name,
    })),
  };
  if (profile.phone) row.phone = profile.phone.replace(/\s+/g, "");
  if (profile.birthday) row.birthDate = isoDay(profile.birthday);
  if (profile.nationality) {
    row.nationality = NATIONALITY[profile.nationality] ?? profile.nationality;
  }
  if (profile.address) row.address = { formatted: profile.address };
  return row;
}

const FORM_TYPE: Record<ImportantFormId, Up<"FormType">> = {
  wealthDeclaration: "WEALTH_DECLARATION",
  fatcaCrs: "FATCA_CRS",
  w8ben: "W8BEN",
  knowledgeAssessment: "KNOWLEDGE_ASSESSMENT",
  bondKnowledgeTest: "BOND_KNOWLEDGE_TEST",
  suitabilityTest: "SUITABILITY_TEST",
};

const FORM_STATUS: Record<NonNullable<FormStatus>, Up<"FormStatus">> = {
  done: "COMPLETED",
  pending: "PENDING",
  "not-done": "NOT_STARTED",
  oncoming: "DUE_SOON",
};

/**
 * The same six forms for everyone — the UI's own list (`IMPORTANT_FORMS`) is
 * not per client yet. `"24 Jul 2024"` is read as 10:00 in Bangkok.
 */
function forms(): Up<"ImportantForm">[] {
  return IMPORTANT_FORMS.map((form) => ({
    formType: FORM_TYPE[form.id],
    status: form.status ? FORM_STATUS[form.status] : "NOT_STARTED",
    updatedAt: new Date(`${isoDay(form.updatedAt)}T10:00:00+07:00`).toISOString(),
  }));
}

// ── Portfolio and activity (Overview) ───────────────────────────────────────

/** `"฿ 85M"` / `"+฿ 12.4M"` / `"฿ 0"` → baht. */
function parseMillions(text: string): number {
  const value = Number(text.replace(/[^\d.-]/g, "")) * 1_000_000;
  return Number.isFinite(value) ? value : 0;
}

/** The fixture's asset names → an asset class (the fixture keeps none). */
function assetClassOf(name: string): AssetClass {
  if (/cash|money market/i.test(name)) return "CASH";
  if (/structured note/i.test(name)) return "STRUCTURED_PRODUCT";
  if (/fund|etf/i.test(name)) return "MUTUAL_FUND";
  if (/bond/i.test(name)) return "FIXED_INCOME";
  if (/\([A-Z]+\)$/.test(name)) return "GLOBAL_EQUITY";
  if (/PCL$/.test(name)) return "THAI_EQUITY";
  return "OTHER";
}

/** `"Apple Inc (AAPL)"` → `AAPL`; otherwise a code made from the name. */
function symbolOf(name: string): string {
  const ticker = /\(([A-Z]+)\)$/.exec(name);
  if (ticker) return ticker[1]!;
  return name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Sub-accounts by asset class: account type, display name, account-number suffix. */
const ACCOUNT_OF: Record<
  AssetClass,
  { type: Up<"Account">["accountType"]; name: string; suffix: string }
> = {
  CASH: { type: "CASH_BALANCE", name: "Cash Balance a/c", suffix: "21" },
  THAI_EQUITY: { type: "CASH", name: "Cash a/c", suffix: "22" },
  GLOBAL_EQUITY: { type: "GLOBAL_EQUITY", name: "Global a/c", suffix: "23" },
  MUTUAL_FUND: { type: "MUTUAL_FUND", name: "Mutual Fund a/c", suffix: "24" },
  FIXED_INCOME: { type: "BOND", name: "Fixed Income a/c", suffix: "25" },
  GLOBAL_BOND: { type: "BOND", name: "Fixed Income a/c", suffix: "25" },
  STRUCTURED_PRODUCT: { type: "STRUCTURED_PRODUCT", name: "Structured Product a/c", suffix: "26" },
  DERIVATIVES: { type: "DERIVATIVES", name: "Derivative a/c", suffix: "27" },
  OTHER: { type: "CASH", name: "Cash a/c", suffix: "22" },
};

/** Fictional terms so the position summaries have something to show. */
const USD_THB = 35.5;
const FUND_NAV = 12.5;
const THAI_PRICE = 34.25;
const GLOBAL_PRICE_USD = 185;
const BOND_PAR = 1000;
const BOND_COUPON_PCT = 2.65;
const BOND_YTM_PCT = 2.4;

/** `"Thai Gov Bond 2028"` → `"2028-06-30"`; no year in the name → 2029. */
const maturityOf = (name: string) => `${/(20\d\d)/.exec(name)?.[1] ?? "2029"}-06-30`;

/**
 * The client's positions — the Top Holdings of `client-details.json` (the only
 * per-client positions in the fixtures), each in the sub-account of its asset
 * class. Quantities and terms are made up from fixed fictional prices.
 */
function holdings(client: Client): Up<"Holding">[] {
  return (mockClientDetails[client.id]?.topHoldings ?? []).map((row, i) => {
    const assetClass = assetClassOf(row.asset);
    const value = parseMillions(row.value);
    const holding: Up<"Holding"> = {
      holdingId: `h-${client.id}-${i + 1}`,
      accountNo: `${client.id}${ACCOUNT_OF[assetClass].suffix}`,
      assetClass,
      symbol: symbolOf(row.asset),
      name: row.asset,
      quantity: "1",
      marketValue: thb(value),
      unrealizedPl: thb(parseMillions(row.pnl)),
      unrealizedPlPct: Number(row.pnlPct.replace(/[^\d.-]/g, "")),
      isCollateral: false,
    };
    const units = (price: number) => String(Math.max(1, Math.round(value / price)));
    switch (assetClass) {
      case "CASH":
        holding.quantity = value.toFixed(2);
        break;
      case "THAI_EQUITY":
        holding.quantity = units(THAI_PRICE);
        break;
      case "GLOBAL_EQUITY":
        holding.quantity = units(GLOBAL_PRICE_USD * USD_THB);
        holding.fx = { currency: "USD", rate: String(USD_THB) };
        break;
      case "MUTUAL_FUND":
        holding.quantity = units(FUND_NAV);
        holding.fund = { nav: String(FUND_NAV), navDate: bangkokDate(-1) };
        break;
      case "FIXED_INCOME":
      case "GLOBAL_BOND":
        holding.quantity = units(BOND_PAR);
        holding.bond = {
          parValuePerUnit: String(BOND_PAR),
          couponRatePct: BOND_COUPON_PCT,
          maturityDate: maturityOf(row.asset),
          ytmPct: BOND_YTM_PCT,
          accruedInterest: thb(0),
        };
        break;
      default:
        holding.quantity = units(10);
    }
    return holding;
  });
}

/** One sub-account per asset class the client holds, in the order first held. */
function accounts(client: Client): Up<"Account">[] {
  const byNo = new Map<string, Up<"Account">>();
  for (const h of holdings(client)) {
    const meta = ACCOUNT_OF[h.assetClass];
    const account = byNo.get(h.accountNo) ?? {
      accountNo: h.accountNo,
      accountType: meta.type,
      name: meta.name,
      marketValue: thb(0),
    };
    account.marketValue = thb(Number(account.marketValue.amount) + Number(h.marketValue.amount));
    if (h.bond) account.averageYieldPct = BOND_YTM_PCT;
    byNo.set(h.accountNo, account);
  }
  return [...byNo.values()];
}

/** The UI's liabilities template (`getLiabilitiesDetail`) scaled to the client's total. */
const LIABILITY_CATEGORY: Record<string, Up<"Liabilities">["categories"][number]["category"]> = {
  debt: "DEBT",
  payable: "PAYABLE",
  receivable: "RECEIVABLE",
  short: "SHORT_SELL",
};

function liabilities(client: Client): Up<"Liabilities"> {
  const total = Math.round(client.aum * LIABILITIES_RATIO * 100) / 100;
  const template = getLiabilitiesDetail(String(total), "");
  const plain = (text: string) => Number(text.replace(/,/g, ""));
  return {
    clientId: client.id,
    total: thb(total),
    categories: template.categories.map((c) => ({
      category: LIABILITY_CATEGORY[c.id] ?? "DEBT",
      amount: thb(plain(c.amount)),
      items: c.subItems.map((item) => ({
        description: item.label,
        amount: thb(plain(item.amount)),
      })),
    })),
    asOf: asOf(),
  };
}

/** Every product held across the book, largest first, with its holders. */
function productHoldings(assetClass: AssetClass): Up<"ProductHolding">[] {
  const bySymbol = new Map<string, Up<"ProductHolding">>();
  for (const client of mockClients) {
    for (const h of holdings(client)) {
      if (h.assetClass !== assetClass) continue;
      const row = bySymbol.get(h.symbol) ?? {
        symbol: h.symbol,
        name: h.name,
        assetClass,
        clientCount: 0,
        totalMarketValue: thb(0),
        holders: [],
      };
      const value = Number(h.marketValue.amount);
      row.clientCount += 1;
      row.totalMarketValue = thb(Number(row.totalMarketValue.amount) + value);
      row.holders.push({
        clientId: client.id,
        marketValue: h.marketValue,
        portfolioPct: Math.round((value / client.aum) * 10_000) / 100,
      });
      bySymbol.set(h.symbol, row);
    }
  }
  return [...bySymbol.values()].sort(
    (a, b) => Number(b.totalMarketValue.amount) - Number(a.totalMarketValue.amount),
  );
}

function portfolioSummary(client: Client): Up<"PortfolioSummary"> {
  const own = mockClientDetails[client.id]?.assetSummary;
  const net = parseAmount(own?.netValue) ?? client.aum;
  const change = parseAmount(own?.changeAmount);
  const line = parseAmount(own?.lineAvailable);
  const row: Up<"PortfolioSummary"> = {
    clientId: client.id,
    netAssetValue: thb(net),
    cashBalance: thb(parseAmount(own?.cash) ?? (client.aum * client.cashIdlePct) / 100),
    totalLiabilities: thb(client.aum * LIABILITIES_RATIO),
    asOf: asOf(),
  };
  if (change !== undefined && own) {
    const pct = Number(own.changePercent);
    row.change = { amount: thb(change), percent: own.changePositive ? pct : -pct };
  }
  if (line !== undefined) row.availableCreditLine = thb(line);
  return row;
}

const MONTH_DAY = /^([A-Z][a-z]{2}) (\d{1,2})$/;

/** Activity titles → the contract's types (the fixture only has a dot colour). */
function activityType(title: string): Up<"ClientActivityType"> {
  if (/kyc/i.test(title)) return "KYC_REMINDER";
  if (/compliance|alert|no recent contact/i.test(title)) return "COMPLIANCE_ALERT";
  if (/call/i.test(title)) return "CALL";
  if (/meeting|event|discussion/i.test(title)) return "MEETING";
  if (/proposal|pitch/i.test(title)) return "PROPOSAL_SENT";
  if (/rebalanc|commitment|executed/i.test(title)) return "ORDER";
  if (/review/i.test(title)) return "PORTFOLIO_REVIEW";
  return "OTHER";
}

/** `"May 26"` (the fixture keeps no year) → 10:00 Bangkok on that day of 2026. */
function occurredAt(date: string): string {
  const match = MONTH_DAY.exec(date);
  if (!match) return new Date(0).toISOString();
  const day = match[2]!.padStart(2, "0");
  return new Date(`2026-${MONTH_INDEX[match[1]!]}-${day}T10:00:00+07:00`).toISOString();
}

function activities(client: Client): Up<"ClientActivity">[] {
  return (mockClientDetails[client.id]?.recentActivity ?? [])
    .map((row, i) => ({
      activityId: `act-${client.id}-${i + 1}`,
      type: activityType(row.label),
      title: row.label,
      description: row.description || null,
      occurredAt: occurredAt(row.date),
    }))
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
}

const ASSET_CLASSES = new Set<string>(Object.values(ASSET_CLASS_BY_LABEL).concat("OTHER"));

export const clientRoutes: MockRoutes = {
  "GET /clients": (ctx) => {
    requireAccessToken(ctx);
    const include = includeSet(ctx);
    const rows = [...mockClients]
      .sort((a, b) => b.aum - a.aum)
      .map((client) => summary(client, include));
    return ok(cursorPage(rows, ctx.query, ctx.requestId));
  },

  "GET /clients/{clientId}": (ctx) => {
    const client = ownClient(ctx);
    return ok(summary(client, new Set()));
  },

  "GET /clients/{clientId}/profile": (ctx) => {
    const client = ownClient(ctx);
    const profile = getClientProfile(client.id);
    if (!profile) throw problem(404, "NOT_FOUND", "No profile on file", ctx.requestId);
    return ok(profileOf(client, profile));
  },

  /** 404 for a client with no KYC record yet (110008 in the fixtures). */
  "GET /clients/{clientId}/kyc": (ctx) => {
    const client = ownClient(ctx);
    const record = mockKYCData.find((k) => k.clientId === client.id);
    if (!record) throw problem(404, "NOT_FOUND", "No KYC record on file", ctx.requestId);
    const kyc: Up<"Kyc"> = {
      clientId: client.id,
      status: KYC_STATUS[record.kycStatus] ?? "IN_REVIEW",
      riskRating: KYC_RISK[record.riskRating] ?? "MEDIUM",
      nextReviewDue: record.nextReview,
      wealthLevel: null,
      forms: forms(),
    };
    return ok(kyc);
  },

  /** Newest first; `from` inclusive, `to` exclusive (on `startedAt`). */
  "GET /clients/{clientId}/call-logs": (ctx) => {
    const client = ownClient(ctx);
    const from = ctx.query?.from ? String(ctx.query.from) : undefined;
    const to = ctx.query?.to ? String(ctx.query.to) : undefined;
    for (const [field, value] of [
      ["from", from],
      ["to", to],
    ] as const) {
      if (value !== undefined && Number.isNaN(Date.parse(value))) {
        throw problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
          errors: [{ field, code: "INVALID_FORMAT", message: `${field} must be a date-time` }],
        });
      }
    }
    const rows: Up<"CallLog">[] = getCallLogs(client.id)
      .map((call) => ({ ...toCallLog(call), clientId: client.id }))
      .filter((call) => !from || call.startedAt >= new Date(from).toISOString())
      .filter((call) => !to || call.startedAt < new Date(to).toISOString())
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    return ok(cursorPage(rows, ctx.query, ctx.requestId));
  },

  "GET /clients/{clientId}/portfolio-summary": (ctx) => ok(portfolioSummary(ownClient(ctx))),

  "GET /clients/{clientId}/allocation": (ctx) => ok(allocation(ownClient(ctx))),

  "GET /clients/{clientId}/holdings": (ctx) => {
    const client = ownClient(ctx);
    const accountNo = ctx.query?.accountNo ? String(ctx.query.accountNo) : undefined;
    const assetClass = ctx.query?.assetClass ? String(ctx.query.assetClass) : undefined;
    if (assetClass && !ASSET_CLASSES.has(assetClass)) {
      throw problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
        errors: [{ field: "assetClass", code: "INVALID_VALUE", message: "unknown asset class" }],
      });
    }
    const data = holdings(client)
      .filter((h) => !accountNo || h.accountNo === accountNo)
      .filter((h) => !assetClass || h.assetClass === assetClass);
    const list: Up<"HoldingList"> = { data, asOf: asOf() };
    return ok(list);
  },

  "GET /clients/{clientId}/accounts": (ctx) => {
    const list: Up<"AccountList"> = { data: accounts(ownClient(ctx)), asOf: asOf() };
    return ok(list);
  },

  "GET /clients/{clientId}/liabilities": (ctx) => ok(liabilities(ownClient(ctx))),

  "GET /product-holdings": (ctx) => {
    requireAccessToken(ctx);
    const assetClass = ctx.query?.assetClass ? String(ctx.query.assetClass) : "";
    if (!ASSET_CLASSES.has(assetClass)) {
      throw problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
        errors: [{ field: "assetClass", code: "REQUIRED", message: "give a known assetClass" }],
      });
    }
    const rows = productHoldings(assetClass as AssetClass);
    return ok({ ...cursorPage(rows, ctx.query, ctx.requestId), asOf: asOf() });
  },

  "GET /clients/{clientId}/activities": (ctx) => {
    const client = ownClient(ctx);
    const limit = ctx.query?.limit === undefined ? 20 : Number(ctx.query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
        errors: [{ field: "limit", code: "OUT_OF_RANGE", message: "limit must be 1–50" }],
      });
    }
    const list: Up<"ClientActivityList"> = { data: activities(client).slice(0, limit) };
    return ok(list);
  },

  "GET /kyc-reviews/due": (ctx) => {
    requireAccessToken(ctx);
    const within = ctx.query?.dueWithinDays === undefined ? 30 : Number(ctx.query.dueWithinDays);
    if (!Number.isInteger(within) || within < 0 || within > 365) {
      throw problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
        errors: [
          { field: "dueWithinDays", code: "OUT_OF_RANGE", message: "dueWithinDays must be 0–365" },
        ],
      });
    }
    const rows: Up<"KycDueItem">[] = mockKYCData
      .filter((record) => record.daysUntilExpiry <= within)
      .sort((a, b) => a.daysUntilExpiry - b.daysUntilExpiry)
      .map((record) => ({
        clientId: record.clientId,
        status: KYC_STATUS[record.kycStatus] ?? "IN_REVIEW",
        riskRating: KYC_RISK[record.riskRating] ?? "MEDIUM",
        nextReviewDue: record.nextReview,
      }));
    return ok(cursorPage(rows, ctx.query, ctx.requestId));
  },
};
