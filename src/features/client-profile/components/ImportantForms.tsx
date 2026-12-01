"use client";

import type { ElementType } from "react";
import { useSearchParams } from "next/navigation";
import { Button, Toaster } from "@sarunyu/system-one";
import {
  AlarmIcon,
  CaretRightIcon,
  CheckCircleIcon,
  ClockIcon,
  FilesIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { ResponsiveDialog } from "@/components/ui/responsive-dialog";
import { IMPORTANT_FORMS, type FormStatus } from "@/features/client-profile/lib/client-detail-data";
import { useToasts } from "@/hooks/use-toasts";
import { useT } from "@/i18n/I18nProvider";
import { useAppPathname } from "@/i18n/navigation";
import { setQueryState, withQuery } from "@/lib/query-state";

/** The query param holding the open form's id. */
const FORM_PARAM = "form";

/**
 * One icon and colour per status, and the words for it — shared by the card,
 * where the icon stands alone, and the dialog, where it sits beside its label.
 */
const FORM_STATUS_META: Record<
  NonNullable<FormStatus>,
  { Icon: ElementType; weight: "fill" | "regular"; className: string }
> = {
  done: { Icon: CheckCircleIcon, weight: "fill", className: "text-green-500" },
  pending: { Icon: ClockIcon, weight: "regular", className: "text-muted-foreground" },
  "not-done": { Icon: WarningIcon, weight: "fill", className: "text-orange-500" },
  oncoming: { Icon: AlarmIcon, weight: "fill", className: "text-blue-500" },
};

/**
 * What the IC can do with a form, by where it stands. Only the statuses with a
 * move to make: a completed form needs nothing, one under review (`pending`) is
 * waiting on the back office, and one with no status has nothing on file to
 * act on.
 */
const FORM_ACTION: Partial<
  Record<NonNullable<FormStatus>, { key: "complete" | "update"; variant: "primary" }>
> = {
  "not-done": { key: "complete", variant: "primary" },
  oncoming: { key: "update", variant: "primary" },
};

/**
 * The client's key forms, each opening its own detail.
 *
 * The detail says where the form stands and offers the one thing the IC would
 * do next with it. The actions are **placeholders**: pressing one raises a
 * toast saying it isn't wired yet and does nothing else — the same stand-in the
 * Compliance Alerts CTA uses (`useRiskCta`). When a backend exists, `onAction`
 * below is the one place that changes.
 *
 * Which form is open lives in `?form=`, like every other opened panel here: the
 * back button closes it and a refresh keeps it open.
 */
export function ImportantForms() {
  const t = useT();
  const k = t.client.kyc;
  const pathname = useAppPathname();
  const searchParams = useSearchParams();
  const { toasts, addToast, removeToast } = useToasts();

  const openId = searchParams.get(FORM_PARAM);
  // An id that names no form is treated as nothing open.
  const open = IMPORTANT_FORMS.find((f) => f.id === openId) ?? null;
  const setOpen = (id: string | null) =>
    setQueryState(withQuery(pathname, searchParams, { [FORM_PARAM]: id }), id ? "push" : "replace");

  return (
    <div className="pb-2">
      <div className="overflow-hidden rounded-[6px] border border-border bg-card shadow-sm md:rounded-[8px]">
        <div className="border-b border-border px-4 py-3 md:px-6 md:py-4">
          <p className="type-subtitle-2 font-bold text-foreground">{k.importantForms}</p>
        </div>
        <div className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2 md:p-4">
          {IMPORTANT_FORMS.map(({ id, updatedAt, status }) => {
            const meta = status ? FORM_STATUS_META[status] : null;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setOpen(id)}
                aria-label={k.openForm(k.forms[id].title)}
                className="group flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-background px-4 py-3 text-left transition-colors outline-none hover:border-[var(--border-brand)] hover:bg-[var(--bg-default-secondary)]! focus-visible:ring-2 focus-visible:ring-brand-600"
              >
                <FilesIcon size={20} className="mt-0.5 shrink-0 text-muted-foreground" />
                {/* Status and caret sit inside the text column's own rows —
                    status at the end of the title row, caret at the end of the
                    date row — so both hug the card's right edge without a
                    column of their own narrowing the text beside them. */}
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="type-body-2 line-clamp-2 leading-snug font-bold text-foreground">
                      {k.forms[id].title}
                    </p>
                    {meta && (
                      <meta.Icon
                        size={18}
                        weight={meta.weight}
                        aria-label={k.formStatus[status!]}
                        className={`mt-0.5 shrink-0 ${meta.className}`}
                      />
                    )}
                  </div>
                  <p className="type-caption line-clamp-2 leading-snug text-muted-foreground">
                    {k.forms[id].description}
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    <p className="type-caption truncate whitespace-nowrap text-muted-foreground/60">
                      {k.formUpdated(updatedAt)}
                    </p>
                    <CaretRightIcon
                      size={16}
                      className="shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <ResponsiveDialog
        open={open !== null}
        onOpenChange={(next) => {
          if (!next) setOpen(null);
        }}
        title={open ? k.forms[open.id].title : ""}
        closeOnBackdrop
        desktopContentClassName="w-[520px] max-w-full"
      >
        {open && (
          <FormDetail
            form={open}
            onAction={(label) =>
              addToast({
                status: "information",
                multiline: true,
                message: k.formActionToast(label, k.forms[open.id].title),
              })
            }
          />
        )}
      </ResponsiveDialog>
      <Toaster items={toasts} onRemove={removeToast} />
    </div>
  );
}

/** Where the form stands, then the next thing to do with it — when there is one. */
function FormDetail({
  form,
  onAction,
}: {
  form: (typeof IMPORTANT_FORMS)[number];
  onAction: (label: string) => void;
}) {
  const t = useT();
  const k = t.client.kyc;
  const meta = form.status ? FORM_STATUS_META[form.status] : null;
  const action = form.status ? FORM_ACTION[form.status] : undefined;
  return (
    <div className="flex flex-col gap-4 pt-1">
      <div className="flex flex-col gap-2 rounded-xl border border-border/60 bg-muted/30 px-4 py-3">
        <p className="type-caption leading-snug text-muted-foreground">
          {k.forms[form.id].description}
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="type-caption text-muted-foreground">
            {k.formUpdated(form.updatedAt)}
          </span>
          {meta && (
            <span className="type-caption flex items-center gap-1 font-semibold text-foreground">
              <meta.Icon size={16} weight={meta.weight} className={`shrink-0 ${meta.className}`} />
              {k.formStatus[form.status!]}
            </span>
          )}
        </div>
      </div>
      {action && (
        <Button
          variant={action.variant}
          size="lg"
          className="w-full"
          onClick={() => onAction(k.formAction[action.key])}
        >
          {k.formAction[action.key]}
        </Button>
      )}
    </div>
  );
}
