"use client";

/**
 * Page titles for the breadcrumb, as each detail page loaded them.
 *
 * In http mode a detail page's name (a product's underlyings, a fund's symbol,
 * an article's title) comes from the API, which the breadcrumb can't call for
 * every rung of the trail. So the page tells it instead: once its data is in it
 * remembers `pathname → title` here, and the breadcrumb reads that for the
 * current rung and for any earlier rung the user walked through.
 *
 * Kept in nav session memory, so it follows the same rule as the trail: a
 * refresh starts empty and the page fills its own title in again.
 */

import { useEffect, useSyncExternalStore } from "react";
import { navRead, navWrite } from "@/lib/nav-session";
import { useAppPathname } from "@/i18n/navigation";

const key = (pathname: string) => `nav:title:${pathname}`;
const EVENT = "nav:title";

let version = 0;

/** The title a page remembered for itself, if it has loaded this session. */
export function rememberedPageTitle(pathname: string): string | null {
  return navRead(key(pathname));
}

export function rememberPageTitle(pathname: string, title: string) {
  if (navRead(key(pathname)) === title) return;
  navWrite(key(pathname), title);
  version += 1;
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
}

/** Re-renders the breadcrumb whenever a page remembers a title. */
export function usePageTitlesVersion(): number {
  return useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  );
}

/** Remembers this page's title once it is known (`undefined` while loading or missing). */
export function useRememberPageTitle(title: string | undefined) {
  const pathname = useAppPathname();
  useEffect(() => {
    if (title) rememberPageTitle(pathname, title);
  }, [pathname, title]);
}
