import { bffRoute } from "@/server/bff/handler";
import { eventStream } from "@/server/events/sse";

/** A long-lived stream: never cache, never prerender. */
export const dynamic = "force-dynamic";

/** Live updates for the signed-in IC (BFF contract `streamEvents`, conventions §13). */
export const GET = bffRoute(async ({ request, session }) => {
  const stream = eventStream({
    icId: session!.icId,
    lastEventId: request.headers.get("last-event-id"),
    signal: request.signal,
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      // Stop nginx-style proxies from buffering the stream.
      "X-Accel-Buffering": "no",
    },
  });
});
