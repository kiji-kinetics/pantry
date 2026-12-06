import type { CommerceSystemKind } from "@kiji-kinetics/contracts";
import type { CommerceProviderReceipt } from "@kiji-kinetics/control-api";
import React from "react";
import { CommerceActionTrace } from "./commerce-trace";
import { CafeMenuPublicationDetails } from "./cafe-menu-details";
import { MenuPriceChangeDetails } from "./menu-price-card";
import {
  CaptureResolutionDetails,
  OrderRefundDetails,
} from "./order-refund-details";
import { StockOperationCard } from "./stock-operation-details";
import { CheckoutRoutesDetails } from "./checkout-routes-details";
import {
  SiteOriginsDetails,
  WebhookChangeDetails,
} from "./engine-setting-details";
import type {
  CommerceActionDetails,
  MerchantPluginSettingDetails,
  CommerceActionRecord,
  MerchantPluginPreview,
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
  readonly approve: () => Promise<void>;
  readonly reject: () => Promise<void>;
  readonly execute: () => Promise<void>;
  readonly readPluginPreview: () => Promise<MerchantPluginPreview>;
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
  const terminal =
    input.action.state === "confirmed" || input.action.state === "failed";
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
        change={renderCommerceActionChange(
          input.action,
          // Only the members who may approve read the preview, and only
          // while it can still change their decision.
          input.canAct && awaitingDecision ? (
            <MerchantPluginPreviewPanel
              key={input.action.nonce}
              read={input.readPluginPreview}
            />
          ) : null,
          language,
        )}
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
      {terminal && input.canAct ? (
        <button
          type="button"
          className="secondary-button"
          onClick={runAsync.bind(null, input.execute)}
          disabled={input.disabled}
        >
          {messages.status.retrySlack}
        </button>
      ) : null}
    </section>
  );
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
    case "shopify":
      return "Shopify";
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
    case "change_webhook_subscription":
    case "change_storefront_site_origins":
    case "stock_operation":
    case "install_merchant_plugin":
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
  pluginPreview: React.ReactNode,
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
    case "cancel_order":
      return (
        <>
          <p className="action-summary">
            <span>{facts.refundAmount}</span>:{" "}
            <strong>
              <bdi>{formatCommerceActionAmount(action.amount, language)}</bdi>
            </strong>
          </p>
          <p className="action-guidance">
            {messages.cancellation[details.execution.kind]}
          </p>
          <dl className="action-change-facts">
            <div>
              <dt>{messages.refund}</dt>
              <dd>{messages.cancellation.refunds[details.refund]}</dd>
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
    case "change_webhook_subscription":
      return <WebhookChangeDetails details={details} />;
    case "change_storefront_site_origins":
      return <SiteOriginsDetails details={details} />;
    case "stock_operation":
      return <StockOperationCard details={details} />;
    case "install_merchant_plugin":
      // The rule in the merchant's words leads; the code that enforces it
      // follows, because the approval signs that exact code.
      return (
        <>
          <p className="action-summary">
            <strong>
              <bdi>{details.title}</bdi>
            </strong>
            : <bdi>{details.purpose}</bdi>
          </p>
          <dl className="action-change-facts">
            {details.settings.map((setting) => (
              <div key={setting.key}>
                <dt>
                  <bdi>{setting.description}</bdi>
                </dt>
                <dd>
                  <bdi>
                    {merchantPluginSettingText(setting.value, messages)}
                  </bdi>
                </dd>
              </div>
            ))}
          </dl>
          {details.functionSource === null ? null : (
            <pre className="action-plugin-source">
              <code>{details.functionSource}</code>
            </pre>
          )}
          {pluginPreview}
          {details.entityTypes.map((entityType) => (
            <p className="action-summary" key={entityType.typeId}>
              <span>{facts.addsRecords}</span>: <bdi>{entityType.label}</bdi> (
              <bdi>
                {entityType.attributes
                  .map((attribute) => attribute.label)
                  .join(", ")}
              </bdi>
              )
            </p>
          ))}
          {details.fields.map((field) => (
            <p
              className="action-summary"
              key={`${field.entityType}:${field.key}`}
            >
              <span>
                {field.entityType === "customer"
                  ? facts.keepsOn.customer
                  : field.entityType === "product"
                    ? facts.keepsOn.product
                    : facts.keepsOn.variant}
              </span>
              : <bdi>{field.description}</bdi> (<bdi>{field.valueKind}</bdi>)
            </p>
          ))}
          {details.commands.length === 0 ? null : (
            <p className="action-summary">
              <span>{facts.maySubmit}</span>:{" "}
              <bdi>{details.commands.join(", ")}</bdi>
            </p>
          )}
          {details.handlers.map((handler) => (
            <div key={handler.handlerId}>
              <p className="action-summary">
                <span>{facts.on}</span>{" "}
                <bdi>{handler.eventKinds.join(", ")}</bdi>
              </p>
              <pre className="action-plugin-source">
                <code>{handler.source}</code>
              </pre>
            </div>
          ))}
          {details.actions.map((action) => (
            <div key={action.actionId}>
              <p className="action-summary">
                <span>{facts.action}</span>: <bdi>{action.title}</bdi> (
                <bdi>{action.inputs.map((input) => input.key).join(", ")}</bdi>)
              </p>
              <pre className="action-plugin-source">
                <code>{action.source}</code>
              </pre>
            </div>
          ))}
        </>
      );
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

type PluginPreviewState =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "ready"; preview: MerchantPluginPreview }>
  | Readonly<{ kind: "unavailable" }>;

