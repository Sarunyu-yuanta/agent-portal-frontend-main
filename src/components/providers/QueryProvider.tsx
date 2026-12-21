"use client";

import { useEffect, useState, type ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient, onSessionLost } from "@/lib/api/query-client";
import { useLocale } from "@/i18n/I18nProvider";
import { localizePath } from "@/i18n/locale-path";
import { ROUTES } from "@/lib/routes";

/** One query cache per browser tab. */
export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(createQueryClient);
  const locale = useLocale();

  // A lost session sends the IC to sign in again. A full page load, not a
  // client-side navigation: it drops every in-memory store the old session
  // filled (the query cache, orders, notes), and clearing the cache in place
  // would make the still-mounted screen refetch into another 401 at once.
  // Only the BFF answers SESSION_REQUIRED, so mock mode never gets here.
  useEffect(() => {
    let leaving = false;
    return onSessionLost(client, () => {
      if (leaving) return;
      leaving = true;
      window.location.replace(localizePath(ROUTES.login, locale));
    });
  }, [client, locale]);

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
