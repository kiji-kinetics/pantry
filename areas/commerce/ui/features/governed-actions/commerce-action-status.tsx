import type { CommerceSystemKind } from "@kiji-kinetics/contracts";
import type { CommerceProviderReceipt } from "@kiji-kinetics/control-api";
import type { CommerceActionSlackNotice } from "@kiji-kinetics/commerce-control-api";
import React from "react";
import { CommerceActionTrace } from "./commerce-trace";
import { CafeMenuPublicationDetails } from "./cafe-menu-details";
import { MenuPriceChangeDetails } from "./menu-price-card";
import {
  CaptureResolutionDetails,
  OrderRefundDetails,
} from "./order-refund-details";
import { StockOperationCard } from "./stock-operation-details";
import { CheckoutDesignDetails } from "./checkout-design-details";
import { CheckoutRoutesDetails } from "./checkout-routes-details";
import type {
  CommerceActionDetails,
  CommerceActionRecord,
} from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";
import {
  formatCommerceActionAmount,
  formatOfferPrice,
  commerceActionStateLabel,
  commerceActionTitle,
} from "@kiji-kinetics/area-commerce-contract/ui/features/governed-actions/commerce";
import { runAsync } from "@kiji-kinetics/area-organisation-contract/ui/pages/agent-console-shared";
import { DecisionButtons } from "@kiji-kinetics/ui/index";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import type { Language } from "@kiji-kinetics/std/language";
import {
  governedActionAllow,
  governedActionRefusal,
} from "@kiji-kinetics/area-commerce-contract/ui/features/governed-actions/decision-labels";
import {
  GOVERNED_ACTION_MESSAGES,
  type GovernedActionText,
} from "./governed-action-messages";
import {
  commerceSourceLabel,
  formatCommerceTimestamp,
} from "../commerce/entity-plane/presentation";
import { assertNever } from "@kiji-kinetics/std";

export function CommerceActionStatus(input: {
  readonly action: CommerceActionRecord;
  /** What the action's Slack notice came to, as the server last said. */
  readonly notice: CommerceActionSlackNotice;
  readonly approve: () => Promise<void>;
  readonly reject: () => Promise<void>;
  readonly execute: () => Promise<void>;
  readonly canAct: boolean;
  readonly disabled: boolean;
}): React.ReactNode {
  const language = useLanguage();
  const messages = GOVERNED_ACTION_MESSAGES[language];
  const heading = React.useRef<HTMLHeadingElement>(null);
  React.useLayoutEffect(focusCommerceAction.bind(null, heading), [
    input.action.nonce,
  ]);
  const awaitingDecision =
    input.action.state === "proposed" ||
    input.action.state === "approval_requested";
  const executable = input.action.state === "signed";
  const reconcilable = input.action.state === "indeterminate";
  return (
    <section className="portal-band commerce-action-status" aria-live="polite">
      <div className="action-status-heading">
        <div>
          <h2 ref={heading} tabIndex={-1}>
            {commerceActionTitle(input.action.verb, language)}
          </h2>
        </div>
        <span className={`action-state action-state-${input.action.state}`}>
          {commerceActionStateLabel(input.action.state, language)}
        </span>
      </div>
      <p className="action-summary">
        {commerceActionDetailSummary(input.action.details, language)}
      </p>
      <p className="action-authority">
        {messages.status.authority(
          commerceActionAuthorityName(input.action.commerceSystem, messages),
        )}
      </p>
      <CommerceActionTrace
        key={input.action.nonce}
        action={input.action}
        change={renderCommerceActionChange(input.action, language)}
        controls={
          <>
            {!input.canAct && (awaitingDecision || executable) ? (
              <p className="notice-text">{messages.ownerOrAdmin}</p>
            ) : null}
            {awaitingDecision && input.canAct ? (
              <ActionDecisionControls
                approve={input.approve}
                reject={input.reject}
                disabled={input.disabled}
                language={language}
              />
            ) : null}
            {executable && input.canAct ? (
              <button
                type="button"
                onClick={runAsync.bind(null, input.execute)}
                disabled={input.disabled}
              >
                {governedActionAllow(language).apply}
              </button>
            ) : null}
            {reconcilable && input.canAct ? (
              <button
                type="button"
                onClick={runAsync.bind(null, input.execute)}
                disabled={input.disabled}
              >
                {messages.status.reconcile}
              </button>
            ) : null}
          </>
        }
      />
      {renderCommerceReceiptLine(input.action.receipt, messages)}
      <SlackNoticeLine
        notice={input.notice}
        send={input.canAct ? input.execute : null}
        disabled={input.disabled}
        messages={messages}
      />
    </section>
  );
}

/**
 * The Slack notice of a decided action: one quiet line when it went out. When
 * it did not, the reason, what to fix, and a button that sends it again. The
 * run of the action answers each send again with the same receipt, so a
 * second click posts no second message.
 */
