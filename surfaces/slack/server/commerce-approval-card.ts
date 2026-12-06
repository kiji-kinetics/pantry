import { workspacePortalUrl } from "./portal-links";
/**
 * The one Slack card of a commerce change that waits for approval (Plan 56).
 *
 * The Case posts a fixed notice in the thread when an agent's commerce change
 * waits for an owner or admin. The Connector adds the buttons to that notice:
 * the notice's delivery identity names the action, so no model text can add a
 * button. The decision then updates this card, from Slack or from the Portal,
 * through the outcome delivery of the same action. The thread gets no second
 * message for it.
 *
 * The card's text is a summary and a status, with one blank line between them.
 * The summary holds typed facts of the change. The status is fixed text.
 */

import type {
  ActionLedgerEntry,
  LedgerCanonicalAction,
} from "@kiji-kinetics/authority/actors/action-ledger";
import { commerceActionApprovals } from "@kiji-kinetics/area-commerce-contract/server/action-approvals";
import type {
  ChangeSiteOriginsAction,
  CommerceActionPath,
  CommerceActionRequest,
  MenuPriceSide,
} from "@kiji-kinetics/area-commerce-contract/server/action-requests";
import { menuPriceChangeKind } from "@kiji-kinetics/control-api/portal/menu-price-details";
import { paymentRoutesText } from "@kiji-kinetics/control-api/portal/payment-accounts";
import { siteOriginsDifference } from "@kiji-kinetics/control-api/portal/site-origins-change";
import {
  webhookChangeTitle,
  webhookPreviousSecretText,
  webhookSecretNotice,
  webhookTopicsText,
} from "@kiji-kinetics/control-api/portal/webhook-change";
import type { CommerceChangeFacts } from "@kiji-kinetics/area-commerce/server/contract/approval-card-texts";
import type { Env } from "@kiji-kinetics/kernel/env";
import { decisionCardBlocks, type DecisionCardButton } from "./decision-card";
import { assertNever } from "@kiji-kinetics/std";

const CARD_PARTS = "\n\n";
/** Slack refuses a section with more text than this. */
const SECTION_TEXT_LIMIT = 3_000;

/** The click's action identity; its value is the action nonce. */
export const SLACK_COMMERCE_APPROVE_ACTION = "commerce_action_approve";
export const SLACK_COMMERCE_DECLINE_ACTION = "commerce_action_decline";

/** Where an owner or admin opens one action's approval card. */
export function commerceActionPortalUrl(
  env: Env,
  address: Readonly<{ organisationHandle: string; workspaceHandle: string }>,
  nonce: string,
): string {
  return workspacePortalUrl(
    env,
    address,
    `operations?commerceAction=${encodeURIComponent(nonce)}`,
  );
}

const NO_FACTS: CommerceChangeFacts = {
  title: null,
  fromPriceMinor: null,
  allowedRange: null,
};

/** The summary of one change: a bold first line, and its detail under it. */
export function commerceChangeSummary(
  change: CommerceActionRequest | CommerceActionPath,
  facts: CommerceChangeFacts,
): string {
  const titled = (label: string, fallback: string): string =>
    facts.title === null ? fallback : `${label}: ${facts.title}`;
  switch (change.kind) {
    case "adjust_offer_price":
      return summaryText(
        titled("Change price", "Change a listed price"),
        priceDetail(change.proposedPriceMinor, change.currency, facts),
      );
    case "publish_catalog_listing":
      return summaryText(
        titled("Publish listing", "Publish a catalog listing"),
        null,
      );
    case "update_product_description":
      return summaryText(
        titled("Update description", "Update a product description"),
        null,
      );
    case "attach_tracking":
      return summaryText("Attach a tracking number", change.trackingNumber);
    case "cancel_order":
      return summaryText("Cancel an order and refund it", null);
    case "install_merchant_plugin":
      return summaryText(
        `Install the "${change.title}" plugin`,
        `Version ${change.version}`,
      );
    case "refund_order":
      return change.providerRefundReference === undefined
        ? summaryText(
            "Refund an order",
            `Refund: ${formatMoney(change.amountMinor, change.currency)}`,
          )
        : summaryText(
            "Record a refund made in KOMOJU",
            `Refund: ${formatMoney(change.amountMinor, change.currency)} · KOMOJU refund ${change.providerRefundReference}`,
          );
    case "resolve_unplaced_capture":
      return summaryText(
        change.resolution === "refunded"
          ? "Mark a payment with no order as refunded"
          : "Mark a payment with no order as placed by hand",
        `Payment: ${formatMoney(change.amountMinor, change.currency)}`,
      );
    case "change_checkout_payment_routes":
      return summaryText(
        `Change the payment methods of the checkout "${change.profileName}"`,
        `${paymentRoutesText(change.before)} → ${paymentRoutesText(change.after)}`,
      );
    case "change_webhook_subscription":
      return summaryText(
        webhookChangeTitle(change.change.operation),
        [
          `${slackCode(change.change.url)} · ${webhookTopicsText(change.change.topics)}`,
          change.change.operation === "rotate_secret"
            ? webhookPreviousSecretText(change.change.keepPreviousSecretHours)
            : null,
          webhookSecretNotice(change.change),
        ]
          .filter((line) => line !== null)
          .join(" · "),
      );
    case "change_storefront_site_origins":
      return summaryText(
        `Change the sites of the storefront ${change.storefrontId}`,
        siteOriginsText(change),
      );
    case "publish_cafe_menu":
      return summaryText(
        `Publish the menu "${change.menu.name}"`,
        change.priceChanges.length === 0
          ? null
          : change.priceChanges.map(optionPriceText).join(" · "),
      );
    case "change_menu_price":
      return summaryText(
        menuPriceChangeKind(change) === "deal"
          ? `Deal on ${change.itemName}`
          : menuPriceChangeKind(change) === "end_deal"
            ? `End the deal on ${change.itemName}`
            : `Change the price of ${change.itemName}`,
        `${menuPriceText(change.before)} → ${menuPriceText(change.after)}`,
      );
    case "stock_operation":
      return summaryText("Change stock or purchasing", change.reason);
    case "submit_supplier_payout":
      return summaryText("Send a supplier payout", null);
    case "resume_supplier_payout_funding":
      return summaryText("Fund a supplier payout", null);
    default:
      return assertNever(change);
  }
}

