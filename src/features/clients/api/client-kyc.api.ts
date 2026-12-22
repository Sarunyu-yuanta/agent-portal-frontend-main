/**
 * Full Profile → KYC tab and Call Log — `GET /clients/{id}/kyc` and
 * `GET /clients/{id}/call-logs` in http mode, the client fixtures in mock mode.
 *
 * The screens keep the shapes they had (`ClientProfile`, `CallLogEntry`): the
 * dates come back as ISO and are written the way the fixtures write them —
 * `"12 Mar 1975"`, `"Jan 2018"`, `"14 Jul 2026"` + `"10:30"` (Bangkok).
 */

import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { apiFetch } from "@/lib/api/http";
import { mockKYCData } from "@/mocks/mock-data";
import { getClientProfile } from "@/mocks/client-profiles";
import { getCallLogs } from "@/mocks/call-log-data";
import {
  IMPORTANT_FORMS,
  type FormStatus,
  type ImportantForm,
  type ImportantFormId,
} from "@/features/client-profile/lib/client-detail-data";
import type { ClientProfile } from "@/types/client";
import type { CallLogEntry } from "@/types/call-log";

const BANGKOK = "Asia/Bangkok";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * An instant's calendar parts in Bangkok. The month word comes from `MONTHS`,
 * not `Intl`: newer ICU writes September "Sept" in en-GB, the fixtures "Sep".
 */
function bangkokParts(iso: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: BANGKOK,
    day: "numeric",
    month: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return {
    day: Number(get("day")),
    month: MONTHS[Number(get("month")) - 1] ?? "",
    year: get("year"),
    time: `${get("hour")}:${get("minute")}`,
  };
}

/** `"14 Jul 2026"` (Bangkok). */
function dayText(iso: string): string {
  const { day, month, year } = bangkokParts(iso);
  return `${day} ${month} ${year}`;
}

/** `"Jan 2018"` (Bangkok). */
function monthText(iso: string): string {
  const { month, year } = bangkokParts(iso);
  return `${month} ${year}`;
}

/** An ISO instant as the Call Log writes it: `"14 Jul 2026"`, `"10:30"` (Bangkok). */
export function callLogParts(iso: string): { date: string; time: string } {
  return { date: dayText(iso), time: bangkokParts(iso).time };
}

// ── KYC tab ─────────────────────────────────────────────────────────────────

const kycStatusSchema = z.enum([
  "APPROVED",
  "IN_REVIEW",
  "PENDING_DOCUMENTS",
  "REJECTED",
  "EXPIRED",
]);

const kycViewSchema = z.object({
  profile: z.object({
    accountNo: z.string(),
    nameEn: z.string(),
    nameTh: z.string(),
    phone: z.string().optional(),
    email: z.string().nullish(),
    lineId: z.string().nullish(),
    birthDate: z.string().optional(),
    nationality: z.string().optional(),
    address: z.string().optional(),
    occupation: z.string().nullish(),
    employer: z.string().nullish(),
    relationshipSince: z.string(),
    referredBy: z.string().nullish(),
    familyMembers: z.array(z.object({ relation: z.string(), name: z.string() })).optional(),
  }),
  kyc: z
    .object({
      status: kycStatusSchema,
      riskRating: z.enum(["LOW", "MEDIUM", "HIGH"]),
      riskProfile: z.enum(["CONSERVATIVE", "MODERATE", "AGGRESSIVE"]),
      lastReviewedOn: z.string().optional(),
      nextReviewDue: z.string(),
      wealthLevel: z.string().nullish(),
    })
    .optional(),
  forms: z.array(
    z.object({
      formType: z.enum([
        "WEALTH_DECLARATION",
        "FATCA_CRS",
        "W8BEN",
        "KNOWLEDGE_ASSESSMENT",
        "BOND_KNOWLEDGE_TEST",
        "SUITABILITY_TEST",
      ]),
      status: z.enum(["COMPLETED", "PENDING", "NOT_STARTED", "DUE_SOON", "EXPIRED"]),
      updatedAt: z.string().optional(),
    }),
  ),
});

type KycViewWire = z.infer<typeof kycViewSchema>;

/** What the KYC tab reads. `profile` is `undefined` when none is on file. */
export type ClientKyc = {
  profile: ClientProfile | undefined;
  /** The KYC record's `nextReviewDue` (ISO day); `null` with no KYC record. */
  nextReview: string | null;
  forms: ImportantForm[];
};

const FORM_ID: Record<KycViewWire["forms"][number]["formType"], ImportantFormId> = {
  WEALTH_DECLARATION: "wealthDeclaration",
  FATCA_CRS: "fatcaCrs",
  W8BEN: "w8ben",
  KNOWLEDGE_ASSESSMENT: "knowledgeAssessment",
  BOND_KNOWLEDGE_TEST: "bondKnowledgeTest",
  SUITABILITY_TEST: "suitabilityTest",
};

/** `EXPIRED` reads as not done: the client has to fill the form in again (Q-CL-16). */
const FORM_STATUS: Record<KycViewWire["forms"][number]["status"], FormStatus> = {
  COMPLETED: "done",
  PENDING: "pending",
  NOT_STARTED: "not-done",
  DUE_SOON: "oncoming",
  EXPIRED: "not-done",
};

