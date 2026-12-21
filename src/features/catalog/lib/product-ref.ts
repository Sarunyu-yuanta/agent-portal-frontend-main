/**
 * What a search hit or a ranking row links to when it comes from the backend
 * (contract `ProductRef`): a kind of page and an id, not the product itself.
 * `open-product-ref` turns one into the catalog navigation call it stands for.
 */

export type ProductRefType =
  | "STRUCTURED_PRODUCT"
  | "FIXED_INCOME_BOND"
  | "GLOBAL_BOND"
  | "GLOBAL_BOND_ISSUER"
  | "FUND"
  | "SECURITY";

export type ProductRef = { type: ProductRefType; id: string };

/**
 * The catalog category a ref was listed under — a `STRUCTURED_PRODUCT` is a
 * Global or a Thai FCN, and only the category says which page opens it.
 */
export type ProductRefCategory =
  | "GLOBAL_STRUCTURED"
  | "THAI_STRUCTURED"
  | "FIXED_INCOME"
  | "GLOBAL_BOND"
  | "STOCK"
  | "MUTUAL_FUND";
