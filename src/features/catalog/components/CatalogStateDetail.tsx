"use client";

import type { ReactNode } from "react";
import { NotFoundState } from "@/components/ui/empty-state";
import { FixedIncomeDetail } from "@/features/catalog/fixed-income/components/FixedIncomeDetail";
import { FixedIncomeCompanyDetail } from "@/features/catalog/fixed-income/components/FixedIncomeCompanyDetail";
import type { FixedIncomeBond } from "@/features/catalog/fixed-income/lib/fixed-income-data";
import { GlobalBondDetail } from "@/features/catalog/global-bond/components/GlobalBondDetail";
import { GlobalBondAllPage } from "@/features/catalog/global-bond/components/GlobalBondAllPage";
import type { GlobalBondIssuerId } from "@/features/catalog/global-bond/lib/global-bond-data";
import { MutualFundDetail } from "@/features/catalog/mutual-fund/components/MutualFundDetail";
import { InvestmentSolutionDetail } from "@/features/catalog/robo-advisory/components/InvestmentSolutionDetail";
import { StructuredProductDetail } from "@/features/catalog/structured-product/components/StructuredProductDetail";
import { StructuredProductAllPage } from "@/features/catalog/structured-product/components/StructuredProductAllPage";
import { ThaiStructuredProductDetail } from "@/features/catalog/structured-product/components/ThaiStructuredProductDetail";
import { TopIdeaAllPage } from "@/features/catalog/top-idea/components/TopIdeaAllPage";
import { TopIdeaDetail } from "@/features/catalog/top-idea/components/TopIdeaDetail";
import {
  useFixedIncomeCompanyDetail,
  useGlobalBondIssuer,
  useInvestmentSolution,
  useMutualFund,
} from "@/features/catalog/hooks/use-catalog";
import type { StructuredProduct } from "@/features/catalog/structured-product/lib/structured-product-data";
import type { CatalogDetailState } from "@/features/catalog/hooks/use-catalog-detail-state";
import { useT } from "@/i18n/I18nProvider";
import {
  FixedIncomeCompanyDetailSkeleton,
  GlobalBondDetailSkeleton,
  InvestmentSolutionDetailSkeleton,
  MutualFundDetailSkeleton,
} from "./ProductDetailSkeletons";
import { CatalogNotFound } from "./CatalogNotFound";

/**
 * The detail view picked through the catalog's own state, or `null` to show
 * the catalog itself. Only used when URL navigation is not provided (e.g.
 * client pages).
 */
export function renderCatalogStateDetail({
  selectedMutualFundId,
  setSelectedMutualFundId,
  selectedThaiProduct,
  setSelectedThaiProduct,
  showAllGlobalBonds,
  setShowAllGlobalBonds,
  selectedGlobalBondIssuer,
  setSelectedGlobalBondIssuer,
  fixedIncomeView,
  setFixedIncomeView,
  selectedFixedIncomeBond,
  setSelectedFixedIncomeBond,
  selectedFixedIncomeCompany,
  setSelectedFixedIncomeCompany,
  resetFixedIncomeNav,
  selectedProduct,
  setSelectedProduct,
  selectedTopIdea,
  setSelectedTopIdea,
  selectedInvestmentSolution,
  setSelectedInvestmentSolution,
  showAllTopIdeas,
  setShowAllTopIdeas,
  showAllStructuredProducts,
  setShowAllStructuredProducts,
}: CatalogDetailState): ReactNode {
  if (selectedMutualFundId) {
    return (
      <div className="flex w-full flex-col">
        <InlineMutualFundDetail
          fundId={selectedMutualFundId}
          onBack={() => setSelectedMutualFundId(null)}
        />
      </div>
    );
  }

  if (selectedThaiProduct) {
    return (
      <div className="flex w-full flex-col">
        <ThaiStructuredProductDetail
          product={selectedThaiProduct}
          onBack={() => setSelectedThaiProduct(null)}
        />
      </div>
    );
  }

  if (showAllGlobalBonds) {
    return (
      <div className="flex w-full flex-col">
        <GlobalBondAllPage onBack={() => setShowAllGlobalBonds(false)} />
      </div>
    );
  }

  if (selectedGlobalBondIssuer) {
    return (
      <div className="flex w-full flex-col">
        <InlineGlobalBondDetail
          issuerId={selectedGlobalBondIssuer}
          onBack={() => setSelectedGlobalBondIssuer(null)}
          onIssuerSelect={setSelectedGlobalBondIssuer}
        />
      </div>
    );
  }

  if (fixedIncomeView === "bond" && selectedFixedIncomeBond) {
    return (
      <div className="flex w-full flex-col">
        <FixedIncomeDetail
          bond={selectedFixedIncomeBond}
          onBack={() => {
            if (selectedFixedIncomeCompany) {
              setSelectedFixedIncomeBond(null);
              setFixedIncomeView("company");
            } else {
              resetFixedIncomeNav();
            }
          }}
          onCompanySelect={(companyId) => {
            setSelectedFixedIncomeCompany(companyId);
            setFixedIncomeView("company");
          }}
        />
      </div>
    );
  }

  if (fixedIncomeView === "company" && selectedFixedIncomeCompany) {
    return (
      <div className="flex w-full flex-col">
        <InlineFixedIncomeCompanyDetail
          companyId={selectedFixedIncomeCompany}
          onBack={() => {
            if (selectedFixedIncomeBond) {
              setSelectedFixedIncomeCompany(null);
              setFixedIncomeView("bond");
            } else {
              resetFixedIncomeNav();
            }
          }}
          onBondSelect={(bond) => {
            setSelectedFixedIncomeBond(bond);
            setFixedIncomeView("bond");
          }}
        />
      </div>
    );
  }

  if (selectedProduct) {
    return (
      <div className="flex w-full flex-col">
        <StructuredProductDetail
          product={selectedProduct}
          onBack={() => setSelectedProduct(null)}
        />
      </div>
    );
  }

  if (selectedTopIdea) {
    return (
      <div className="flex w-full flex-col">
        <TopIdeaDetail
          ideaId={selectedTopIdea}
          onBack={() => setSelectedTopIdea(null)}
          onProductSelect={(product) => setSelectedProduct(product)}
        />
      </div>
    );
  }

  if (selectedInvestmentSolution) {
    return (
      <div className="flex w-full flex-col">
        <PickedSolution
          id={selectedInvestmentSolution}
          onBack={() => setSelectedInvestmentSolution(null)}
          onProductSelect={(product) => setSelectedProduct(product)}
        />
      </div>
    );
  }

  if (showAllTopIdeas) {
    return (
      <div className="flex w-full flex-col">
        <TopIdeaAllPage
          onBack={() => setShowAllTopIdeas(false)}
          onSelect={(ideaId) => setSelectedTopIdea(ideaId)}
        />
      </div>
    );
  }

  if (showAllStructuredProducts) {
    return (
      <div className="flex w-full flex-col">
        <StructuredProductAllPage
          onBack={() => setShowAllStructuredProducts(false)}
          onProductSelect={(product) => setSelectedProduct(product)}
        />
      </div>
    );
  }

  return null;
}

