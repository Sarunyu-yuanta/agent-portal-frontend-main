"use client";

import { Avatar, Checkbox, Tag } from "@sarunyu/system-one";
import { TierBadge, tierLabel, type MembershipTier } from "@/components/ui/tier-badge";
import { getInitials } from "@/lib/client-utils";
import {
  PROPOSAL_OUTCOME_VARIANT,
  type ProposalOutcome,
} from "@/features/orders/lib/order-proposals";
import { useT } from "@/i18n/I18nProvider";
import type { Client } from "@/types/client";
import { ProposalChip } from "@/features/orders/components/ProposalChip";

/**
 * One client in the Proposal roster: a tick, who they are, and where they
 * already stand on this product.
 */
export function ProposalClientRow({
  client,
  name,
  checked,
  eligible,
  minTier,
  sent,
  outcome,
  hasBook,
  onToggle,
}: {
  client: Pick<Client, "id" | "membershipTier">;
  /** Already masked for privacy mode. */
  name: string;
  checked: boolean;
  /** Below the product's tier: listed, so the IC sees who is left out, but not tickable. */
  eligible: boolean;
  minTier: MembershipTier | undefined;
  /** A Proposal on this product has gone to them before. */
  sent: boolean;
  outcome: ProposalOutcome | null;
  /** Offered-only products have no book, so only "sent" can be said. */
  hasBook: boolean;
  onToggle: (next: boolean) => void;
}) {
  const t = useT();
  return (
    <label
      className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors ${
        !eligible
          ? "cursor-not-allowed border-border/60 opacity-60"
          : checked
            ? "border-primary-action/40 bg-primary-action-light cursor-pointer"
            : "cursor-pointer border-border/60 hover:border-border hover:bg-muted/40"
      }`}
    >
      <Checkbox checked={checked} disabled={!eligible} onChange={onToggle} />
      <Avatar type="text" initials={getInitials(name)} size="s" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-body-sm font-semibold text-foreground">{name}</span>
        {/* Why it can't be ticked, on the row itself; the full rule is behind
            the info icon beside the scope chips. */}
        {!eligible && minTier && (
          <span className="truncate text-meta text-muted-foreground">
            {t.orders.proposal.tierRequired(tierLabel(minTier))}
          </span>
        )}
      </span>
      {/* Nothing for a client never offered this: a tag on every row would
          bury the ones that matter. */}
      {sent && !hasBook ? (
        <ProposalChip />
      ) : outcome === "open" ? (
        <ProposalChip label={t.orders.proposalOutcome.open} />
      ) : outcome ? (
        <Tag
          text={t.orders.proposalOutcome[outcome]}
          variant={PROPOSAL_OUTCOME_VARIANT[outcome]}
          size="small"
        />
      ) : null}
      <TierBadge tier={client.membershipTier} className="shrink-0" />
    </label>
  );
}
