/**
 * Order Management's writes, against the BFF — http mode only.
 *
 * `store/orders-context` calls these from its mutators when the order endpoints
 * are http, and keeps its in-memory store (and the timers standing in for the
 * back office) for mock mode. Each returns the app's own types, so a mutator's
 * signature — and every call site — is the same in both modes.
 *
 * The back office's answers (an order picked up, accepted; a client finishing a
 * form) arrive as webhooks → SSE → refetch (`lib/api/live-events`), not here.
 */

import { z } from "zod";
import { apiFetch } from "@/lib/api/http";
import {
  bookingSchema,
  evidenceSchema,
  orderSchema,
  proposalListSchema,
  requestSchema,
  toBooking,
  toProposalLog,
  toRequest,
  toSubmission,
} from "@/features/orders/api/order-book.api";
import type {
  Booking,
  OrderEvidence,
  OrderSubmission,
  ProposalChannel,
  ProposalLog,
  RequirementKey,
  RequirementRequest,
} from "@/types/order";

/** One key per user action: a retry of the same request must not book twice. */
const idempotent = () => ({ "Idempotency-Key": crypto.randomUUID() });

const upper = <T extends string>(value: T) => value.toUpperCase() as Uppercase<T>;

const API_REQUIREMENT: Partial<Record<RequirementKey, string>> = {
  wealth: "WEALTH",
  acknowledge: "ACKNOWLEDGE",
  "risk-profile": "RISK_PROFILE",
};

/** Attaches the proof first: a booking names its evidence by id. */
async function uploadEvidence(clientId: string, evidence: OrderEvidence): Promise<string> {
  const form = new FormData();
  form.set("clientId", clientId);
  form.set("channel", upper(evidence.channel));
  if (evidence.source === "call-log") {
    if (!evidence.callLog) throw new Error("Call-log evidence without a call");
    form.set("callId", evidence.callLog.id);
  } else {
    if (!evidence.file) throw new Error("File evidence without the file");
    form.set("file", evidence.file, evidence.fileName ?? evidence.file.name);
  }
  if (evidence.note) form.set("note", evidence.note);
  const created = await apiFetch("/order-evidence", {
    method: "POST",
    body: form,
    schema: evidenceSchema,
    headers: idempotent(),
  });
  return created.id;
}

const createBookingResult = z.object({
  booking: bookingSchema,
  order: orderSchema.nullable(),
});

export async function placeOrderHttp(draft: {
  productId: string;
  clientId: string;
  amount: number;
  evidence?: OrderEvidence;
}): Promise<{ booking: Booking; submission: OrderSubmission | null }> {
  if (!draft.evidence) throw new Error("A booking needs evidence of the client's instruction.");
  const evidenceId = await uploadEvidence(draft.clientId, draft.evidence);
  const created = await apiFetch("/bookings", {
    method: "POST",
    body: {
      productId: draft.productId,
      clientId: draft.clientId,
      amount: draft.amount,
      evidenceId,
    },
    schema: createBookingResult,
    headers: idempotent(),
  });
  return {
    booking: toBooking(created.booking),
    submission: created.order ? toSubmission(created.order, draft.productId) : null,
  };
}

export async function cancelBookingHttp(bookingId: string): Promise<Booking> {
  const booking = await apiFetch(`/bookings/${encodeURIComponent(bookingId)}/cancellation`, {
    method: "POST",
    schema: bookingSchema,
    headers: idempotent(),
  });
  return toBooking(booking);
}

export async function sendRequirementRequestHttp(input: {
  clientId: string;
  productId: string;
  keys: RequirementKey[];
}): Promise<RequirementRequest> {
  const keys = input.keys.map((k) => API_REQUIREMENT[k]).filter((k) => k !== undefined);
  const request = await apiFetch("/requirement-requests", {
    method: "POST",
    body: { clientId: input.clientId, productId: input.productId, keys },
    schema: requestSchema,
    headers: idempotent(),
  });
  return toRequest(request);
}

export async function sendProposalHttp(input: {
  productId: string;
  clientIds: string[];
  channels: ProposalChannel[];
}): Promise<ProposalLog[]> {
  const list = await apiFetch("/proposals", {
    method: "POST",
    body: {
      productId: input.productId,
      clientIds: input.clientIds,
      channels: input.channels.map(upper),
    },
    schema: proposalListSchema,
    headers: idempotent(),
  });
  return list.data.map((p) => toProposalLog(p, input.productId));
}
