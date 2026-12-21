import {
  FILTER_CATEGORY_OPTIONS,
  getFundCategoryIds,
  getFundDividendPolicy,
  getFundInvestmentPolicy,
  getFundManagementCompanyId,
  getFundTaxSavingType,
  type MutualFund,
} from "./mutual-fund-data";

/**
 * The fund screener's choices ("ตัวกรองกองทุน") and how the catalogue applies
 * them. Over http the backend applies them (`/catalog/funds` — funds.api.ts).
 */
export type MutualFundFilterState = {
  categories: string[];
  taxTypes: string[];
  dividendPolicies: string[];
  investmentPolicies: string[];
  managementCompanies: string[];
  riskLevels: number[];
};

export const EMPTY_FILTER_STATE: MutualFundFilterState = {
  categories: [],
  taxTypes: [],
  dividendPolicies: [],
  investmentPolicies: [],
  managementCompanies: [],
  riskLevels: [],
};

export function isEmptyFilterState(filter: MutualFundFilterState): boolean {
  return (
    filter.categories.length === 0 &&
    filter.taxTypes.length === 0 &&
    filter.dividendPolicies.length === 0 &&
    filter.investmentPolicies.length === 0 &&
    filter.managementCompanies.length === 0 &&
    filter.riskLevels.length === 0
  );
}

/** Figma 40544:772211 (no chips → full catalog) / 40544:772630 (no matches → empty state). */
export function applyMutualFundFilter(
  funds: MutualFund[],
  filter: MutualFundFilterState,
): MutualFund[] {
  if (isEmptyFilterState(filter)) return funds;

  return funds.filter((fund) => {
    const categoryOptions = FILTER_CATEGORY_OPTIONS.filter((o) => filter.categories.includes(o.id));
    if (categoryOptions.length > 0) {
      const categories = getFundCategoryIds(fund.id);
      const matches = categoryOptions.some((option) =>
        option.id === "tax-saving"
          ? getFundTaxSavingType(fund.id) !== null
          : (option.categoryIds ?? []).some((c) => categories.includes(c)),
      );
      if (!matches) return false;
    }
    if (filter.taxTypes.length > 0) {
      const taxType = getFundTaxSavingType(fund.id);
      if (!taxType || !filter.taxTypes.includes(taxType)) return false;
    }
    if (
      filter.dividendPolicies.length > 0 &&
      !filter.dividendPolicies.includes(getFundDividendPolicy(fund.id))
    ) {
      return false;
    }
    if (
      filter.investmentPolicies.length > 0 &&
      !filter.investmentPolicies.includes(getFundInvestmentPolicy(fund.id))
    ) {
      return false;
    }
    if (
      filter.managementCompanies.length > 0 &&
      !filter.managementCompanies.includes(getFundManagementCompanyId(fund.id))
    ) {
      return false;
    }
    if (filter.riskLevels.length > 0 && !filter.riskLevels.includes(Math.min(fund.risk, 9))) {
      return false;
    }
    return true;
  });
}