function SlackNoticeLine(props: {
  readonly notice: CommerceActionSlackNotice;
  readonly send: (() => Promise<void>) | null;
  readonly disabled: boolean;
  readonly messages: GovernedActionText;
}): React.ReactNode {
  const slack = props.messages.status.slack;
  switch (props.notice.state) {
    case "none":
      return null;
    case "sent":
      return <p className="action-receipt notice-text">{slack.sent}</p>;
    case "waiting":
    case "refused":
      return (
        <div className="action-slack-notice" role="status">
          <p className="notice notice-warning">
            {slack.missing} {slackNoticeReason(props.notice, slack.reasons)}
          </p>
          {props.send === null ? null : (
            <button
              type="button"
              className="secondary-button"
              onClick={runAsync.bind(null, props.send)}
              disabled={props.disabled}
            >
              {slack.send}
            </button>
          )}
        </div>
      );
    default:
      return assertNever(props.notice, "Unexpected portal state");
  }
}

/** What to fix, from the reason of Slack or of the Connector. */
function slackNoticeReason(
  notice: Extract<CommerceActionSlackNotice, { state: "waiting" | "refused" }>,
  reasons: GovernedActionText["status"]["slack"]["reasons"],
): string {
  switch (notice.reason) {
    case "not_in_channel":
      return reasons.notInChannel;
    case "channel_not_found":
    case "is_archived":
    case "operations_destination_invalid":
      return reasons.channelGone;
    case "invalid_auth":
    case "not_authed":
    case "token_revoked":
    case "token_expired":
    case "account_inactive":
    case "missing_scope":
    case "connector_credential_unavailable":
      return reasons.connection;
    default:
      return notice.state === "waiting"
        ? reasons.noAnswer
        : reasons.other(notice.reason);
  }
}

function ActionDecisionControls(props: {
  readonly approve: () => Promise<void>;
  readonly reject: () => Promise<void>;
  readonly disabled: boolean;
  readonly language: Language;
}): React.ReactNode {
  return (
    <DecisionButtons
      className="button-row"
      groupLabel={GOVERNED_ACTION_MESSAGES[props.language].status.decisionGroup}
      disabled={props.disabled}
      allow={{
        label: governedActionAllow(props.language).approve,
        onSelect: runAsync.bind(null, props.approve),
      }}
      refuse={governedActionRefusal({
        onSelect: runAsync.bind(null, props.reject),
        className: "secondary-button",
        language: props.language,
      })}
    />
  );
}

function commerceSystemName(system: CommerceSystemKind): string {
  switch (system) {
    case "builtin_commerce":
      return "Kiji Checkout";
    default:
      return assertNever(system, "Unexpected portal state");
  }
}

function commerceActionAuthorityName(
  authority: CommerceActionRecord["commerceSystem"],
  messages: GovernedActionText,
): string {
  switch (authority.kind) {
    case "commerce_system":
      return commerceSystemName(authority.system);
    case "integration_account":
      return messages.status.connectedAccount;
    default:
      return assertNever(authority, "Unexpected portal state");
  }
}

/** What a governed change does, in one sentence of the Portal's language. */
export function commerceActionDetailSummary(
  details: CommerceActionDetails,
  language: Language = portalLanguage(),
): string {
  const summary = GOVERNED_ACTION_MESSAGES[language].summary;
  switch (details.kind) {
    case "refund_order":
      return details.providerRefundReference === null
        ? summary.refundToPayment
        : summary.refundRecorded;
    case "resolve_unplaced_capture":
      return details.resolution === "refunded"
        ? summary.captureRefunded
        : summary.captureOrdered;
    case "publish_catalog_listing":
    case "update_product_description":
    case "cancel_order":
    case "attach_tracking":
    case "patch_commerce_list_entry":
    case "adjust_offer_price":
    case "publish_cafe_menu":
    case "change_menu_price":
    case "change_checkout_payment_routes":
    case "change_checkout_design":
    case "stock_operation":
      return summary[details.kind];
    default:
      return assertNever(details, "Unexpected portal state");
  }
}

function focusCommerceAction(
  heading: React.RefObject<HTMLHeadingElement | null>,
): void {
  heading.current?.focus({ preventScroll: true });
  heading.current
    ?.closest("section")
    ?.scrollIntoView({ block: "start", behavior: "auto" });
}