/** The summary of an action whose approval notice the thread does not hold. */
export function commerceActionSummary(
  action: Pick<LedgerCanonicalAction, "verb" | "path">,
): string {
  const path = commerceActionApprovals.use().parseActionPath(action);
  return path.ok
    ? commerceChangeSummary(path.value, NO_FACTS)
    : summaryText("A commerce change", null);
}

function priceDetail(
  priceMinor: number,
  currency: string,
  facts: CommerceChangeFacts,
): string {
  const to = formatMoney(priceMinor, currency);
  const change =
    facts.fromPriceMinor === null
      ? `New price: ${to}`
      : `${formatMoney(facts.fromPriceMinor, currency)} → ${to}`;
  return facts.allowedRange === null
    ? change
    : `${change} (allowed range ${formatMoney(facts.allowedRange.minimumMinor, currency)} to ${formatMoney(facts.allowedRange.maximumMinor, currency)})`;
}

/** "¥600", or "¥500 (was ¥600)" for a deal. */
function menuPriceText(side: MenuPriceSide): string {
  const price = formatMoney(side.price.amountMinor, side.price.currency);
  return side.compareAtPrice === null
    ? price
    : `${price} (was ${formatMoney(side.compareAtPrice.amountMinor, side.compareAtPrice.currency)})`;
}

/** Plan 108: "Oat milk: 100 JPY → 120 JPY", or "Soy milk: 80 JPY (new)". */
function optionPriceText(
  change: Readonly<{
    option: string;
    before: Readonly<{ amountMinor: number; currency: string }> | null;
    after: Readonly<{ amountMinor: number; currency: string }>;
  }>,
): string {
  const after = formatMoney(change.after.amountMinor, change.after.currency);
  return change.before === null
    ? `${change.option}: ${after} (new)`
    : `${change.option}: ${formatMoney(change.before.amountMinor, change.before.currency)} → ${after}`;
}

function formatMoney(minor: number, currency: string): string {
  const digits =
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 0;
  const amount = (minor / 10 ** digits).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${amount} ${currency}`;
}

/** An address that Slack shows as text: it makes no link and reads no page. */
function slackCode(address: string): string {
  return `\`${address.replaceAll("`", "")}\``;
}

function siteOriginsText(change: ChangeSiteOriginsAction): string {
  const { added, removed } = siteOriginsDifference(change);
  return [
    ...added.map((site) => `Add ${slackCode(site)}`),
    ...removed.map((site) => `Remove ${slackCode(site)}`),
  ].join(" · ");
}

function summaryText(headline: string, detail: string | null): string {
  const first = `*${slackLine(headline)}*`;
  return detail === null ? first : `${first}\n${slackLine(detail)}`;
}

/** One line of Slack text: a merchant's title cannot mention or link. */
function slackLine(text: string): string {
  return text
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;");
}

/** The summary part of a card's text. */
export function commerceCardSummary(cardText: string): string {
  return cardText.split(CARD_PARTS, 1)[0] ?? cardText;
}

/** The text of a card that waits for a decision. */
export function commerceWaitingCardText(
  summary: string,
  slackMayApprove: boolean,
): string {
  return `${summary}${CARD_PARTS}${
    slackMayApprove
      ? "Nothing changes until an owner or admin approves it."
      : "Nothing changes until an owner or admin approves it under Operations in the Portal."
  }`;
}

