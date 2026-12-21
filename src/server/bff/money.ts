import "server-only";
import type { Up } from "@/server/contract";

/**
 * Upstream `Money` (decimal string) → the BFF's display number (`…Thb`).
 *
 * For DISPLAY only (conventions, BFF table): bookings are always calculated and
 * re-checked by the backend from the decimal string, never from this number.
 * Rounded to 2 decimals, which is exact for every THB amount below 2^53 / 100.
 */
export function toThb(money: Up<"Money">): number {
  if (money.currency !== "THB") {
    throw new Error(`Expected a THB amount, got ${money.currency}`);
  }
  return toNumber(money);
}

/** `Money` → number in its own currency (Orders show amounts in the product's currency). */
export function toNumber(money: Up<"Money">): number {
  const value = Number(money.amount);
  if (!Number.isFinite(value)) throw new Error(`Not a decimal amount: ${money.amount}`);
  return Math.round(value * 100) / 100;
}

/** Optional `Money` → optional number; `undefined` stays `undefined`. */
export function toThbOptional(money: Up<"Money"> | undefined): number | undefined {
  return money === undefined ? undefined : toThb(money);
}