export function renderCommerceActionChange(
  action: CommerceActionRecord,
  language: Language = portalLanguage(),
): React.ReactNode {
  const messages = GOVERNED_ACTION_MESSAGES[language];
  const { facts } = messages;
  const details = action.details;
  switch (details.kind) {
    case "publish_catalog_listing":
      return (
        <dl className="action-change-facts">
          <div>
            <dt>{facts.product}</dt>
            <dd>
              <code>{details.productId}</code> · {messages.revision}{" "}
              {details.productRevision}
            </dd>
          </div>
          <div>
            <dt>{facts.variant}</dt>
            <dd>
              <code>{details.variantId}</code> · {messages.revision}{" "}
              {details.variantRevision}
            </dd>
          </div>
          <div>
            <dt>{messages.offer}</dt>
            <dd>
              <code>{details.offerId}</code> · {messages.revision}{" "}
              {details.offerRevision}
            </dd>
          </div>
          <div>
            <dt>{facts.salesChannel}</dt>
            <dd>
              <code>{details.salesChannelId}</code> · {messages.revision}{" "}
              {details.salesChannelRevision}
            </dd>
          </div>
        </dl>
      );
    case "update_product_description":
      return (
        <dl className="action-change-facts">
          <div>
            <dt>{facts.newDescription}</dt>
            <dd>{details.description || facts.noDescription}</dd>
          </div>
        </dl>
      );
    case "cancel_order": {
      // A counter sale that is refunded already gets no second refund.
      const noRefund =
        details.execution.kind === "commerce_counter_sale" &&
        details.execution.refundWay === "none";
      return (
        <>
          {noRefund ? null : (
            <p className="action-summary">
              <span>{facts.refundAmount}</span>:{" "}
              <strong>
                <bdi>{formatCommerceActionAmount(action.amount, language)}</bdi>
              </strong>
            </p>
          )}
          <p className="action-guidance">
            {details.execution.kind === "commerce_counter_sale"
              ? messages.cancellation.counterSale[details.execution.refundWay]
              : messages.cancellation[details.execution.kind]}
          </p>
          <dl className="action-change-facts">
            <div>
              <dt>{messages.refund}</dt>
              <dd>
                {
                  messages.cancellation.refunds[
                    noRefund ? "none" : details.refund
                  ]
                }
              </dd>
            </div>
            <div>
              <dt>{facts.restockItems}</dt>
              <dd>{details.restock ? messages.yes : messages.no}</dd>
            </div>
            <div>
              <dt>{facts.notifyCustomer}</dt>
              <dd>{details.notifyCustomer ? messages.yes : messages.no}</dd>
            </div>
            <div>
              <dt>{messages.reason}</dt>
              <dd>{messages.cancellation.reasons[details.reason]}</dd>
            </div>
          </dl>
        </>
      );
    }
    case "attach_tracking":
      return (
        <dl className="action-change-facts">
          <div>
            <dt>{facts.tracking}</dt>
            <dd>
              <code>{details.trackingNumber}</code>
            </dd>
          </div>
          <div>
            <dt>{facts.fulfillment}</dt>
            <dd>
              <code>{details.fulfillmentId}</code>
            </dd>
          </div>
          <div>
            <dt>{facts.shipment}</dt>
            <dd>
              <code>{details.shipmentId}</code>
            </dd>
          </div>
          <div>
            <dt>{facts.batch}</dt>
            <dd>
              <code>{details.batchId}</code>
            </dd>
          </div>
        </dl>
      );
    case "patch_commerce_list_entry":
      return (
        <dl className="action-change-facts">
          <div>
            <dt>{facts.list}</dt>
            <dd>
              <code>{details.listId}</code>
            </dd>
          </div>
          <div>
            <dt>{facts.entry}</dt>
            <dd>
              <code>{details.entryId}</code>
            </dd>
          </div>
          <div>
            <dt>{facts.entryRevision}</dt>
            <dd>{details.expectedRevision}</dd>
          </div>
          <div>
            <dt>{facts.listRevision}</dt>
            <dd>{details.expectedListRevision}</dd>
          </div>
        </dl>
      );
    case "publish_cafe_menu":
      return <CafeMenuPublicationDetails details={details} />;
    case "change_menu_price":
      return <MenuPriceChangeDetails details={details} />;
    case "refund_order":
      return <OrderRefundDetails details={details} />;
    case "resolve_unplaced_capture":
      return <CaptureResolutionDetails details={details} />;
    case "change_checkout_payment_routes":
      return <CheckoutRoutesDetails details={details} />;
    case "change_checkout_design":
      return <CheckoutDesignDetails details={details} />;
    case "stock_operation":
      return <StockOperationCard details={details} />;
    case "adjust_offer_price":
      // The new price is the whole decision here, so it leads.
      return (
        <>
          <p className="action-summary">
            <span>{facts.newPrice}</span>:{" "}
            <strong>
              <bdi>
                {formatOfferPrice(
                  details.proposedPriceMinor,
                  details.currency,
                  language,
                )}
              </bdi>
            </strong>
          </p>
          <dl className="action-change-facts">
            <div>
              <dt>{messages.offer}</dt>
              <dd>
                <code>{details.offerId}</code>
              </dd>
            </div>
            <div>
              <dt>{facts.offerRevision}</dt>
              <dd>{details.expectedOfferRevision}</dd>
            </div>
            <div>
              <dt>{facts.allowanceRevision}</dt>
              <dd>{details.expectedPolicyRevision}</dd>
            </div>
          </dl>
        </>
      );
    default:
      return assertNever(details, "Unexpected portal state");
  }
}

/** One line for the provider's receipt: who settled the change, and when. */
function renderCommerceReceiptLine(
  receipt: CommerceProviderReceipt | null,
  messages: GovernedActionText,
): React.ReactNode {
  if (receipt === null) return null;
  const provider = commerceSourceLabel(receipt.provider);
  const at = formatCommerceTimestamp(receipt.observedAt);
  return (
    <p className="action-receipt">
      {messages.status.receipt.confirmed(provider, at)}
    </p>
  );
}