/**
 * The state-based (client page) counterparts of the catalog's
 * `global-bond/[issuerId]` and `fixed-income/company/[companyId]` routes: the
 * same lookup, in the same order — skeleton, then not-found, then the detail.
 */
function InlineMutualFundDetail({ fundId, onBack }: { fundId: string; onBack: () => void }) {
  const t = useT();
  const { data: fund, isLoading } = useMutualFund(fundId);
  if (isLoading) return <MutualFundDetailSkeleton />;
  if (!fund) return <NotFoundState message={t.products.notFound.fund} onBack={onBack} />;
  return <MutualFundDetail fund={fund} onBack={onBack} />;
}

function InlineGlobalBondDetail({
  issuerId,
  onBack,
  onIssuerSelect,
}: {
  issuerId: GlobalBondIssuerId;
  onBack: () => void;
  onIssuerSelect: (issuerId: GlobalBondIssuerId) => void;
}) {
  const t = useT();
  const { data: page, isLoading } = useGlobalBondIssuer(issuerId);
  if (isLoading) return <GlobalBondDetailSkeleton />;
  if (!page) return <NotFoundState message={t.products.notFound.issuer} onBack={onBack} />;
  return (
    <GlobalBondDetail
      issuer={page.issuer}
      recommended={page.recommended}
      onBack={onBack}
      onIssuerSelect={onIssuerSelect}
    />
  );
}

function InlineFixedIncomeCompanyDetail({
  companyId,
  onBack,
  onBondSelect,
}: {
  companyId: string;
  onBack: () => void;
  onBondSelect: (bond: FixedIncomeBond) => void;
}) {
  const t = useT();
  const { data: detail, isLoading } = useFixedIncomeCompanyDetail(companyId);
  if (isLoading) {
    return <FixedIncomeCompanyDetailSkeleton hasSecondary={detail.secondaryBonds.length > 0} />;
  }
  if (!detail.company)
    return <NotFoundState message={t.products.notFound.company} onBack={onBack} />;
  return (
    <FixedIncomeCompanyDetail
      company={detail.company}
      primaryBonds={detail.primaryBonds}
      secondaryBonds={detail.secondaryBonds}
      onBack={onBack}
      onBondSelect={onBondSelect}
    />
  );
}

/** A package picked in the catalog's own state — read as its route reads it. */
function PickedSolution({
  id,
  onBack,
  onProductSelect,
}: {
  id: string;
  onBack: () => void;
  onProductSelect: (product: StructuredProduct) => void;
}) {
  const t = useT();
  const { data: page, isLoading } = useInvestmentSolution(id);
  if (isLoading) return <InvestmentSolutionDetailSkeleton />;
  if (!page) {
    return <CatalogNotFound message={t.products.notFound.investmentSolution} onBack={onBack} />;
  }
  return (
    <InvestmentSolutionDetail
      solution={page.solution}
      products={page.products}
      onBack={onBack}
      onProductSelect={onProductSelect}
    />
  );
}
