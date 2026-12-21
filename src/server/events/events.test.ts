// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectSchema } from "@/server/testing/contract";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import * as webhookRoute from "@/app/api/v1/webhooks/backend/route";
import * as eventsRoute from "@/app/api/v1/events/route";
import * as sessionRoute from "@/app/api/v1/session/route";
import { eventBus, resetEventBusForTests, REPLAY_WINDOW_MS } from "./bus";
import { eventStream } from "./sse";
import {
  resetWebhookInboxForTests,
  signWebhook,
  verifyWebhookSignature,
  webhookInbox,
  type WebhookEnvelope,
} from "./webhook";

const SECRET = "whsec_test_current";
const OLD_SECRET = "whsec_test_previous";
const noParams = { params: Promise.resolve({}) };
const now = () => Math.floor(Date.now() / 1000);

function envelope(overrides: Partial<WebhookEnvelope> = {}): WebhookEnvelope {
  return {
    eventId: "evt_0001",
    type: "booking.created",
    occurredAt: "2026-12-14T04:02:11Z",
    icId: "IC-000231",
    resource: { type: "BOOKING", id: "bk-1006", version: 1 },
    data: { bookingId: "bk-1006", productId: "fi-mqdc482b-0", clientId: "110004" },
    ...overrides,
  };
}

function webhookRequest(body: string, signature: string | null) {
  const headers = new Headers({ "content-type": "application/json" });
  if (signature) headers.set("x-webhook-signature", signature);
  return new Request("http://portal.test/api/v1/webhooks/backend", {
    method: "POST",
    headers,
    body,
  });
}

/** Reads SSE text from a stream until `until` matches (or the stream ends). */
async function readUntil(stream: ReadableStream<Uint8Array>, until: RegExp) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = "";
  while (!until.test(text)) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value);
  }
  reader.releaseLock();
  return text;
}

beforeEach(() => {
  vi.stubEnv("WEBHOOK_SECRETS", `${SECRET},${OLD_SECRET}`);
  resetServerEnvForTests();
  resetEventBusForTests();
  resetWebhookInboxForTests();
  resetSessionStoreForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  resetServerEnvForTests();
});

describe("webhook signature", () => {
  const body = JSON.stringify(envelope());

  it("accepts the current and the previous secret", () => {
    expect(
      verifyWebhookSignature(signWebhook(SECRET, body, now()), body, [SECRET, OLD_SECRET]),
    ).toBe(true);
    expect(
      verifyWebhookSignature(signWebhook(OLD_SECRET, body, now()), body, [SECRET, OLD_SECRET]),
    ).toBe(true);
  });

  it("refuses a wrong secret, a changed body, or a missing header", () => {
    expect(verifyWebhookSignature(signWebhook("other", body, now()), body, [SECRET])).toBe(false);
    expect(verifyWebhookSignature(signWebhook(SECRET, body, now()), `${body} `, [SECRET])).toBe(
      false,
    );
    expect(verifyWebhookSignature(null, body, [SECRET])).toBe(false);
    expect(verifyWebhookSignature("t=abc,v1=zz", body, [SECRET])).toBe(false);
  });

  it("refuses a timestamp more than 5 minutes off", () => {
    const old = now() - 301;
    expect(verifyWebhookSignature(signWebhook(SECRET, body, old), body, [SECRET])).toBe(false);
    const fine = now() - 299;
    expect(verifyWebhookSignature(signWebhook(SECRET, body, fine), body, [SECRET])).toBe(true);
  });

  it("refuses everything when no secret is configured", () => {
    expect(verifyWebhookSignature(signWebhook(SECRET, body, now()), body, [])).toBe(false);
  });
});

describe("POST /api/v1/webhooks/backend", () => {
  it("204 and publishes a thin PortalEvent", async () => {
    const seen: unknown[] = [];
    eventBus().subscribe((item) => seen.push(item));
    const body = JSON.stringify(envelope());
    const res = await webhookRoute.POST(
      webhookRequest(body, signWebhook(SECRET, body, now())),
      noParams,
    );
    expect(res.status).toBe(204);
    expect(seen).toHaveLength(1);
    const { event, icId } = seen[0] as { event: unknown; icId: string };
    expect(icId).toBe("IC-000231");
    expectSchema("bff", "PortalEvent", event);
    expect(event).toEqual({
      id: "evt_0001",
      type: "booking.created",
      occurredAt: "2026-12-14T04:02:11Z",
      productId: "fi-mqdc482b-0",
      clientId: "110004",
      asset: null,
    });
  });

  it("needs no Origin header (the backend is not a browser)", async () => {
    const body = JSON.stringify(envelope());
    const res = await webhookRoute.POST(
      webhookRequest(body, signWebhook(SECRET, body, now())),
      noParams,
    );
    expect(res.status).toBe(204);
  });

  it("401 WEBHOOK_SIGNATURE_INVALID for a bad signature; nothing published", async () => {
    const seen: unknown[] = [];
    eventBus().subscribe((item) => seen.push(item));
    const body = JSON.stringify(envelope());
    const res = await webhookRoute.POST(
      webhookRequest(body, signWebhook("wrong", body, now())),
      noParams,
    );
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe("WEBHOOK_SIGNATURE_INVALID");
    expect(seen).toHaveLength(0);
  });

  it("400 for a signed but malformed envelope", async () => {
    const body = JSON.stringify({ eventId: "evt_x", type: "unknown.type" });
    const res = await webhookRoute.POST(
      webhookRequest(body, signWebhook(SECRET, body, now())),
      noParams,
    );
    expect(res.status).toBe(400);
  });

  it("acknowledges a duplicate eventId without publishing it again", async () => {
    const seen: unknown[] = [];
    eventBus().subscribe((item) => seen.push(item));
    const body = JSON.stringify(envelope());
    for (let i = 0; i < 2; i++) {
      const res = await webhookRoute.POST(
        webhookRequest(body, signWebhook(SECRET, body, now())),
        noParams,
      );
      expect(res.status).toBe(204);
    }
    expect(seen).toHaveLength(1);
  });
});

