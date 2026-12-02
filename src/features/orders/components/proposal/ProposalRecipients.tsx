"use client";

import { useState, type ReactNode } from "react";
import { CaretDownIcon, XIcon } from "@phosphor-icons/react";
import { useT } from "@/i18n/I18nProvider";

type Recipient = { id: string; name: string };

/** "ส่งถึง <value>" — the label muted, the value in full weight. */
function RecipientLine({ value }: { value: ReactNode }) {
  const t = useT();
  return (
    <span className="min-w-0 flex-1 truncate text-label text-muted-foreground">
      {t.orders.proposal.sendingTo} <span className="font-semibold text-foreground">{value}</span>
    </span>
  );
}

/**
 * Who the Proposal is going to, named on the channels step so the IC confirms
 * people, not a count.
 *
 * - `locked` (one client, from their own profile): the name, said outright.
 * - Otherwise folded to "ส่งถึง N คน"; unfolded it lists every name as a
 *   removable chip, in a box that scrolls past three rows so a long list never
 *   pushes the channels off screen.
 */
export function ProposalRecipients({
  recipients,
  locked,
  onRemove,
}: {
  recipients: Recipient[];
  locked: boolean;
  onRemove: (id: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (recipients.length === 0) return null;

  if (locked) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-border/60 px-3 py-2">
        <RecipientLine value={recipients[0].name} />
      </div>
    );
  }

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-border/60">
      {/* The row is the toggle, not the box: the chips below carry their own
          ✕ buttons, and a button cannot sit inside another. */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={
          open
            ? t.orders.proposal.hideRecipients
            : t.orders.proposal.showRecipients(recipients.length)
        }
        className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-muted/40"
      >
        <RecipientLine value={t.orders.proposal.people(recipients.length)} />
        <CaretDownIcon
          size={14}
          weight="bold"
          className={`shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div className="mx-3 mb-2 flex max-h-[88px] flex-wrap gap-1.5 overflow-y-auto border-t border-border/60 pt-2">
          {recipients.map(({ id, name }) => (
            <span
              key={id}
              className="inline-flex items-center gap-1 rounded-full bg-muted/50 py-0.5 pr-1 pl-2 text-meta font-medium text-foreground"
            >
              {name}
              <button
                type="button"
                onClick={() => onRemove(id)}
                aria-label={t.orders.proposal.removeRecipient(name)}
                className="flex size-4 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-black/10 hover:text-foreground"
              >
                <XIcon size={10} weight="bold" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
