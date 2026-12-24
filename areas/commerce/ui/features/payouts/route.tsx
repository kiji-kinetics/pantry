import React from "react";
import { toast } from "sonner";

import { ControlApiError } from "@kiji-kinetics/control/portal/control-client";
import {
  formatAbsoluteTime,
  formatMoneyMinor,
  humanizeIdentifier,
} from "@kiji-kinetics/ui/formatting";
import { RecoverableError } from "@kiji-kinetics/ui/page-components";
import { ViewSwitch } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import {
  needsOperator,
  payoutGuidance,
  readPayoutExceptions,
  readUnresolvedPayouts,
  supplierPayoutAuditPath,
} from "./api";
import type { PayoutMutationTransport } from "@kiji-kinetics/area-commerce-contract/ui/features/payouts/transport";
import type {
  PayoutAuditEvent,
  SupplierPayout,
} from "@kiji-kinetics/control-api/portal/payouts";
import {
  PayoutReadPermission,
  type PayoutReadAccess,
  type PayoutReadRole,
} from "./read-permission";
import { PayoutTimeline } from "./payout-lanes";
import { PAYOUT_MESSAGES, type PayoutText } from "./payout-messages";
import "./styles.css";

function payoutViews(text: PayoutText["supplier"]) {
  return [
    { view: "queue", name: text.views.queue },
    { view: "timeline", name: text.views.timeline },
  ] as const;
}

type PayoutsState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed"; message: string }>
  /** No payout read grant admits this person, so the figures stay hidden. */
  | Readonly<{ kind: "not_permitted" }>
  | Readonly<{
      kind: "ready";
      payouts: readonly SupplierPayout[];
      exceptions: readonly PayoutAuditEvent[];
    }>;

/**
 * Money on its way out of the merchant.
 *
 * The default view is the work queue, not a ledger: everything whose outcome
 * Pantry does not yet know. A settled payout needs nobody's attention, and
 * putting it in the same list as an unresolved one buries the thing that does.
 *
 * No approval or send control lives here. Approving is a separate act by a
 * separate person and belongs on its own surface with the full economics in
 * front of the approver; a one-click approve in a list is how someone
 * authorizes a number they did not read.
 */
