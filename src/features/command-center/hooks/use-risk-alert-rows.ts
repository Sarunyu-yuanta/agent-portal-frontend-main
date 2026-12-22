"use client";

import { useCallback, useMemo, useState } from "react";
import { reportError } from "@/lib/report-error";
import { usePrivacy } from "@/features/shell/store/privacy-context";
import { useRiskAlertsResource } from "./use-risk-alerts";
import { useStoredIds } from "@/hooks/use-stored-ids";
import {
  buildRiskAlertRows,
  isRiskAlertId,
  openRiskAlerts,
  riskAckId,
  RISK_ACK_IDS_PREF,
  type RiskAlertRow,
} from "@/features/command-center/lib/risk-feed";
import type { RiskAlert } from "@/types/risk-alert";
import {
  acknowledgeRiskAlertRequest,
  riskAlertsEndpoint,
} from "@/features/command-center/api/command-center.api";

/** http mode: acknowledgements live on the backend (`RiskAlert.acknowledgedAs`). */
const ON_BACKEND = !riskAlertsEndpoint.isMock;
const NO_IDS = new Set<string>();

/**
 * Every risk finding across the book, ranked, with the acknowledgement store
 * attached.
 *
 * One definition rather than one per surface — the Command Center card and
 * `/command-center/risk-alerts` both need the same four pieces wired together
 * (the feed, the privacy flag that masks the names, the stored set, and a way
 * to write to it), and two wirings is exactly how one of them quietly stops
 * honouring an acknowledgement. `use-nba-rows` exists for the same reason, and
 * only after the two surfaces had already diverged.
 *
 * Acknowledgement is held in preferences rather than in a context because it is
 * a set of ids and nothing more. `useStoredIds` is `useSyncExternalStore` over
 * `localStorage` with a `storage` listener, so acknowledging on the full page
 * moves the card without a remount — and does so in another tab, which a React
 * context cannot. The one thing that would force a context is "รับทราบ" having
 * to record *who* and *when* for the compliance audit log; that is a server
 * record, and when it lands this is the file that changes.
 */
export function useRiskAlertRows(): {
  /** Not yet acknowledged. The only set either surface draws — the Command
   *  Center card and `/command-center/risk-alerts` now show the same rows. */
  rows: RiskAlertRow[];
  /**
   * Acknowledged, same ranking. **Nothing renders these right now.**
   *
   * The sub page used to fold them back in behind a "รวมรายการที่รับทราบแล้ว"
   * toggle and that toggle is gone. Kept here with {@link unacknowledge}
   * because the pair is what any undo would be built on — a restored archive,
   * or an action on the toast that confirms the acknowledgement — and because
   * reconstructing them means re-deriving `riskAckId`, which is the part with
   * the subtlety in it.
   */
  acknowledgedRows: RiskAlertRow[];
  isLoading: boolean;
  /** The feed's first load failed — show `ErrorState`, not an empty card. */
  error: Error | null;
  retry: () => void;
  /**
   * A no-op on a finding the IC may not close — see `RiskAlert.dismissible`.
   * Settles `false` when the backend did not record it: the row is back in the
   * list, and the caller tells the IC (Q-CC-08).
   */
  acknowledge: (alert: RiskAlert) => Promise<boolean>;
  /** The way back. Also unused at the moment — see `acknowledgedRows`. */
  unacknowledge: (alert: RiskAlert) => void;
} {
  const { data: alerts, isLoading, error, retry } = useRiskAlertsResource();
  const { isPrivate } = usePrivacy();
  const [storedIds, setStoredIds] = useStoredIds<string>(RISK_ACK_IDS_PREF, isRiskAlertId);
  // http mode: acknowledged here and not yet back from the backend's list.
  const [pending, setPending] = useState<Set<string>>(NO_IDS);
  const ackIds = useMemo(() => {
    if (!ON_BACKEND) return storedIds;
    const ids = new Set(pending);
    for (const alert of alerts) if (alert.acknowledgedAs) ids.add(alert.acknowledgedAs);
    return ids;
  }, [alerts, pending, storedIds]);

  const all = useMemo(
    () =>
      buildRiskAlertRows({
        alerts,
        acknowledgedIds: ackIds,
        isPrivate,
      }),
    [alerts, ackIds, isPrivate],
  );

  const rows = useMemo(() => openRiskAlerts(all), [all]);
  const acknowledgedRows = useMemo(() => all.filter((row) => row.acknowledged), [all]);

  const acknowledge = useCallback(
    (alert: RiskAlert) => {
      // The gate lives here, not only in the UI that hides the button: a
      // disabled control is a courtesy, not a control — the same position
      // `campaigns-context` takes about sharing unapproved material.
      if (!alert.dismissible) return Promise.resolve(true);
      const id = riskAckId(alert);
      if (!ON_BACKEND) {
        setStoredIds(new Set([...storedIds, id]));
        return Promise.resolve(true);
      }
      // Hidden at once; the backend records it (with who and when, for the
      // audit) and the next read of the list carries it.
      setPending((p) => new Set(p).add(id));
      return acknowledgeRiskAlertRequest(alert).then(
        () => {
          retry();
          return true;
        },
        (error: unknown) => {
          reportError("risk alerts: acknowledge", error);
          setPending((p) => {
            const next = new Set(p);
            next.delete(id);
            return next;
          });
          return false;
        },
      );
    },
    [storedIds, setStoredIds, retry],
  );

  const unacknowledge = useCallback(
    (alert: RiskAlert) => {
      const id = riskAckId(alert);
      // http mode has no undo on the backend (the contract records, it doesn't
      // withdraw) — only an acknowledgement still on its way can be taken back.
      if (ON_BACKEND) {
        setPending((p) => new Set([...p].filter((stored) => stored !== id)));
        return;
      }
      setStoredIds(new Set([...storedIds].filter((stored) => stored !== id)));
    },
    [storedIds, setStoredIds],
  );

  return { rows, acknowledgedRows, isLoading, error, retry, acknowledge, unacknowledge };
}
