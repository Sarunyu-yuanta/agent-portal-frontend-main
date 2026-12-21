#!/usr/bin/env node
/**
 * Sends one signed webhook to the BFF, the way the backend will — for testing
 * `POST /api/v1/webhooks/backend` and the SSE stream before a backend exists.
 *
 *   node scripts/send-webhook.mjs booking.created
 *   node scripts/send-webhook.mjs booking.created --event-id evt_same   # send twice → dedupe
 *   node scripts/send-webhook.mjs order_book.updated --bad-signature      # → 401
 *
 * The body is the example from docs/api/openapi/upstream/webhooks/orders.yaml,
 * with a fresh `eventId` (unless --event-id) and `occurredAt`.
 *
 * Options:
 *   --url <base>        portal origin (default http://localhost:3100)
 *   --secret <secret>   HMAC secret (default: first of $WEBHOOK_SECRETS)
 *   --event-id <id>     fixed eventId
 *   --version <n>       resource.version (default 1)
 *   --bad-signature     sign with a wrong secret
 */

import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { parse as parseYaml } from "yaml";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    url: { type: "string", default: "http://localhost:3100" },
    secret: { type: "string" },
    "event-id": { type: "string" },
    version: { type: "string" },
    "bad-signature": { type: "boolean", default: false },
  },
});

const spec = parseYaml(
  readFileSync(path.join(process.cwd(), "docs/api/openapi/upstream/webhooks/orders.yaml"), "utf8"),
);
const examples = Object.values(spec.requestBodies)
  .map((body) => body.content?.["application/json"]?.example)
  .filter(Boolean);
const types = examples.map((e) => e.type);

const type = positionals[0];
const example = examples.find((e) => e.type === type);
if (!example) {
  console.error(
    `Usage: node scripts/send-webhook.mjs <type> [options]\nTypes: ${types.join(", ")}`,
  );
  process.exit(2);
}

const secret = values.secret ?? process.env.WEBHOOK_SECRETS?.split(",")[0]?.trim();
if (!secret) {
  console.error(
    "No secret: pass --secret or set WEBHOOK_SECRETS (the same value the dev server has).",
  );
  process.exit(2);
}

const envelope = {
  ...example,
  eventId: values["event-id"] ?? `evt_${randomUUID()}`,
  occurredAt: new Date().toISOString(),
  resource: { ...example.resource, version: Number(values.version ?? example.resource.version) },
};
const raw = JSON.stringify(envelope);
const t = Math.floor(Date.now() / 1000);
const key = values["bad-signature"] ? `${secret}-wrong` : secret;
const signature = `t=${t},v1=${createHmac("sha256", key).update(`${t}.${raw}`).digest("hex")}`;

const response = await fetch(new URL("/api/v1/webhooks/backend", values.url), {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "x-webhook-id": envelope.eventId,
    "x-webhook-signature": signature,
  },
  body: raw,
});
const text = await response.text();
console.log(`${response.status} ${type} ${envelope.eventId}${text ? `\n${text}` : ""}`);
process.exit(response.ok ? 0 : 1);