export function SupplierPayoutsPanel(props: {
  readonly organisationId: string;
  readonly workspaceName: string;
  /** The role whose payout reads this person may allow, or null. */
  readonly accessRole: PayoutReadRole | null;
  readonly access: PayoutReadAccess;
  readonly mutate: PayoutMutationTransport;
  /** In a tab that names it: the heading is for screen readers only. */
  readonly inTab?: boolean;
  /** Whether this person may read payouts, and how many wait on someone. */
  readonly onStatus?: (
    status: Readonly<{ readable: boolean; attention: number }>,
  ) => void;
}): React.ReactNode {
  const messages = useMessages(PAYOUT_MESSAGES);
  const text = messages.supplier;
  const [state, setState] = React.useState<PayoutsState>({ kind: "loading" });
  const { onStatus } = props;
  React.useEffect(() => {
    onStatus?.(payoutPanelStatus(state, props.accessRole !== null));
  }, [onStatus, state, props.accessRole]);
  const [asking, setAsking] = React.useState(false);
  const [reads, setReads] = React.useState(0);
  const [display, setDisplay] = React.useState<"queue" | "timeline">("queue");

  React.useEffect(
    loadPayoutsEffect.bind(null, props.organisationId, setState),
    [props.organisationId, reads],
  );
  const closePrompt = React.useCallback(() => setAsking(false), []);
  const readAgain = React.useCallback(() => {
    setAsking(false);
    setReads((count) => count + 1);
  }, []);

  if (state.kind === "loading") {
    return (
      <section className="payout-panel payout-panel-quiet">
        {text.loading}
      </section>
    );
  }
  if (state.kind === "failed") {
    return (
      <RecoverableError
        message={state.message}
        action={
          <button type="button" onClick={readAgain}>
            {text.retry}
          </button>
        }
      />
    );
  }
  if (state.kind === "not_permitted") {
    // Most people on the Suppliers page never need payouts; only the people
    // who manage access are told why the panel is missing, and may allow it.
    if (props.accessRole === null) return null;
    return (
      <section className="payout-panel payout-panel-quiet payout-panel-hidden">
        <span>{text.hidden}</span>
        <button
          type="button"
          className="secondary-button"
          onClick={() => setAsking(true)}
        >
          {text.allowReads}
        </button>
        <PayoutReadPermission
          organisationId={props.organisationId}
          workspaceName={props.workspaceName}
          role={props.accessRole}
          access={props.access}
          open={asking}
          onClose={closePrompt}
          onAllowed={readAgain}
        />
      </section>
    );
  }
  const displaySwitch = (
    <ViewSwitch
      label={text.showAs}
      value={display}
      views={payoutViews(text)}
      onChange={setDisplay}
    />
  );
  if (
    display === "queue" &&
    state.payouts.length === 0 &&
    state.exceptions.length === 0
  ) {
    return (
      <section className="payout-panel payout-panel-quiet payout-panel-hidden">
        <span>{text.noneOutstanding}</span>
        {displaySwitch}
      </section>
    );
  }

  const waiting = state.payouts.filter(needsOperator);
  // These stay in both views: a person on the timeline still needs to know.
  const heading = (
    <header className="payout-panel-heading">
      <h2 className={props.inTab === true ? "visually-hidden" : undefined}>
        {text.heading}
      </h2>
      <div className="payout-panel-badges">
        {displaySwitch}
        {state.exceptions.length === 0 ? null : (
          <span className="payout-badge payout-badge-attention">
            {text.conflicts(state.exceptions.length)}
          </span>
        )}
        {waiting.length === 0 ? null : (
          <span className="payout-badge payout-badge-attention">
            {text.waitingOnSomeone(waiting.length)}
          </span>
        )}
      </div>
    </header>
  );
  if (display === "timeline") {
    return (
      <section className="payout-panel">
        {heading}
        <PayoutTimeline organisationId={props.organisationId} />
      </section>
    );
  }
  return (
    <section className="payout-panel">
      {heading}
      {state.exceptions.length === 0 ? null : (
        <PayoutExceptions events={state.exceptions} />
      )}
      <ul className="payout-list">
        {state.payouts.map((payout) => (
          <li key={payout.payoutId} className="payout-row">
            <div className="payout-row-identity">
              <span className="payout-row-supplier">{payout.supplierId}</span>
              <span className="payout-row-amount">
                {formatMoneyMinor(payout.recipientAmountMinor, payout.currency)}
              </span>
            </div>
            <p className="payout-row-state">
              <span className={`payout-badge payout-badge-${toneFor(payout)}`}>
                {text.states[payout.state]}
              </span>
              {/* "Needs approval" already says that it is not approved. */}
              {payout.approved || payout.state === "approval_pending" ? null : (
                <span className="payout-badge payout-badge-quiet">
                  {text.notApproved}
                </span>
              )}
              {payoutGuidance(payout)}
            </p>
            <p className="payout-row-detail">
              {railLabel(payout.rail)} · {messages.payable(payout.payableId)} ·{" "}
              <a
                href={supplierPayoutAuditPath(
                  props.organisationId,
                  payout.payoutId,
                )}
              >
                {messages.downloadAudit}
              </a>
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PayoutExceptions(props: {
  readonly events: readonly PayoutAuditEvent[];
}): React.ReactNode {
  const text = useMessages(PAYOUT_MESSAGES).supplier;
  return (
    <section
      className="payout-exceptions"
      aria-labelledby="payout-exceptions-title"
    >
      <div>
        <h3 id="payout-exceptions-title">{text.exceptionsTitle}</h3>
        <p>{text.exceptionsDetail}</p>
      </div>
      <ul className="payout-exception-list">
        {props.events.map((event) => renderPayoutException(event, text))}
      </ul>
    </section>
  );
}

function renderPayoutException(
  event: PayoutAuditEvent,
  text: PayoutText["supplier"],
): React.ReactNode {
  return (
    <li
      key={`${event.providerEventId}:${event.cursor}`}
      className="payout-exception-row"
    >
      <div className="payout-row-identity">
        <span className="payout-row-supplier">
          {observationText(text, event.observationKind)}
        </span>
        <span className="payout-row-amount">
          {formatMoneyMinor(event.amountMinor, event.currency)}
        </span>
      </div>
      <span className="payout-row-detail">
        {railLabel(event.rail)} · {event.targetId} ·{" "}
        {formatAbsoluteTime(event.occurredAt)}
      </span>
      <span className="payout-row-detail">
        {text.providerEvent(event.providerEventId)}
      </span>
    </li>
  );
}

/** What the bank reports, in the words of the payout states. */
function observationText(text: PayoutText["supplier"], kind: string): string {
  const states: Readonly<Record<string, string>> = text.states;
  return states[kind] ?? humanizeIdentifier(kind);
}

function toneFor(
  payout: SupplierPayout,
): "settled" | "moving" | "attention" | "quiet" {
  switch (payout.state) {
    case "settled":
      return "settled";
    case "submitting":
    case "provider_pending":
    case "return_pending":
    case "reversal_pending":
      return "moving";
    case "approval_pending":
    case "provider_action_required":
    case "indeterminate":
    case "failed":
    case "returned":
    case "reversed":
      return "attention";
    case "approved":
    case "cancelled":
      return "quiet";
  }
}

function railLabel(rail: SupplierPayout["rail"]): string {
  return rail === "gmo_aozora_private" ? "GMO Aozora" : "Wise";
}

function loadPayoutsEffect(
  organisationId: string,
  setState: (state: PayoutsState) => void,
): () => void {
  setState({ kind: "loading" });
  let cancelled = false;
  Promise.all([
    readUnresolvedPayouts(organisationId),
    readPayoutExceptions(organisationId),
  ]).then(
    (loaded) => {
      if (!cancelled)
        setState({
          kind: "ready",
          payouts: loaded[0],
          exceptions: loaded[1].events,
        });
    },
    (cause: unknown) => {
      if (cancelled) return;
      if (
        cause instanceof ControlApiError &&
        cause.kind === "supplier_payout_read_unavailable"
      ) {
        setState({ kind: "not_permitted" });
        return;
      }
      const message =
        cause instanceof Error
          ? cause.message
          : PAYOUT_MESSAGES[portalLanguage()].supplier.unavailable;
      setState({ kind: "failed", message });
      toast.error(message);
    },
  );
  return () => {
    cancelled = true;
  };
}

/**
 * A person who may not read payouts and cannot allow the reads has nothing
 * to see in the Payouts tab. A payout waits on someone when it needs an
 * operator, and an evidence conflict always does.
 */
function payoutPanelStatus(
  state: PayoutsState,
  canAllowReads: boolean,
): Readonly<{ readable: boolean; attention: number }> {
  if (state.kind === "not_permitted")
    return { readable: canAllowReads, attention: 0 };
  if (state.kind !== "ready") return { readable: true, attention: 0 };
  return {
    readable: true,
    attention:
      state.payouts.filter(needsOperator).length + state.exceptions.length,
  };
}
