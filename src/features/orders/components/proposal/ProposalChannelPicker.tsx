"use client";

import { Button, Checkbox } from "@sarunyu/system-one";
import { useT } from "@/i18n/I18nProvider";
import type { ProposalChannel } from "@/types/order";
import {
  AVAILABLE_PROPOSAL_CHANNELS,
  PROPOSAL_CHANNEL_META,
  PROPOSAL_CHANNEL_ORDER,
} from "@/features/orders/components/proposal-channels";

/**
 * The channels a Proposal goes down, one tickable row each. Channels marked
 * `comingSoon` are listed but can't be ticked.
 */
export function ProposalChannelPicker({
  value,
  onChange,
}: {
  value: ReadonlySet<ProposalChannel>;
  onChange: (next: Set<ProposalChannel>) => void;
}) {
  const t = useT();
  const allPicked = AVAILABLE_PROPOSAL_CHANNELS.every((c) => value.has(c));

  const toggle = (c: ProposalChannel, next: boolean) => {
    if (PROPOSAL_CHANNEL_META[c].comingSoon) return;
    const copy = new Set(value);
    if (next) copy.add(c);
    else copy.delete(c);
    onChange(copy);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="-mb-1 flex items-center justify-between gap-2 pl-1">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="text-label font-semibold text-muted-foreground">
            {t.orders.proposal.channels}
          </span>
          {/* Nothing is ticked to start with: say what the disabled send
              button is waiting for. */}
          {value.size === 0 && (
            <span className="truncate text-meta text-muted-foreground">
              {t.orders.proposal.channelsMin}
            </span>
          )}
        </span>
        <Button
          variant="plain"
          size="sm"
          onClick={() => onChange(new Set(allPicked ? [] : AVAILABLE_PROPOSAL_CHANNELS))}
        >
          {allPicked ? t.orders.proposal.clearPicked : t.orders.proposal.pickAll}
        </Button>
      </div>
      {PROPOSAL_CHANNEL_ORDER.map((c) => {
        const { label, Icon, color, comingSoon } = PROPOSAL_CHANNEL_META[c];
        const checked = value.has(c);
        return (
          <label
            key={c}
            className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors ${
              comingSoon
                ? "cursor-not-allowed border-border/60 bg-muted/20"
                : checked
                  ? "border-primary-action/40 bg-primary-action-light cursor-pointer"
                  : "cursor-pointer border-border/60 hover:border-border hover:bg-muted/40"
            }`}
          >
            <Checkbox
              checked={checked}
              disabled={comingSoon}
              onChange={(next) => toggle(c, next)}
            />
            {/* Dimmed as a group, not the whole row: the Coming Soon pill
                stays at full strength, since it is the row's answer. */}
            <span
              className={`flex min-w-0 flex-1 items-center gap-3 ${comingSoon ? "opacity-50" : ""}`}
            >
              <span
                className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white"
                style={{ color }}
              >
                <Icon size={18} weight="fill" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-body-sm font-semibold text-foreground">{label}</span>
                <span className="truncate text-meta text-muted-foreground">
                  {t.orders.proposalChannelHint[c]}
                </span>
              </span>
            </span>
            {comingSoon && (
              <span className="text-primary-action border-primary-action/30 shrink-0 rounded-full border bg-[var(--bg-brand-light)] px-2 py-0.5 text-meta font-semibold whitespace-nowrap">
                {t.orders.proposal.comingSoon}
              </span>
            )}
          </label>
        );
      })}
    </div>
  );
}