describe("WebhookInbox ordering", () => {
  it("drops an event older than the version already seen", () => {
    const inbox = webhookInbox();
    const v2 = envelope({ eventId: "e2", resource: { type: "BOOKING", id: "bk-1", version: 2 } });
    const v1 = envelope({ eventId: "e1", resource: { type: "BOOKING", id: "bk-1", version: 1 } });
    const v3 = envelope({ eventId: "e3", resource: { type: "BOOKING", id: "bk-1", version: 3 } });
    expect(inbox.receive(v2)).toBe("published");
    expect(inbox.receive(v1)).toBe("stale");
    expect(inbox.receive(v3)).toBe("published");
    // Versions are per resource.
    expect(
      inbox.receive(
        envelope({ eventId: "e4", resource: { type: "BOOKING", id: "bk-2", version: 1 } }),
      ),
    ).toBe("published");
  });

  it("maps requirement.completed and transaction events", () => {
    const seen: { event: { productId?: unknown; clientId?: unknown; asset?: unknown } }[] = [];
    eventBus().subscribe((item) => seen.push(item));
    webhookInbox().receive(
      envelope({
        eventId: "r1",
        type: "requirement.completed",
        resource: { type: "REQUIREMENT_REQUEST", id: "rq-1", version: 1 },
        data: { request: { productId: "ko-wmt", clientId: "110002" }, readiness: {} },
      }),
    );
    webhookInbox().receive(
      envelope({
        eventId: "t1",
        type: "transaction.status_changed",
        resource: { type: "TRANSACTION", id: "tx-1", version: 1 },
        data: { transactionId: "tx-1", clientId: "110001", asset: "STOCK" },
      }),
    );
    expect(seen[0]?.event).toMatchObject({ productId: "ko-wmt", clientId: "110002", asset: null });
    expect(seen[1]?.event).toMatchObject({ productId: null, clientId: "110001", asset: "STOCK" });
  });
});

describe("SSE stream", () => {
  const publish = (id: string, icId: string | null, receivedAt = Date.now()) =>
    eventBus().publish({
      event: {
        id,
        type: "order_book.updated",
        occurredAt: "2026-12-14T04:00:00Z",
        productId: "ko-wmt",
      },
      icId,
      receivedAt,
    });

  it("sends only this IC's events and events for everyone", async () => {
    const abort = new AbortController();
    const stream = eventStream({ icId: "IC-1", lastEventId: null, signal: abort.signal });
    publish("mine", "IC-1");
    publish("theirs", "IC-2");
    publish("everyone", null);
    const text = await readUntil(stream, /id: everyone/);
    abort.abort();
    expect(text).toContain("retry: 5000");
    expect(text).toContain("id: mine\nevent: order_book.updated\ndata: {");
    expect(text).not.toContain("theirs");
    expect(text).toContain("id: everyone");
  });

  it("replays after Last-Event-ID", async () => {
    publish("a", "IC-1");
    publish("b", "IC-1");
    publish("c", "IC-2");
    publish("d", null);
    const abort = new AbortController();
    const stream = eventStream({ icId: "IC-1", lastEventId: "a", signal: abort.signal });
    const text = await readUntil(stream, /id: d/);
    abort.abort();
    expect(text).not.toContain("id: a\n");
    expect(text).toContain("id: b\n");
    expect(text).not.toContain("id: c\n");
  });

  it("sends resync when Last-Event-ID is no longer held", async () => {
    publish("ancient", "IC-1", Date.now() - REPLAY_WINDOW_MS - 1_000);
    const abort = new AbortController();
    const stream = eventStream({ icId: "IC-1", lastEventId: "ancient", signal: abort.signal });
    const text = await readUntil(stream, /event: resync/);
    abort.abort();
    expect(text).toMatch(/event: resync\ndata: \{"id":"resync-/);
  });

  it("pings, and unsubscribes when the browser goes away", async () => {
    const abort = new AbortController();
    const stream = eventStream({
      icId: "IC-1",
      lastEventId: null,
      signal: abort.signal,
      pingMs: 10,
    });
    const text = await readUntil(stream, /: ping/);
    expect(text).toContain(": ping\n\n");
    abort.abort();
    const reader = stream.getReader();
    // Drain whatever was queued; the stream must then end.
    let done = false;
    for (let i = 0; i < 20 && !done; i++) done = (await reader.read()).done;
    expect(done).toBe(true);
  });

  it("GET /api/v1/events: 401 without a session, a stream with one", async () => {
    const anonymous = await eventsRoute.GET(
      new Request("http://portal.test/api/v1/events"),
      noParams,
    );
    expect(anonymous.status).toBe(401);

    const signIn = await sessionRoute.POST(
      new Request("http://portal.test/api/v1/session", {
        method: "POST",
        headers: { origin: "http://portal.test", "content-type": "application/json" },
        body: JSON.stringify({ employeeId: "100234", password: "x" }),
      }),
      noParams,
    );
    const cookie = (signIn.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    const abort = new AbortController();
    const res = await eventsRoute.GET(
      new Request("http://portal.test/api/v1/events", {
        headers: { cookie },
        signal: abort.signal,
      }),
      noParams,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    publish("live-1", "IC-000231");
    const text = await readUntil(res.body!, /id: live-1/);
    abort.abort();
    expect(text).toContain("id: live-1");
  });
});
