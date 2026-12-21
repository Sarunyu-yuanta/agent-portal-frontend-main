import { QueryClient } from "@tanstack/react-query";
import { ApiError, problemCode } from "./errors";

/** Five minutes — the default poll tier in docs/api-by-page.md. */
const DEFAULT_STALE_MS = 5 * 60_000;

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: DEFAULT_STALE_MS,
        refetchOnWindowFocus: false,
        // Retrying a 4xx only repeats the same answer.
        retry: (failureCount, error) =>
          !(error instanceof ApiError && error.status < 500) && failureCount < 2,
      },
    },
  });
}

/**
 * Calls `onLost` whenever a query fails because the BFF says the session is
 * gone (`401 SESSION_REQUIRED`) — expired, signed out in another tab, or never
 * there. One place for it, so no screen handles a 401 itself. Returns the
 * unsubscribe function.
 */
export function onSessionLost(client: QueryClient, onLost: () => void): () => void {
  return client.getQueryCache().subscribe((event) => {
    if (
      event.type === "updated" &&
      event.action.type === "error" &&
      problemCode(event.action.error) === "SESSION_REQUIRED"
    ) {
      onLost();
    }
  });
}
