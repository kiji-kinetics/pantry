import type { ActionLedgerActivity } from "@kiji-kinetics/commerce-control-api/portal/agent-operations";
import {
  defineMessages,
  intlLocale,
  type Language,
} from "@kiji-kinetics/std/language";
import {
  webhookChangeTitle,
  type WebhookSubscriptionChange,
} from "@kiji-kinetics/control-api/portal/webhook-change";
import type {
  CommerceActionAmount,
  CommerceActionRecord,
} from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";

const WEBHOOK_TITLES_JA: Readonly<
  Record<WebhookSubscriptionChange["operation"], string>
> = {
  add: "Webhook を追加",
  restart: "Webhook を再開",
  rotate_secret: "Webhook のシークレットを変更",
  delete: "Webhook を削除",
};

/*
 * The title and the state of a governed commerce change, in each place that
 * shows one: the status band, the chat card and the approvals of Today and
 * Agents (Plan 101). A contract reads no Portal state, so each function takes
 * the language from its caller; English is the default.
 */
const MESSAGES = defineMessages({
  en: {
    titles: {
      "commerce.catalog.publish": "Publish catalog listing",
      "commerce.menu.publish": "Publish café menu",
      "commerce.menu.change_price": "Change a menu price",
      "commerce.order.refund": "Refund order",
      "commerce.order.record_provider_refund": "Record a refund made in KOMOJU",
      "commerce.unplaced_capture.resolve": "Resolve a payment with no order",
      "commerce.checkout.change_payment_routes":
        "Change the checkout's payment methods",
      "commerce.storefront.change_site_origins":
        "Change the sites of a storefront",
      "commerce.stock.receive": "Receive stock",
      "commerce.stock.count": "Correct stock",
      "commerce.production_request.create": "Request production",
      "commerce.production_request.advance": "Advance production request",
      "commerce.purchase_request.update": "Update purchase request",
      "commerce.order.cancel": "Cancel customer order",
      "commerce.fulfillment.attach_tracking": "Attach fulfillment tracking",
    },
    /** The engine's own words for a webhook change, which Slack shows too. */
    webhook: webhookChangeTitle,
    otherTitle: "Commerce change requiring approval",
    states: {
      proposed: "Needs approval",
      approval_requested: "Needs approval",
      signed: "Approved",
      executing: "Applying",
      confirmed: "Accepted",
      failed: "Failed",
      rejected: "Rejected",
      expired: "Expired",
      indeterminate: "Outcome unknown",
    },
    amountUnavailable: "Refund amount unavailable",
  },
  ja: {
    titles: {
      "commerce.catalog.publish": "商品の掲載を公開",
      "commerce.menu.publish": "カフェのメニューを公開",
      "commerce.menu.change_price": "メニューの価格を変更",
      "commerce.order.refund": "注文を返金",
      "commerce.order.record_provider_refund": "KOMOJU で行った返金を記録",
      "commerce.unplaced_capture.resolve": "注文のない決済を処理",
      "commerce.checkout.change_payment_routes":
        "チェックアウトの支払い方法を変更",
      "commerce.storefront.change_site_origins": "ストアフロントのサイトを変更",
      "commerce.stock.receive": "入荷を記録",
      "commerce.stock.count": "在庫を修正",
      "commerce.production_request.create": "製造を依頼",
      "commerce.production_request.advance": "製造依頼を進める",
      "commerce.purchase_request.update": "発注依頼を更新",
      "commerce.order.cancel": "お客様の注文をキャンセル",
      "commerce.fulfillment.attach_tracking": "追跡番号を追加",
    },
    webhook: (operation) => WEBHOOK_TITLES_JA[operation],
    otherTitle: "承認が必要な販売の変更",
    states: {
      proposed: "承認待ち",
      approval_requested: "承認待ち",
      signed: "承認済み",
      executing: "適用中",
      confirmed: "反映済み",
      failed: "失敗",
      rejected: "却下",
      expired: "期限切れ",
      indeterminate: "結果が不明",
    },
    amountUnavailable: "返金額を取得できません",
  },
});

const WEBHOOK_VERBS: Readonly<
  Record<string, WebhookSubscriptionChange["operation"]>
> = {
  "commerce.webhook.add": "add",
  "commerce.webhook.restart": "restart",
  "commerce.webhook.rotate_secret": "rotate_secret",
  "commerce.webhook.delete": "delete",
};

type ActionVerb = keyof (typeof MESSAGES)["en"]["titles"];

function isTitledVerb(verb: string): verb is ActionVerb {
  return Object.hasOwn(MESSAGES.en.titles, verb);
}

/**
 * Renders a minor-unit price for a reader deciding whether to approve it.
 *
 * The action carries minor units and a code, not a decimal, so the exponent
 * has to come from the locale data rather than a fixed divisor: JPY has none,
 * most currencies have two, and a few have three.
 */
export function formatOfferPrice(
  amountMinor: number,
  currency: string,
  language: Language,
): string {
  try {
    const format = new Intl.NumberFormat(intlLocale(language), {
      style: "currency",
      currency,
      currencyDisplay: "code",
    });
    const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
    return format.format(amountMinor / 10 ** digits);
  } catch {
    return `${amountMinor} ${currency}`;
  }
}

export function formatCommerceActionAmount(
  amount: CommerceActionAmount,
  language: Language,
): string {
  if (amount === null) return MESSAGES[language].amountUnavailable;
  try {
    return new Intl.NumberFormat(intlLocale(language), {
      style: "currency",
      currency: amount.currency,
      currencyDisplay: "code",
    }).format(amount.value);
  } catch {
    return `${amount.value} ${amount.currency}`;
  }
}

export function commerceActionTitle(verb: string, language: Language): string {
  const messages = MESSAGES[language];
  const operation = WEBHOOK_VERBS[verb];
  if (operation !== undefined) return messages.webhook(operation);
  return isTitledVerb(verb) ? messages.titles[verb] : messages.otherTitle;
}

export function commerceActionStateLabel(
  state: CommerceActionRecord["state"] | ActionLedgerActivity["state"],
  language: Language,
): string {
  return MESSAGES[language].states[state];
}
