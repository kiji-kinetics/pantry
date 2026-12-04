import React from "react";
import {
  Button,
  Popover,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";

import type { RegisterMessages } from "./register-messages";
import {
  askOnSale,
  readAsksToday,
  recordAsk,
  withdrawAsk,
} from "./sold-out-ask-requests";

type AskMessages = RegisterMessages["sellOutAsks"];

/** The one write key of the popover: one ask or one undo at a time. */
const ASK = "ask";

/**
 * Plan 106: a tap on a sold-out key opens this popover. One tap on
 * "Customer asked" records one customer who asked for the product, with no
 * customer data; Undo takes the ask back for 5 seconds. The count is the
 * asks of today in the shop's time zone.
 */
export function SoldOutAskPopover(
  props: Readonly<{
    organisationId: string;
    variantId: string;
    title: string;
    disabled: boolean;
    messages: AskMessages;
    children: React.ReactNode;
  }>,
): React.ReactNode {
  return (
    <Popover.Root>
      <Popover.Trigger
        className="register-tile-add register-tile-sold-out"
        disabled={props.disabled}
        aria-label={props.messages.open(props.title)}
      >
        {props.children}
      </Popover.Trigger>
      <Popover.Popup className="register-ask-popup" side="bottom">
        <AskPanel
          organisationId={props.organisationId}
          variantId={props.variantId}
          title={props.title}
          messages={props.messages}
        />
      </Popover.Popup>
    </Popover.Root>
  );
}

/** The popup body. It mounts when the popover opens, so it reads then. */
function AskPanel(
  props: Readonly<{
    organisationId: string;
    variantId: string;
    title: string;
    messages: AskMessages;
  }>,
): React.ReactNode {
  const { organisationId, variantId, messages } = props;
  const [undoAskId, setUndoAskId] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const read = React.useCallback(
    (signal: AbortSignal) => readAsksToday(organisationId, variantId, signal),
    [organisationId, variantId],
  );
  const { read: count, reload } = useLatestRead(read);
  const change = useMutation(
    (withdrawn: string | null, idempotencyKey: string) =>
      withdrawn === null
        ? recordAsk(organisationId, variantId, idempotencyKey)
        : withdrawAsk(
            organisationId,
            variantId,
            withdrawn,
            idempotencyKey,
          ).then(() => null),
    () => reload(),
  );

  React.useEffect(() => {
    if (undoAskId === null) return;
    const timer = window.setTimeout(() => setUndoAskId(null), 5_000);
    return () => window.clearTimeout(timer);
  }, [undoAskId]);

  function send(withdrawn: string | null): void {
    setNotice(null);
    void change.run(ASK, withdrawn).then((outcome) => {
      if (outcome.kind === "done") {
        setUndoAskId(outcome.value);
        setNotice(outcome.value === null ? null : messages.recorded);
      } else if (outcome.kind === "failed") {
        setNotice(askOnSale(outcome.error) ? messages.onSale : messages.failed);
      }
    });
  }

  const busy = change.state(ASK).kind === "running";
  return (
    <>
      <Popover.Title>{messages.title(props.title)}</Popover.Title>
      <Popover.Description aria-live="polite">
        {messages.count(count.kind === "ready" ? count.value : null)}
      </Popover.Description>
      <div className="register-ask-actions">
        <Button variant="primary" disabled={busy} onClick={() => send(null)}>
          {messages.customerAsked}
        </Button>
        {undoAskId === null ? null : (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => send(undoAskId)}
          >
            {messages.undo}
          </Button>
        )}
      </div>
      {notice === null && count.kind !== "failed" ? null : (
        <p className="register-ask-notice" role="status">
          {notice ?? messages.failed}
        </p>
      )}
    </>
  );
}
