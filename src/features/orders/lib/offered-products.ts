import type { TransactionAsset } from "@/types/transaction";
/**
 * Ids for products that are offered but never booked — mutual funds. A
 * Proposal on one is logged under one of these, and Order Management's Mutual
 * Fund tab reads them back.
 *
 * Stocks are not here on purpose: they are trading products, and a trading
 * product has no Proposal — the client trades it themselves. TFEX is the same.
 *
 * Prefixed so an offered product's id can never collide with a bookable one's
 * (see `bookable-products`), and one place mints and reads them so the pages
 * that send and the tabs that list cannot drift apart.
 */

/** The assets a Proposal can be sent for without a booking. */
export type OfferedAsset = Extract<TransactionAsset, "mutual-fund">;

const PREFIX: Record<OfferedAsset, string> = {
  "mutual-fund": "fund-",
};

/** Every offered-only asset, for code that has to visit each one. */
export const OFFERED_ASSETS = Object.keys(PREFIX) as OfferedAsset[];

/** Whether a Proposal can be sent on this asset — and so whether its Order
 *  Management tab lists them, and offers "ส่ง Proposal แล้ว" to filter on. */
export function isOfferedAsset(asset: TransactionAsset): asset is OfferedAsset {
  return asset in PREFIX;
}

export function offeredProductId(asset: OfferedAsset, symbol: string): string {
  return `${PREFIX[asset]}${symbol}`;
}

/** The symbol behind an offered id of this asset, or `null` if it is not one. */
export function offeredSymbol(asset: TransactionAsset, productId: string): string | null {
  if (!isOfferedAsset(asset)) return null;
  const prefix = PREFIX[asset];
  return productId.startsWith(prefix) ? productId.slice(prefix.length) : null;
}
