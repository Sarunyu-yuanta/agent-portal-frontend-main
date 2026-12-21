import "server-only";
import { randomUUID } from "node:crypto";
import { eventBus, type BusEvent, type PortalEvent } from "./bus";

/** Comment line that keeps proxies from closing an idle stream (contract: every 25 s). */
export const PING_INTERVAL_MS = 25_000;

const encoder = new TextEncoder();

function message(event: PortalEvent): string {
  return `id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

function resyncEvent(): PortalEvent {
  return { id: `resync-${randomUUID()}`, type: "resync", occurredAt: new Date().toISOString() };
}

/**
 * The SSE body for one browser tab (conventions §13).
 *
 * - only events of `icId`, plus events for everyone (`icId: null`);
 * - `Last-Event-ID` replays what the bus still holds, else one `resync`;
 * - `: ping` every 25 s; the subscription ends when `signal` aborts.
 */
export function eventStream(options: {
  icId: string;
  lastEventId: string | null;
  signal: AbortSignal;
  pingMs?: number;
}): ReadableStream<Uint8Array> {
  const { icId, lastEventId, signal, pingMs = PING_INTERVAL_MS } = options;
  const visible = (item: BusEvent) => item.icId === null || item.icId === icId;
  let cleanup = () => {};

  return new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const send = (text: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch (_error) {
          close();
        }
      };

      // Tell EventSource how long to wait before reconnecting.
      send("retry: 5000\n\n");

      if (lastEventId) {
        const missed = eventBus().since(lastEventId);
        if (missed === undefined) send(message(resyncEvent()));
        else for (const item of missed) if (visible(item)) send(message(item.event));
      }

      const unsubscribe = eventBus().subscribe((item) => {
        if (visible(item)) send(message(item.event));
      });
      const ping = setInterval(() => send(": ping\n\n"), pingMs);

      function close() {
        if (closed) return;
        closed = true;
        clearInterval(ping);
        unsubscribe();
        signal.removeEventListener("abort", close);
        try {
          controller.close();
        } catch (_error) {
          // Already closed by the runtime.
        }
      }
      cleanup = close;
      if (signal.aborted) close();
      else signal.addEventListener("abort", close);
    },
    cancel() {
      cleanup();
    },
  });
}
