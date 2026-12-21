import { serverEnv } from "@/server/env";
import { bffRoute, noContent } from "@/server/bff/handler";
import { BffError } from "@/server/bff/problem";
import { parseEnvelope, verifyWebhookSignature, webhookInbox } from "@/server/events/webhook";

/**
 * Backend → BFF events (conventions §12, upstream `webhooks:`). Not a browser
 * call: no session and no Origin check — the HMAC signature is the check.
 *
 * 204 accepted (also for a duplicate) · 400 bad payload (backend: don't retry)
 * · 401 bad signature · 5xx retry with backoff.
 */
export const POST = bffRoute(
  async ({ request }) => {
    // The signature covers the exact bytes: read the raw text before parsing.
    const raw = await request.text();
    const valid = verifyWebhookSignature(
      request.headers.get("x-webhook-signature"),
      raw,
      serverEnv().webhookSecrets,
    );
    if (!valid) {
      throw new BffError(401, "WEBHOOK_SIGNATURE_INVALID", "Invalid signature", {
        detail: "Signature missing, wrong, or older than 5 minutes.",
      });
    }
    const envelope = parseEnvelope(raw);
    if (!envelope) {
      throw new BffError(400, "VALIDATION_FAILED", "Validation failed", {
        detail: "The body is not a valid event envelope.",
      });
    }
    webhookInbox().receive(envelope);
    return noContent();
  },
  { auth: false, originCheck: false },
);
