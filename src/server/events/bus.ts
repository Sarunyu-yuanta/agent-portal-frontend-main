import "server-only";
import type { Bff } from "@/server/contract";

export type PortalEvent = Bff<"PortalEvent">;

/** One event on its way to browsers, with who may see it. */
export type BusEvent = {
  event: PortalEvent;
  /** The IC it belongs to; `null` = everyone (e.g. `order_book.updated`). */
  icId: string | null;
  /** Epoch ms it entered the bus — replay keeps the last {@link REPLAY_WINDOW_MS}. */
  receivedAt: number;
};

/** How far back a reconnecting browser can catch up (contract: ≥ 5 minutes). */
export const REPLAY_WINDOW_MS = 10 * 60_000;
/** Hard cap on the replay buffer, whatever the window. */
const REPLAY_MAX = 2_000;

/**
 * Fans webhook-born events out to every open SSE stream, and remembers the
 * recent ones for `Last-Event-ID` replay.
 *
 * In-memory = one BFF instance. Several instances need Redis pub/sub (and a
 * shared replay list) behind this same interface — Q-OR-16.
 */
export interface EventBus {
  publish(event: BusEvent): void;
  subscribe(listener: (event: BusEvent) => void): () => void;
  /**
   * Events after `lastEventId`, oldest first. `undefined` when that id is no
   * longer held — the stream then sends `resync`.
   */
  since(lastEventId: string): BusEvent[] | undefined;
}

class MemoryEventBus implements EventBus {
  private readonly listeners = new Set<(event: BusEvent) => void>();
  private readonly recent: BusEvent[] = [];

  publish(event: BusEvent) {
    this.recent.push(event);
    this.trim(event.receivedAt);
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (_error) {
        // One broken stream must not stop the others.
      }
    }
  }

  subscribe(listener: (event: BusEvent) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  since(lastEventId: string) {
    this.trim(Date.now());
    const index = this.recent.findIndex((item) => item.event.id === lastEventId);
    return index === -1 ? undefined : this.recent.slice(index + 1);
  }

  private trim(now: number) {
    const cutoff = now - REPLAY_WINDOW_MS;
    let drop = 0;
    while (drop < this.recent.length && (this.recent[drop]?.receivedAt ?? now) < cutoff) drop++;
    if (this.recent.length - drop > REPLAY_MAX) drop = this.recent.length - REPLAY_MAX;
    if (drop > 0) this.recent.splice(0, drop);
  }
}

const globalBus = globalThis as typeof globalThis & { __icEventBus?: EventBus };
let bus: EventBus = (globalBus.__icEventBus ??= new MemoryEventBus());

export function eventBus(): EventBus {
  return bus;
}

/** Tests only: a fresh, empty bus. */
export function resetEventBusForTests() {
  bus = globalBus.__icEventBus = new MemoryEventBus();
}