const RISK_LABEL: Record<NonNullable<KycViewWire["kyc"]>["riskProfile"], string> = {
  CONSERVATIVE: "Conservative",
  MODERATE: "Moderate",
  AGGRESSIVE: "Aggressive",
};

/** ISO 3166-1 alpha-2 → the word the tab prints; any other code is shown as sent. */
const NATIONALITY: Record<string, string> = { TH: "Thai" };

/** `+66000000002` → `+66 00 000 0002`; other numbers as sent. */
export function displayPhone(e164: string): string {
  const thai = /^\+66(\d{2})(\d{3})(\d{4})$/.exec(e164);
  return thai ? `+66 ${thai[1]} ${thai[2]} ${thai[3]}` : e164;
}

/** `SPOUSE` → `Spouse` — the relation as the profile writes it. */
const titleCase = (code: string) => code.charAt(0) + code.slice(1).toLowerCase();

/** Whole years from `birthDate` to today in Bangkok. */
function ageOn(birthDate: string, today: string): number {
  const [by, bm, bd] = birthDate.split("-").map(Number) as [number, number, number];
  const [ty, tm, td] = today.split("-").map(Number) as [number, number, number];
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

/** Today's date in Bangkok, `YYYY-MM-DD`. */
function bangkokToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: BANGKOK }).format(new Date());
}

/** A BusinessDate (`YYYY-MM-DD`) read as that calendar day, wherever the browser is. */
const asDay = (date: string) => `${date}T12:00:00+07:00`;

function toProfile(view: KycViewWire): ClientProfile {
  const p = view.profile;
  const profile: ClientProfile = {
    accountNo: p.accountNo,
    nameTh: p.nameTh,
    phone: p.phone ? displayPhone(p.phone) : null,
    email: p.email ?? null,
    birthday: p.birthDate ? dayText(asDay(p.birthDate)) : null,
    age: p.birthDate ? ageOn(p.birthDate, bangkokToday()) : null,
    nationality: p.nationality ? (NATIONALITY[p.nationality] ?? p.nationality) : null,
    address: p.address ?? null,
    occupation: p.occupation ?? null,
    company: p.employer ?? null,
    riskProfile: view.kyc ? RISK_LABEL[view.kyc.riskProfile] : null,
    relationshipSince: monthText(asDay(p.relationshipSince)),
  };
  if (p.lineId) profile.lineId = p.lineId;
  if (p.referredBy) profile.referredBy = p.referredBy;
  if (p.familyMembers?.length) {
    profile.familyMembers = p.familyMembers.map((m) => ({ ...m, relation: titleCase(m.relation) }));
  }
  return profile;
}

function toClientKyc(view: KycViewWire): ClientKyc {
  return {
    profile: toProfile(view),
    nextReview: view.kyc?.nextReviewDue ?? null,
    forms: view.forms.map((form) => ({
      id: FORM_ID[form.formType],
      updatedAt: form.updatedAt ? dayText(form.updatedAt) : "—",
      status: FORM_STATUS[form.status],
    })),
  };
}

/** The KYC tab: profile, the KYC expiry and the important forms. */
export const clientKycEndpoint = defineEndpoint("client-kyc", {
  mock: (clientId: string): ClientKyc => ({
    profile: getClientProfile(clientId),
    nextReview: mockKYCData.find((k) => k.clientId === clientId)?.nextReview ?? null,
    forms: IMPORTANT_FORMS,
  }),
  http: async (signal, clientId: string) =>
    toClientKyc(
      await apiFetch(`/clients/${encodeURIComponent(clientId)}/kyc`, {
        schema: kycViewSchema,
        signal,
      }),
    ),
});

// ── Call Log ────────────────────────────────────────────────────────────────

export const callLogSchema = z.object({
  callId: z.string(),
  startedAt: z.string(),
  durationSeconds: z.number(),
  direction: z.enum(["INBOUND", "OUTBOUND"]),
  summary: z.string().nullish(),
});

const callLogListSchema = z.object({
  data: z.array(callLogSchema),
  page: z.object({ nextCursor: z.string().nullable() }),
});

export function toCallLogEntry(call: z.infer<typeof callLogSchema>): CallLogEntry {
  return {
    id: call.callId,
    ...callLogParts(call.startedAt),
    duration: `${Math.round(call.durationSeconds / 60)} min`,
    direction: call.direction === "INBOUND" ? "inbound" : "outbound",
    summary: call.summary ?? "",
  };
}

/** Guards against a backend that never stops returning `nextCursor`. */
const MAX_PAGES = 20;

/** One client's calls, newest first — every page (the tab and the evidence picker list them all). */
export const clientCallLogsEndpoint = defineEndpoint("client-call-logs", {
  mock: (clientId: string) => getCallLogs(clientId),
  http: async (signal, clientId: string) => {
    const calls: CallLogEntry[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < MAX_PAGES; page++) {
      const result: z.infer<typeof callLogListSchema> = await apiFetch(
        `/clients/${encodeURIComponent(clientId)}/call-logs`,
        { query: { limit: 200, ...(cursor && { cursor }) }, schema: callLogListSchema, signal },
      );
      calls.push(...result.data.map(toCallLogEntry));
      cursor = result.page.nextCursor;
      if (!cursor) break;
    }
    return calls;
  },
});
