import { describe, expect, it } from "vitest";
import th from "@/i18n/dictionaries/th";
import { breadcrumbFor } from "./page-breadcrumbs";

const base = { clients: [], isPrivate: false, t: th };
const leaf = (crumbs: ReturnType<typeof breadcrumbFor>) => crumbs?.at(-1)?.label;

describe("breadcrumb labels", () => {
  it("mock mode names a detail page from the fixtures, as it always has", () => {
    const ctx = { ...base, fixtures: true, remembered: () => "ignored" };
    expect(leaf(breadcrumbFor("/insights/s1", ctx, false))).toMatch(/^AI Capex Cycle/);
    expect(leaf(breadcrumbFor("/product-catalog/mutual-fund/mf-ugisfx-n", ctx, false))).toBe(
      "UGISFX-N",
    );
  });

  it("http mode uses the title the page remembered, never a fixture's", () => {
    const titles: Record<string, string> = { "/insights/s1": "Title from the API" };
    const ctx = { ...base, fixtures: false, remembered: (p: string) => titles[p] ?? null };
    expect(leaf(breadcrumbFor("/insights/s1", ctx, false))).toBe("Title from the API");
  });

  it("http mode falls back to the generic name until the page has loaded", () => {
    const ctx = { ...base, fixtures: false, remembered: () => null };
    expect(leaf(breadcrumbFor("/insights/s1", ctx, false))).toBe(
      th.shell.breadcrumb.fallback.insight,
    );
    expect(leaf(breadcrumbFor("/product-catalog/mutual-fund/mf-ugisfx-n", ctx, false))).toBe(
      th.shell.breadcrumb.fallback.mutualFund,
    );
    expect(leaf(breadcrumbFor("/product-catalog/product/fcn-123", ctx, false))).toBe(
      th.shell.breadcrumb.fallback.structuredProduct,
    );
    // Pages that are not data keep their fixed names.
    expect(leaf(breadcrumbFor("/product-catalog/stock/dr", ctx, false))).toBe(
      th.shell.breadcrumb.dr,
    );
  });
});
