/**
 * Client-domain reads: the IC's book, per-client profile and history, and the
 * holdings behind the asset views. See docs/api-by-page.md for the target
 * endpoints and their refresh tiers.
 */

import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { apiFetch } from "@/lib/api/http";
import type {
  AccountIdentity,
  Client,
  ClientContact,
  ClientStatus,
  RiskProfile,
} from "@/types/client";
import { mockClientDetails, mockClients, mockKYCData } from "@/mocks/mock-data";
import { getAccountIdentities, getClientProfile } from "@/mocks/client-profiles";
import { displayPhone } from "./client-kyc.api";

// ── GET /clients (BFF `ClientList`) ─────────────────────────────────────────

const clientListItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  segment: z.enum(["HNW", "UHNW"]),
  membershipTier: z.enum([
    "MEMBER",
    "BRONZE",
    "SILVER",
    "GOLD",
    "PLATINUM",
    "ELITE",
    "PRESTIGE",
    "SIGNATURE",
  ]),
  accountStatus: z.enum(["ACTIVE", "RESTRICTED", "ON_HOLD", "PENDING"]),
  riskProfile: z.enum(["CONSERVATIVE", "MODERATE", "AGGRESSIVE"]),
  aumThb: z.number(),
  cashIdlePct: z.number(),
  plYtdPct: z.number(),
  advisoryAccounts: z
    .object({ robo: z.boolean().optional(), definit: z.boolean().optional() })
    .optional(),
  kycNextReviewDue: z.string().nullish(),
  accountNo: z.string(),
  phone: z.string(),
  email: z.string().nullish(),
  lineId: z.string().nullish(),
});

const clientListSchema = z.object({ data: z.array(clientListItemSchema) });

const STATUS: Record<z.infer<typeof clientListItemSchema>["accountStatus"], ClientStatus> = {
  ACTIVE: "success",
  RESTRICTED: "error",
  ON_HOLD: "hold",
  PENDING: "processing",
};

const RISK: Record<z.infer<typeof clientListItemSchema>["riskProfile"], RiskProfile> = {
  CONSERVATIVE: "Conservative",
  MODERATE: "Moderate",
  AGGRESSIVE: "Aggressive",
};

/** No channel and no account on the row: nothing on file (the contract sends `""` / `null`). */
function toContact(row: z.infer<typeof clientListItemSchema>): ClientContact | null {
  if (!row.accountNo && !row.phone && !row.email && !row.lineId) return null;
  return {
    accountNo: row.accountNo,
    phone: row.phone ? displayPhone(row.phone) : null,
    email: row.email ?? null,
    lineId: row.lineId ?? null,
  };
}

function toClient(row: z.infer<typeof clientListItemSchema>): Client {
  return {
    id: row.id,
    name: row.name,
    tier: row.segment,
    membershipTier: row.membershipTier.toLowerCase() as Client["membershipTier"],
    aum: row.aumThb,
    cashIdlePct: row.cashIdlePct,
    plYtdPct: row.plYtdPct,
    // Not in the contract: only the Nine Box reads it, and that view stays on
    // mock until its own endpoint exists (Phase B, Insights).
    aiScore: 0,
    status: STATUS[row.accountStatus],
    // The UI derives "last contact" from call logs, not from this label.
    lastContact: "",
    riskProfile: RISK[row.riskProfile],
    advisoryAccounts: {
      robo: row.advisoryAccounts?.robo ? "open" : "none",
      definit: row.advisoryAccounts?.definit ? "open" : "none",
    },
    kycNextReview: row.kycNextReviewDue ?? null,
    contact: toContact(row),
  };
}

/**
 * Mock mode: the fixture rows with what the list carries in http mode — the
 * KYC renewal date (`kyc-data.json`) and the contact (`client-profiles`).
 * Built once, so every read hands back the same objects.
 */
const MOCK_CLIENTS: Client[] = mockClients.map((client) => {
  const profile = getClientProfile(client.id);
  return {
    ...client,
    kycNextReview: mockKYCData.find((k) => k.clientId === client.id)?.nextReview ?? null,
    contact: profile
      ? {
          accountNo: profile.accountNo,
          phone: profile.phone,
          email: profile.email,
          lineId: profile.lineId ?? null,
        }
      : null,
  };
});

/** The IC's client list. The BFF walks the upstream cursors, so this is the whole book. */
export const clientsEndpoint = defineEndpoint("clients", {
  mock: () => MOCK_CLIENTS,
  http: async (signal) => {
    const { data } = await apiFetch("/clients", { schema: clientListSchema, signal });
    return data.map(toClient);
  },
});

/** Client 360 detail records, keyed by client id. */
export const clientDetailsEndpoint = defineEndpoint("client-details", {
  mock: () => mockClientDetails,
});

/** KYC record for every client of the IC. */
export const kycRecordsEndpoint = defineEndpoint("kyc-records", {
  mock: () => mockKYCData,
});

const identityListSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      nameTh: z.string().nullish(),
      accountNo: z.string(),
    }),
  ),
});

/**
 * Account number and Thai name for every client whose bookings this IC can
 * see — including other desks' clients that share a basket.
 */
export const accountIdentitiesEndpoint = defineEndpoint("account-identities", {
  mock: () => getAccountIdentities(),
  // The IC's own book, from the client list (`accountNo`, `nameTh`). Another
  // desk's client sharing a basket is not in it and reads "—" (decision log
  // 2026-12-21); the rows that show one carry their own `clientName`.
  http: async (signal): Promise<Record<string, AccountIdentity>> => {
    const { data } = await apiFetch("/clients", { schema: identityListSchema, signal });
    return Object.fromEntries(
      data.map((row) => [
        row.id,
        { accountNo: row.accountNo || "—", nameTh: row.nameTh ?? row.name },
      ]),
    );
  },
});

// The Overview tab is wired to the BFF — see the module.
export { clientOverviewEndpoint, type ClientOverview } from "./client-overview.api";

// The KYC tab and the Call Log are wired to the BFF — see the module.
export { clientCallLogsEndpoint, clientKycEndpoint, type ClientKyc } from "./client-kyc.api";

// The Assets view and the Product tab drawer are wired to the BFF — see the module.
export {
  assetClassProductsEndpoint,
  assetItemKey,
  clientAssetsEndpoint,
  type AssetViewMode,
  type ClientAssets,
} from "./client-assets.api";
