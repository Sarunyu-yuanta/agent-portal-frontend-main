import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Up } from "@/server/contract";
import { eventBus, type PortalEvent } from "./bus";

/** Signatures older (or newer) than this are refused — replay protection (conventions §12). */
export const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;
/** How long an `eventId` is remembered for de-duplication (contract: ≥ 24 h). */
export const DEDUPE_TTL_MS = 24 * 60 * 60_000;

/**
 * The envelope every webhook shares. The generated type closes `data` (the
 * base schema has no properties; each event schema narrows it), so it is
 * reopened here and read field by field in {@link toPortalEvent}.
 */
export type WebhookEnvelope = Omit<Up<"EventEnvelope">, "data"> & {
  data: Record<string, unknown>;
};

const EVENT_TYPES = new Set<string>([
  "booking.created",
  "booking.cancelled",
  "order.status_changed",
  "requirement.completed",
  "transaction.status_changed",
  "order_book.updated",
]);

const RESOURCE_TYPES = new Set<string>([
  "BOOKING",
  "ORDER",
  "REQUIREMENT_REQUEST",
  "CLIENT_READINESS",
  "TRANSACTION",
  "ORDER_BOOK",
]);

/** `t=<unix>,v1=<hex>` → HMAC-SHA256(secret, "<t>.<raw body>") */
export function signWebhook(secret: string, rawBody: string, timestamp: number): string {
  const digest = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

/**
 * Checks `X-Webhook-Signature` against every configured secret (two during a
 * rotation). Constant-time compare; refuses stale timestamps.
 */
export function verifyWebhookSignature(
  header: string | null,
  rawBody: string,
  secrets: readonly string[],
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  if (!header || secrets.length === 0) return false;
  const parts = new Map<string, string[]>();
  for (const piece of header.split(",")) {
    const [key, value] = piece.trim().split("=");
    if (!key || !value) continue;
    parts.set(key, [...(parts.get(key) ?? []), value]);
  }
  const timestamp = Number(parts.get("t")?.[0]);
  if (!Number.isInteger(timestamp)) return false;
  if (Math.abs(nowSeconds - timestamp) > SIGNATURE_TOLERANCE_SECONDS) return false;

  const given = (parts.get("v1") ?? [])
    .filter((hex) => /^[0-9a-f]{64}$/i.test(hex))
    .map((hex) => Buffer.from(hex, "hex"));
  return secrets.some((secret) => {
    const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest();
    return given.some((candidate) => timingSafeEqual(candidate, expected));
  });
}

/** Structural check of the envelope (the per-type `data` is the backend's business). */
export function parseEnvelope(rawBody: string): WebhookEnvelope | undefined {
  let value: unknown;
  try {
    value = JSON.parse(rawBody);
  } catch (_error) {
    return undefined;
  }
  if (typeof value !== "object" || value === null) return undefined;
  const v = value as Partial<WebhookEnvelope>;
  const resource = v.resource as Partial<WebhookEnvelope["resource"]> | undefined;
  const valid =
    typeof v.eventId === "string" &&
    v.eventId.length > 0 &&
    typeof v.type === "string" &&
    EVENT_TYPES.has(v.type) &&
    typeof v.occurredAt === "string" &&
    !Number.isNaN(Date.parse(v.occurredAt)) &&
    (v.icId === null || typeof v.icId === "string") &&
    typeof resource === "object" &&
    resource !== null &&
    typeof resource.type === "string" &&
    RESOURCE_TYPES.has(resource.type) &&
    typeof resource.id === "string" &&
    Number.isInteger(resource.version) &&
    typeof v.data === "object" &&
    v.data !== null;
  return valid ? (v as WebhookEnvelope) : undefined;
}

const str = (value: unknown) => (typeof value === "string" ? value : null);

/** Envelope → the thin `PortalEvent` browsers get (ids to invalidate, never the data itself). */
export function toPortalEvent(envelope: WebhookEnvelope): PortalEvent {
  const data = envelope.data as Record<string, unknown>;
  const request = (data.request ?? {}) as Record<string, unknown>;
  const asset = str(data.asset);
  return {
    id: envelope.eventId,
    type: envelope.type as PortalEvent["type"],
    occurredAt: envelope.occurredAt,
    productId: str(data.productId) ?? str(request.productId),
    clientId: str(data.clientId) ?? str(request.clientId),
    asset: asset === "STOCK" || asset === "TFEX" || asset === "MUTUAL_FUND" ? asset : null,
  };
}

export type WebhookOutcome = "published" | "duplicate" | "stale";

/**
 * Delivery is at-least-once and unordered (conventions §12):
 * - a repeated `eventId` is acknowledged and dropped;
 * - an event older than the version already seen for its resource is dropped.
 */
export class WebhookInbox {
  private readonly seen = new Map<string, number>();
  private readonly versions = new Map<string, number>();

  receive(envelope: WebhookEnvelope, now = Date.now()): WebhookOutcome {
    this.forgetOld(now);
    if (this.seen.has(envelope.eventId)) return "duplicate";
    this.seen.set(envelope.eventId, now);

    const key = `${envelope.resource.type}:${envelope.resource.id}`;
    const held = this.versions.get(key);
    if (held !== undefined && envelope.resource.version < held) return "stale";
    this.versions.set(key, envelope.resource.version);

    eventBus().publish({ event: toPortalEvent(envelope), icId: envelope.icId, receivedAt: now });
    return "published";
  }

  private forgetOld(now: number) {
    if (this.seen.size < 1_000) return;
    for (const [id, at] of this.seen) if (now - at > DEDUPE_TTL_MS) this.seen.delete(id);
  }
}

const globalInbox = globalThis as typeof globalThis & { __icWebhookInbox?: WebhookInbox };
let inbox: WebhookInbox = (globalInbox.__icWebhookInbox ??= new WebhookInbox());

export function webhookInbox(): WebhookInbox {
  return inbox;
}

/** Tests only. */
export function resetWebhookInboxForTests() {
  inbox = globalInbox.__icWebhookInbox = new WebhookInbox();
}
