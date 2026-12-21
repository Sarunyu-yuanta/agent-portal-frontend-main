/**
 * Client shapes — what the API must return for the IC's book of clients.
 *
 * Written by hand on purpose: these are the contract, and the mock JSON in
 * `src/mocks` is checked against them (not the other way round).
 */

import type { MembershipTier } from "@/components/ui/tier-badge";
import type { AssetAllocationSlice, AssetHeroSummary } from "./portfolio";

/** Wealth band the bank files the client under. */
export type ClientTier = "HNW" | "UHNW";

/** Account standing, shown as a status dot. */
export type ClientStatus = "success" | "error" | "hold" | "processing";

export type RiskProfile = "Conservative" | "Moderate" | "Aggressive";

export type AdvisoryAccountStatus = "open" | "none";

/** A row in the IC's client list. */
export type Client = {
  id: string;
  name: string;
  tier: ClientTier;
  membershipTier: MembershipTier;
  /** Assets under management, THB. */
  aum: number;
  /** Share of the portfolio sitting in cash, 0–100. */
  cashIdlePct: number;
  /** Year-to-date P/L, percent. */
  plYtdPct: number;
  /** Engagement score from the AI model, 0–100. */
  aiScore: number;
  status: ClientStatus;
  /**
   * Relative label of the last contact ("2 days ago"). Kept although the UI
   * derives it from call logs today — see docs/phase-scope.md before removing.
   */
  lastContact: string;
  riskProfile: RiskProfile;
  advisoryAccounts: {
    robo: AdvisoryAccountStatus;
    definit: AdvisoryAccountStatus;
  };
  /**
   * The date KYC must be renewed by (ISO day) — what every KYC countdown and
   * alert reads. `null`: no KYC record, or no review due within the list's
   * window. Absent in the raw fixture (`clients.json`); the clients endpoint fills it.
   */
  kycNextReview?: string | null;
  /** How to reach the client; `null` when none is on file. Filled like {@link kycNextReview}. */
  contact?: ClientContact | null;
};

/** The contact that comes with the client list — enough for the contact pills and panels. */
export type ClientContact = {
  accountNo: string;
  /** As printed: `"+66 00 000 0002"`. */
  phone: string | null;
  email: string | null;
  lineId: string | null;
};

// ── Client detail (Client 360) ───────────────────────────────────────────────

export type ClientAssetSummary = AssetHeroSummary & {
  allocationSlices?: AssetAllocationSlice[];
};

/** One slice of the allocation donut. `fill` is the chart colour. */
export type AllocationDatum = { name: string; value: number; fill: string };

export type AllocationKpi = {
  label: string;
  value: string;
  ytd: string;
  ytdPositive: boolean;
  warning?: string;
};

export type ClientHolding = {
  asset: string;
  value: string;
  pnl: string;
  pnlPct: string;
  positive: boolean;
  pct: string;
};

export type ClientTask = { id: string; done: boolean; task: string; urgent: boolean };

export type ClientActivity = {
  label: string;
  description: string;
  date: string;
  dotColor: string;
};

export type AiPriorityAlert = {
  title: string;
  message: string;
  primaryAction: string;
  secondaryAction: string;
};

export type AiRiskAlert = { title: string; message: string; action: string };

/** Per-client detail record behind the Client 360 profile. */
export type ClientDetail = {
  assetSummary?: ClientAssetSummary;
  allocationData: AllocationDatum[];
  allocationBreakdown: AllocationKpi[];
  topHoldings: ClientHolding[];
  behavioralProfile: { label: string; value: string }[];
  tasks: ClientTask[];
  recentActivity: ClientActivity[];
  aiHighPriority: AiPriorityAlert | null;
  aiRiskAlert: AiRiskAlert | null;
};

// ── Client profile (KYC tab, order forms) ───────────────────────────────────

export type ClientProfile = {
  /**
   * The trading account the client books orders under.
   *
   * Not the client id: one client can hold more than one account, and the
   * booking modal prints the account the order is actually placed on. Mocked
   * here as the client id plus a two-digit account suffix, which is the shape
   * the real numbers take.
   */
  accountNo: string;
  /** The client's name in Thai — what Order Management prints as "Full Name (TH)". */
  nameTh: string;
  /** `null` below: not on file (the contract leaves these optional). */
  phone: string | null;
  email: string | null;
  lineId?: string;
  /** `"12 Mar 1975"`. */
  birthday: string | null;
  age: number | null;
  nationality: string | null;
  address: string | null;
  occupation: string | null;
  company: string | null;
  /** The investment risk profile's label (`"Moderate"`); `null` without a KYC record. */
  riskProfile: string | null;
  /** `"Jan 2018"`. */
  relationshipSince: string;
  referredBy?: string;
  familyMembers?: { relation: string; name: string }[];
};

/** The account number and Thai name printed on order documents. */
export type AccountIdentity = { accountNo: string; nameTh: string };
