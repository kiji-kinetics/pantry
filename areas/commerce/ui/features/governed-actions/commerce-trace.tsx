import type React from "react";
import {
  Check,
  Clock,
  LoaderCircle,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { assertNever } from "@kiji-kinetics/std";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
  TraceLine,
  TraceIcon,
  TraceTitle,
  TraceDescription,
  type TraceStatus,
} from "@kiji-kinetics/ui/trace";
import type { CommerceActionRecord } from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";
import "@kiji-kinetics/ui/operations-trace.css";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { GOVERNED_ACTION_MESSAGES } from "./governed-action-messages";

type Props = Readonly<{
  action: CommerceActionRecord;
  change: React.ReactNode;
  controls: React.ReactNode;
}>;

/** Reuses the governed action's exact state and the owner's existing decision controls. */
export function CommerceActionTrace({
  action,
  change,
  controls,
}: Props): React.ReactNode {
  const messages = useMessages(GOVERNED_ACTION_MESSAGES).trace;
  const status = actionStatus(action.state);
  const Icon = actionIcon(action.state);
  return (
    <Trace className="operations-trace" aria-label={messages.label}>
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine status="completed">
            <TraceIcon>
              <Check />
            </TraceIcon>
            <TraceTitle>{messages.recorded}</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent keepMounted>{change}</TraceCollapsibleContent>
      </TraceCollapsible>
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine status={status}>
            <TraceIcon spinning={status === "running"}>
              <Icon />
            </TraceIcon>
            <TraceTitle>{messages.titles[action.state]}</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent keepMounted>
          <p>{messages.guidance[action.state]}</p>
          <div className="operations-trace-actions">{controls}</div>
        </TraceCollapsibleContent>
      </TraceCollapsible>
      {action.receipt !== null && (
        <TraceCollapsible defaultOpen>
          <TraceCollapsibleTrigger>
            <TraceLine status={receiptStatus(action)}>
              <TraceIcon>
                <ShieldCheck />
              </TraceIcon>
              <TraceTitle>{messages.providerReceipt}</TraceTitle>
              <TraceDescription>
                {messages.receiptStatus[action.receipt.status]}
              </TraceDescription>
            </TraceLine>
          </TraceCollapsibleTrigger>
          <TraceCollapsibleContent keepMounted>
            <dl className="operations-trace-facts">
              <dt>{messages.provider}</dt>
              <dd>{action.receipt.provider}</dd>
              <dt>{messages.receipt}</dt>
              <dd>{action.receipt.receiptId}</dd>
              <dt>{messages.recordedAt}</dt>
              <dd>
                <time dateTime={action.receipt.observedAt}>
                  {new Date(action.receipt.observedAt).toLocaleString(
                    portalLocale(),
                  )}
                </time>
              </dd>
            </dl>
            {action.receipt.provider === "shopify" &&
              action.receipt.jobDone === false && <p>{messages.jobPending}</p>}
            {action.receipt.provider === "commerce" &&
              action.receipt.projectionKind === "commerce_order" && (
                <p>
                  {messages.refundAttempt(action.receipt.providerResource.id)}
                </p>
              )}
          </TraceCollapsibleContent>
        </TraceCollapsible>
      )}
    </Trace>
  );
}

function receiptStatus(action: CommerceActionRecord): TraceStatus {
  if (action.state === "indeterminate") return "pending";
  if (action.receipt?.status === "failed") return "error";
  if (action.receipt?.status === "indeterminate") return "pending";
  return "completed";
}
function actionStatus(state: CommerceActionRecord["state"]): TraceStatus {
  switch (state) {
    case "executing":
      return "running";
    case "confirmed":
      return "completed";
    case "failed":
      return "error";
    case "proposed":
    case "approval_requested":
    case "signed":
    case "rejected":
    case "expired":
    case "indeterminate":
      return "pending";
    default:
      return assertNever(state);
  }
}
function actionIcon(state: CommerceActionRecord["state"]): typeof Check {
  switch (state) {
    case "executing":
      return LoaderCircle;
    case "confirmed":
      return Check;
    case "failed":
    case "indeterminate":
      return TriangleAlert;
    case "signed":
      return ShieldCheck;
    case "proposed":
    case "approval_requested":
    case "rejected":
    case "expired":
      return Clock;
    default:
      return assertNever(state);
  }
}