/** The text of a card with the current state of its action. */
export function commerceActionCardText(
  summary: string,
  entry: ActionLedgerEntry,
): string {
  return `${summary}${CARD_PARTS}${commerceActionStatus(entry)}`;
}

function commerceActionStatus(entry: ActionLedgerEntry): string {
  switch (entry.state) {
    case "proposed":
    case "approval_requested":
      return "Nothing changes until an owner or admin approves it.";
    case "signed":
    case "executing":
    case "indeterminate":
      return `${approvedBy(entry)}. The provider has not confirmed the change yet. If this stays, click Check again.`;
    case "confirmed":
      return `${approvedBy(entry)}. Kiji Pantry made the change.`;
    case "failed":
      return `${approvedBy(entry)}, but the change failed. Nothing changed. See Operations in the Portal.`;
    case "rejected":
      return `${declinedBy(entry)}. Nothing changed.`;
    case "expired":
      return "This approval expired. Nothing changed.";
    default:
      return assertNever(entry);
  }
}

function approvedBy(
  entry: Pick<ActionLedgerEntry, "updatedAt"> &
    Readonly<{
      approval: Extract<ActionLedgerEntry, { state: "signed" }>["approval"];
    }>,
): string {
  const { approval } = entry;
  return approval.kind === "app_user" &&
    approval.authentication.kind === "slack_verified_link"
    ? `Approved by <@${approval.authentication.slackUserId}>, ${slackTime(entry.updatedAt)}`
    : `Approved in the Portal, ${slackTime(entry.updatedAt)}`;
}

function declinedBy(
  entry: Extract<ActionLedgerEntry, { state: "rejected" }>,
): string {
  const { authentication } = entry.rejection;
  return authentication.kind === "slack_verified_link"
    ? `Declined by <@${authentication.slackUserId}>, ${slackTime(entry.updatedAt)}`
    : `Declined in the Portal, ${slackTime(entry.updatedAt)}`;
}

/** A time that each reader sees in their own time zone. */
function slackTime(at: number): string {
  return `<!date^${Math.floor(at / 1_000)}^{time}|${new Date(at).toISOString()}>`;
}

/** The controls under a card's text. */
type CommerceCardControls =
  | Readonly<{ kind: "decide"; nonce: string; portalUrl: string | null }>
  | Readonly<{ kind: "check_again"; nonce: string; portalUrl: string | null }>
  | Readonly<{ kind: "details"; label: string; portalUrl: string | null }>;

/** The controls that an action's state gives its card. */
export function commerceCardControlsAfterDecision(
  entry: ActionLedgerEntry,
  portalUrl: string | null,
): CommerceCardControls {
  return entry.state === "signed" ||
    entry.state === "indeterminate" ||
    entry.state === "executing"
    ? { kind: "check_again", nonce: entry.action.nonce.value, portalUrl }
    : { kind: "details", label: "Details", portalUrl };
}

export function commerceCardBlocks(
  text: string,
  controls: CommerceCardControls,
): readonly Record<string, unknown>[] {
  return decisionCardBlocks(text.slice(0, SECTION_TEXT_LIMIT), [
    ...decisionButtons(controls),
    ...(controls.portalUrl === null
      ? []
      : [
          {
            kind: "link",
            actionId: "commerce_action_details",
            label: controls.kind === "details" ? controls.label : "Details",
            url: controls.portalUrl,
            primary: false,
          } as const,
        ]),
  ]);
}

function decisionButtons(
  controls: CommerceCardControls,
): readonly DecisionCardButton[] {
  switch (controls.kind) {
    case "decide":
      return [
        {
          kind: "answer",
          actionId: SLACK_COMMERCE_APPROVE_ACTION,
          label: "Approve",
          value: controls.nonce,
          primary: true,
          confirm: {
            title: "Approve this change?",
            text: "Kiji Pantry makes the change at once. Only an owner or admin can approve.",
            confirm: "Approve",
            deny: "Cancel",
          },
        },
        {
          kind: "answer",
          actionId: SLACK_COMMERCE_DECLINE_ACTION,
          label: "Decline",
          value: controls.nonce,
          primary: false,
          confirm: {
            title: "Decline this change?",
            text: "Kiji Pantry does not make the change. Only an owner or admin can decline.",
            confirm: "Decline",
            deny: "Cancel",
          },
        },
      ];
    case "check_again":
      return [
        {
          kind: "answer",
          actionId: SLACK_COMMERCE_APPROVE_ACTION,
          label: "Check again",
          value: controls.nonce,
          primary: false,
          confirm: null,
        },
      ];
    case "details":
      return [];
    default:
      return assertNever(controls);
  }
}