/**
 * The proposed checkout rule over the shop's recent checkouts, read when the
 * card opens: each refusal message with the number of checkouts it would
 * refuse, and each failure.
 */
function MerchantPluginPreviewPanel(input: {
  readonly read: () => Promise<MerchantPluginPreview>;
}): React.ReactNode {
  const messages = GOVERNED_ACTION_MESSAGES[useLanguage()].preview;
  const [state, setState] = React.useState<PluginPreviewState>({
    kind: "loading",
  });
  React.useEffect(readPluginPreviewOnce.bind(null, input.read, setState), [
    input.read,
  ]);
  switch (state.kind) {
    case "loading":
      return <p className="notice-text">{messages.checking}</p>;
    case "unavailable":
      return <p className="notice-text">{messages.unavailable}</p>;
    case "ready":
      break;
    default:
      return assertNever(state, "Unexpected portal state");
  }
  const preview = state.preview;
  if (preview.kind === "no_checkout_function") return null;
  if (preview.checkouts === 0)
    return <p className="action-summary">{messages.nothing}</p>;
  return (
    <div className="action-plugin-preview">
      <p className="action-summary">
        <span>{messages.recent}</span>
        {messages.ranOn(preview.checkouts)}
        {preview.refusals.length === 0 && preview.failures.length === 0
          ? messages.refusesNone
          : null}
      </p>
      {preview.refusals.length === 0 && preview.failures.length === 0 ? null : (
        <ul>
          {preview.refusals.map((refusal) => (
            <li key={`refusal:${refusal.message}`}>
              {messages.refuses(refusal.checkouts)} <bdi>{refusal.message}</bdi>
            </li>
          ))}
          {preview.failures.map((failure) => (
            <li key={`failure:${failure.reason}`}>
              {messages.failsOn(failure.checkouts)} <bdi>{failure.reason}</bdi>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function readPluginPreviewOnce(
  read: () => Promise<MerchantPluginPreview>,
  setState: (state: PluginPreviewState) => void,
): () => void {
  let open = true;
  read().then(
    (preview) => {
      if (open) setState({ kind: "ready", preview });
    },
    () => {
      if (open) setState({ kind: "unavailable" });
    },
  );
  return () => {
    open = false;
  };
}

function merchantPluginSettingText(
  value: MerchantPluginSettingDetails["value"],
  messages: GovernedActionText,
): string {
  if (Array.isArray(value)) return value.join(", ");
  return typeof value === "boolean"
    ? value
      ? messages.yes
      : messages.no
    : String(value);
}

/** One line for the provider's receipt: who settled the change, and when. */
function renderCommerceReceiptLine(
  receipt: CommerceProviderReceipt | null,
  messages: GovernedActionText,
): React.ReactNode {
  if (receipt === null) return null;
  const provider = commerceSourceLabel(receipt.provider);
  const at = formatCommerceTimestamp(receipt.observedAt);
  switch (receipt.status) {
    case "accepted":
    case "settled":
      return (
        <p className="action-receipt">
          {messages.status.receipt.confirmed(provider, at)}
        </p>
      );
    case "failed":
      return (
        <p className="action-receipt">
          {messages.status.receipt.refused(provider, at)}
        </p>
      );
    case "indeterminate":
      return (
        <p className="action-receipt">
          {messages.status.receipt.sent(provider, at)}
        </p>
      );
    default:
      return assertNever(receipt, "Unexpected portal state");
  }
}
