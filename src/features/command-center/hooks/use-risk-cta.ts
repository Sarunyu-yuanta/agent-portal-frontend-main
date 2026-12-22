"use client";

import { useToasts } from "@/hooks/use-toasts";
import type { RiskAlertRow } from "@/features/command-center/lib/risk-feed";
import type { RiskAlert } from "@/types/risk-alert";
import { useT } from "@/i18n/I18nProvider";

/**
 * What the CTA on a risk finding does — mocked, and in one place.
 *
 * **This is a stand-in**, and so is the button that fires it — see
 * `RISK_CTA_LABEL`, which is Lorem Ipsum until somebody decides what a desk
 * can actually do from an alert. Pressing it raises a toast and stops there,
 * which is the honest shape for this app — the data
 * layer is local fixtures (`risk-mock-data`) and there is no case to file
 * against. When a backend exists, this hook is the one file that changes: both
 * surfaces already call `act(row)` and neither knows what it does.
 *
 * A hook rather than a component, because the Command Center card and
 * `/command-center/risk-alerts` each render their own rows *and* their own
 * `RiskAlertDetail`, and all four places have to agree about what the button
 * does. A `<RiskCtaButton>` owning its own toast would put a `Toaster` inside
 * every row of the list.
 *
 * Acknowledgement is deliberately not in here. That is a real state change
 * this app does persist (`RISK_ACK_IDS_PREF`), it already has its own path
 * through `useRiskAlertRows`, and folding a pretend action in beside a real
 * one is how a demo starts lying about which is which.
 */
export function useRiskCta() {
  const { toasts, addToast, removeToast } = useToasts();
  const t = useT();

  /** Fires the finding's one action. Takes the row, not the alert, so the
   *  confirmation can still name what it was fired on — the rule code and the
   *  client as the list shows them, masked when privacy mode is on.
   *
   *  The message is placeholder prose to match `RISK_CTA_LABEL`. It names the
   *  finding so the button is visibly wired to the row under it, and says
   *  nothing about what happened, because nothing did and nobody has decided
   *  what should. */
  const act = (row: RiskAlertRow) => {
    addToast({
      status: "information",
      multiline: true,
      message: t.commandCenter.risk.ctaToast(row.alert.ruleCode, row.displayName),
    });
  };

  /** Acknowledges through `acknowledge` and, when the backend did not record
   *  it, says so with a way to try again — the row is back in the list, and
   *  without this it came back silently (Q-CC-08). */
  const acknowledgeOrTell = (
    acknowledge: (alert: RiskAlert) => Promise<boolean>,
    alert: RiskAlert,
  ): void => {
    void acknowledge(alert).then((recorded) => {
      if (recorded) return;
      const id = addToast({
        status: "critical",
        message: t.commandCenter.risk.acknowledgeFailed,
        actionLabel: t.states.retry,
        onActionClick: () => {
          removeToast(id);
          acknowledgeOrTell(acknowledge, alert);
        },
      });
    });
  };

  return { act, acknowledgeOrTell, toasts, removeToast };
}
