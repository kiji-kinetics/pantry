import type {
  CommerceClientError,
  CommerceBuyerOrderV1,
  CommerceBuyerPaymentDisputeStatusV1,
  CommerceBuyerSessionV4,
} from "@kiji-kinetics/commerce-client";
import type { VariantBy } from "@kiji-kinetics/type-utils";
import { assertNever } from "@kiji-kinetics/std";
import type { Language } from "@kiji-kinetics/std/language";
import type {
  BuyerContactPolicy,
  BuyerFulfillment,
  BuyerTimelineItem,
  CafeInterfaceCopy,
  ShippingCountryCode,
  StorefrontConfiguration,
  StorefrontFailure,
  StorefrontState,
} from "./storefront-types.ts";
import { locationHasOrderAccessIntent } from "./checkout-recovery.ts";
import { cafeInterfaceCopy, money } from "./storefront-basket.tsx";
import type { OrderStatusPresentation } from "./order-page.tsx";

export function configurationFulfillment(
  config: StorefrontConfiguration,
): BuyerFulfillment {
  switch (config.kind) {
    case "cafe":
      return "pickup";
    case "shipping":
      return "shipping";
  }
}

export function profileAllowsFulfillment(
  session: CommerceBuyerSessionV4,
  fulfillment: BuyerFulfillment,
): boolean {
  switch (session.checkoutProfileConfiguration.fulfillmentPolicy.kind) {
    case "pickup_only":
      return fulfillment === "pickup";
    case "shipping_only":
      return fulfillment === "shipping";
    case "buyer_choice":
      return true;
    default:
      return assertNever(
        session.checkoutProfileConfiguration.fulfillmentPolicy,
        "Unhandled storefront state",
      );
  }
}

export function buyerContactPolicy(
  session: CommerceBuyerSessionV4,
): BuyerContactPolicy {
  return session.checkoutProfileConfiguration.buyerPolicy.requiredContact;
}

export function buyerPhoneIsVisible(policy: BuyerContactPolicy): boolean {
  return policy !== "email_required";
}

export function buyerPhoneIsRequired(policy: BuyerContactPolicy): boolean {
  return policy === "email_and_phone_required";
}

type FailureViewCopy = Readonly<{ title: string; action: string }>;

export function failureViewCopy(
  kind: StorefrontConfiguration["kind"],
  language: Language,
  failure: StorefrontFailure["kind"],
): FailureViewCopy {
  if (kind === "cafe" && language === "ja") {
    return failure === "order_access"
      ? { title: "注文状況を開けませんでした", action: "メニューに戻る" }
      : { title: "ストアを開けませんでした", action: "もう一度試す" };
  }
  return failure === "order_access"
    ? {
        title: "This order status link isn’t available",
        action: "Return to the store",
      }
    : { title: "The storefront didn’t open", action: "Try again" };
}

export function invalidOrderAccessMessage(
  kind: StorefrontConfiguration["kind"],
  language: Language,
  belongsToAnotherStorefront: boolean,
): string {
  if (kind === "cafe" && language === "ja") {
    return belongsToAnotherStorefront
      ? "この注文は別のストアのものです。"
      : "注文リンクが無効か、有効期限が切れています。";
  }
  return belongsToAnotherStorefront
    ? "This order belongs to another storefront."
    : "This order link is invalid or has expired.";
}

export function isTerminalOrderAccessError(
  error: CommerceClientError,
): boolean {
  switch (error.kind) {
    case "http":
      return error.status >= 400 && error.status < 500;
    case "rejected":
      return true;
    case "network":
    case "invalid_response":
      return false;
    default:
      return assertNever(error, "Unhandled storefront state");
  }
}

export function statePresentsPageHeading(state: StorefrontState): boolean {
  switch (state.kind) {
    case "booting":
    case "quoting":
    case "paying_pickup":
    case "paying_shipping":
      return false;
    case "catalog":
    case "shipping_address_correction":
    case "pickup_quote":
    case "shipping_quote":
    case "payment_pickup":
    case "payment_shipping":
    case "declined":
    case "indeterminate_pickup":
    case "indeterminate_shipping":
    case "pickup_order":
    case "shipping_order":
    case "failed":
      return true;
    default:
      return assertNever(state, "Unhandled storefront state");
  }
}

export function scrollToLocationAnchor(): void {
  if (
    window.location.hash.length <= 1 ||
    locationHasOrderAccessIntent(window.location)
  )
    return;
  window.requestAnimationFrame(scrollToRenderedAnchor);
}

function scrollToRenderedAnchor(): void {
  try {
    const id = decodeURIComponent(window.location.hash.slice(1));
    document.getElementById(id)?.scrollIntoView();
  } catch {
    // Ignore malformed non-order fragments and keep the storefront usable.
  }
}

/**
 * Moves the focus to the heading of a new page, or to the reason why the
 * buyer is back at a step: in a long form it is far below the heading. A
 * caller calls it after the page is drawn. It does not wait for a frame: the
 * focus would then leave a field that the buyer already chose.
 */
export function focusPageHeading(): void {
  window.scrollTo(0, 0);
  const reason = document.querySelector<HTMLElement>(
    ".checkout-page .error-message, .checkout-page .checkout-suggestion",
  );
  if (reason !== null) {
    reason.focus({ preventScroll: true });
    reason.scrollIntoView({ block: "center" });
    return;
  }
  document
    .querySelector<HTMLElement>("main h1")
    ?.focus({ preventScroll: true });
}

function dateTimeLocale(
  kind: StorefrontConfiguration["kind"],
  language: Language,
): string {
  if (language === "ja") return "ja-JP";
  return kind === "shipping" ? "en-SG" : "en-JP";
}

function storefrontTimeZone(kind: StorefrontConfiguration["kind"]): string {
  return kind === "cafe" ? "Asia/Tokyo" : "Asia/Singapore";
}

export function formatDate(
  value: string,
  kind: StorefrontConfiguration["kind"],
  language: Language = "en",
): string {
  return new Intl.DateTimeFormat(dateTimeLocale(kind, language), {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: storefrontTimeZone(kind),
  }).format(new Date(value));
}

function formatTimeOnly(
  value: string,
  kind: StorefrontConfiguration["kind"],
  language: Language,
): string {
  return new Intl.DateTimeFormat(dateTimeLocale(kind, language), {
    timeStyle: "short",
    timeZone: storefrontTimeZone(kind),
  }).format(new Date(value));
}

export function formatDateRange(
  earliest: string,
  latest: string,
  countryCode: ShippingCountryCode,
  language: Language,
): string {
  const locale = language === "ja" ? "ja-JP" : `en-${countryCode}`;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeZone: destinationTimeZone(countryCode),
  }).formatRange(new Date(earliest), new Date(latest));
}

/** A time zone of the destination, for delivery dates. */
function destinationTimeZone(countryCode: ShippingCountryCode): string {
  switch (countryCode) {
    case "JP":
      return "Asia/Tokyo";
    case "SG":
      return "Asia/Singapore";
    case "AU":
      return "Australia/Sydney";
    case "US":
      return "America/New_York";
    case "IE":
    case "PT":
      return "Europe/Lisbon";
    case "BG":
    case "CY":
    case "EE":
    case "FI":
    case "GR":
    case "LT":
    case "LV":
    case "RO":
      return "Europe/Helsinki";
    default:
      return "Europe/Paris";
  }
}

function calendarDayInTokyo(value: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    dateStyle: "short",
    timeZone: "Asia/Tokyo",
  }).format(value);
}

function formatPickupMoment(value: string, language: Language): string {
  const moment = new Date(value);
  if (calendarDayInTokyo(moment) === calendarDayInTokyo(new Date())) {
    return cafeInterfaceCopy(language).todayAt.replace(
      "{time}",
      formatTimeOnly(value, "cafe", language),
    );
  }
  return formatDate(value, "cafe", language);
}

/** The pickup time as a fact of its own, not inside a sentence. */
export function pickupMomentLabel(value: string, language: Language): string {
  const moment = formatPickupMoment(value, language);
  return `${moment.charAt(0).toUpperCase()}${moment.slice(1)}`;
}

export function cafeOrderTitle(
  state: VariantBy<CommerceBuyerOrderV1, "fulfillment", "pickup">["state"],
  copy: CafeInterfaceCopy,
): string {
  switch (state) {
    case "placed":
      return copy.preparingOrder;
    case "ready_for_pickup":
      return copy.readyForPickup;
    case "completed":
      return copy.pickedUp;
    case "cancelled":
      return copy.orderCancelled;
  }
}

export function pickupOrderDetail(
  order: VariantBy<CommerceBuyerOrderV1, "fulfillment", "pickup">,
  language: Language,
): string {
  switch (order.state) {
    case "placed":
      return language === "ja"
        ? `${formatPickupMoment(order.pickup.expectedBy, language)}までにご用意します。`
        : `Expected ${formatPickupMoment(order.pickup.expectedBy, language)}.`;
    case "ready_for_pickup":
      return language === "ja"
        ? `${formatPickupMoment(order.readyAt, language)}にご用意できました。この画面をカウンターでお見せください。`
        : `Ready since ${formatPickupMoment(order.readyAt, language)}. Show this page at the counter.`;
    case "completed":
      return language === "ja"
        ? `${formatPickupMoment(order.completedAt, language)}にお受け取りいただきました。ありがとうございます。`
        : `Collected ${formatPickupMoment(order.completedAt, language)}. Thank you.`;
    case "cancelled":
      return cancelledPickupOrderDetail(order, language);
  }
}

function cancelledPickupOrderDetail(
  order: VariantBy<
    VariantBy<CommerceBuyerOrderV1, "fulfillment", "pickup">,
    "state",
    "cancelled"
  >,
  language: Language,
): string {
  const cancelledAt = formatPickupMoment(order.cancelledAt, language);
  switch (order.refund.state) {
    case "pending":
      return language === "ja"
        ? `${cancelledAt}にキャンセルしました。返金を処理しています。`
        : `Cancelled ${cancelledAt}. The refund is processing.`;
    case "refunded":
      return language === "ja"
        ? `${cancelledAt}にキャンセルしました。${money(order.refund.amount)}を返金しました。`
        : `Cancelled ${cancelledAt}. ${money(order.refund.amount)} was refunded.`;
    case "failed":
      return language === "ja"
        ? `${cancelledAt}にキャンセルしました。カフェが返金状況を確認しています。`
        : `Cancelled ${cancelledAt}. The café is reviewing the refund.`;
    default:
      return assertNever(order.refund, "Unhandled storefront state");
  }
}

type ShippingOrder = VariantBy<CommerceBuyerOrderV1, "fulfillment", "shipping">;

type ShippingOrderCopy = Readonly<{
  /** `{name}`: the destination. `{time}`: when the parcel moved. */
  title: Readonly<Record<ShippingOrder["state"], string>>;
  detail: Readonly<Record<ShippingOrder["state"], string>>;
  nextAction: Readonly<Record<ShippingOrder["state"], string>>;
  timeline: readonly string[];
}>;

const SHIPPING_ORDER_COPY: Readonly<Record<Language, ShippingOrderCopy>> = {
  en: {
    title: {
      ready: "Preparing the shipment",
      label_purchased: "Waiting for carrier pickup",
      in_transit: "On the way to {name}",
      delivered: "Delivered",
    },
    detail: {
      ready: "The shop packs your order. Carrier booking is next.",
      label_purchased:
        "The shipping label is ready. The carrier collects the package next.",
      in_transit: "Handed to the carrier {time}.",
      delivered: "Delivered {time}.",
    },
    nextAction: {
      ready: "Wait for the shop to book the carrier.",
      label_purchased: "Wait for the carrier to collect the package.",
      in_transit: "Follow the tracking number for delivery updates.",
      delivered: "No action needed. Delivery is complete.",
    },
    timeline: [
      "Order placed",
      "Shipping label ready",
      "In transit",
      "Delivered",
    ],
  },
  ja: {
    title: {
      ready: "発送の準備をしています",
      label_purchased: "配送会社の集荷を待っています",
      in_transit: "{name}へ配送中です",
      delivered: "お届けしました",
    },
    detail: {
      ready: "お店で商品を梱包しています。次に配送を手配します。",
      label_purchased: "送り状ができました。次に配送会社が集荷します。",
      in_transit: "{time}に配送会社へ引き渡しました。",
      delivered: "{time}にお届けしました。",
    },
    nextAction: {
      ready: "お店が配送を手配するまでお待ちください。",
      label_purchased: "配送会社が集荷するまでお待ちください。",
      in_transit: "お問い合わせ番号で配送状況をご確認ください。",
      delivered: "お届けは完了しました。お手続きはありません。",
    },
    timeline: [
      "ご注文を受け付けました",
      "発送準備完了",
      "配送中",
      "お届け済み",
    ],
  },
};

const SHIPPING_ORDER_STATES: readonly ShippingOrder["state"][] = [
  "ready",
  "label_purchased",
  "in_transit",
  "delivered",
];

export function shippingOrderStatus(
  order: ShippingOrder,
  destinationName: string,
  language: Language,
): OrderStatusPresentation {
  const copy = SHIPPING_ORDER_COPY[language];
  const movedAt =
    order.state === "in_transit"
      ? order.handedOverAt
      : order.state === "delivered"
        ? order.deliveredAt
        : undefined;
  return {
    title: copy.title[order.state].replace("{name}", destinationName),
    detail: copy.detail[order.state].replace(
      "{time}",
      movedAt === undefined ? "" : formatDate(movedAt, "shipping", language),
    ),
    nextAction: copy.nextAction[order.state],
    timeline: timelineItems(
      copy.timeline,
      SHIPPING_ORDER_STATES.indexOf(order.state),
    ),
    complete: order.state === "delivered",
  };
}

export function buyerOrderLastUpdated(
  order: CommerceBuyerOrderV1,
  language: Language,
): string {
  switch (order.fulfillment) {
    case "pickup":
      switch (order.state) {
        case "placed":
          return formatPickupMoment(order.placedAt, language);
        case "ready_for_pickup":
          return formatPickupMoment(order.readyAt, language);
        case "completed":
          return formatPickupMoment(order.completedAt, language);
        case "cancelled":
          return formatPickupMoment(order.cancelledAt, language);
      }
    case "shipping":
      switch (order.state) {
        case "ready":
          return formatDate(order.placedAt, "shipping", language);
        case "label_purchased":
          return formatDate(order.purchasedAt, "shipping", language);
        case "in_transit":
          return formatDate(order.handedOverAt, "shipping", language);
        case "delivered":
          return formatDate(order.deliveredAt, "shipping", language);
      }
  }
}

export function pickupOrderNextAction(
  order: VariantBy<CommerceBuyerOrderV1, "fulfillment", "pickup">,
  language: Language,
): string {
  switch (order.state) {
    case "placed":
      return language === "ja"
        ? "カフェでご注文をお作りしています。そのままお待ちください。"
        : "Wait while the café makes your order.";
    case "ready_for_pickup":
      return language === "ja"
        ? "この画面をカフェのカウンターでお見せください。"
        : "Show this page at the café counter.";
    case "completed":
      return language === "ja"
        ? "お受け取りは完了しました。"
        : "Your pickup is complete.";
    case "cancelled":
      return cancelledPickupOrderNextAction(order, language);
  }
}

function cancelledPickupOrderNextAction(
  order: VariantBy<
    VariantBy<CommerceBuyerOrderV1, "fulfillment", "pickup">,
    "state",
    "cancelled"
  >,
  language: Language,
): string {
  switch (order.refund.state) {
    case "pending":
      return language === "ja"
        ? "返金が完了するまでお待ちください。"
        : "Wait for the refund to complete.";
    case "refunded":
      return language === "ja"
        ? "返金は完了しました。"
        : "The refund is complete. No action is needed.";
    case "failed":
      return language === "ja"
        ? "カフェからの返金に関するご連絡をお待ちください。"
        : "Wait for the café to contact you about the refund.";
    default:
      return assertNever(order.refund, "Unhandled storefront state");
  }
}

export function pickupOrderTimeline(
  order: VariantBy<CommerceBuyerOrderV1, "fulfillment", "pickup">,
  language: Language,
): readonly BuyerTimelineItem[] {
  if (order.state === "cancelled") {
    return timelineItems(
      language === "ja"
        ? ["注文を受け付けました", "キャンセル済み"]
        : ["Order placed", "Cancelled"],
      1,
    );
  }
  const currentIndex =
    order.state === "placed" ? 0 : order.state === "ready_for_pickup" ? 1 : 2;
  const labels =
    language === "ja"
      ? ["注文を受け付けました", "受け取り準備完了", "お受け取り済み"]
      : ["Order placed", "Ready for pickup", "Collected"];
  return timelineItems(labels, currentIndex);
}

export type PaymentReviewPresentation = Readonly<{
  title: string;
  detail: string;
  nextAction: string;
  timeline: readonly BuyerTimelineItem[];
  active: boolean;
}>;

type PaymentReviewCopy = Readonly<{
  activeTitle: string;
  activeTitlePlural: string;
  completeTitle: string;
  completeTitlePlural: string;
  activeDetail: string;
  completeDetail: string;
  multipleActiveDetail: string;
  multipleMixedDetail: string;
  multipleCompleteDetail: string;
  activeNextAction: string;
  activeNextActionPlural: string;
  completeNextAction: string;
  completeNextActionPlural: string;
  activeTimeline: string;
  completeTimeline: string;
}>;

const PAYMENT_REVIEW_COPY: Readonly<Record<Language, PaymentReviewCopy>> = {
  en: {
    activeTitle: "Payment review in progress",
    activeTitlePlural: "Payment reviews in progress",
    completeTitle: "Payment review complete",
    completeTitlePlural: "Payment reviews complete",
    activeDetail: "Your payment review is in progress.",
    completeDetail: "The payment review is complete.",
    multipleActiveDetail: "{total} payment reviews are in progress.",
    multipleMixedDetail:
      "{total} payment reviews: {active} in progress, {complete} complete.",
    multipleCompleteDetail: "{total} payment reviews are complete.",
    activeNextAction:
      "Keep checking this page while the payment review is in progress.",
    activeNextActionPlural:
      "Keep checking this page while payment reviews are in progress.",
    completeNextAction: "The payment review is complete. No action is needed.",
    completeNextActionPlural:
      "The payment reviews are complete. No action is needed.",
    activeTimeline: "Payment review in progress",
    completeTimeline: "Payment review complete",
  },
  ja: {
    activeTitle: "お支払いを確認しています",
    activeTitlePlural: "お支払いを確認しています",
    completeTitle: "お支払いの確認が完了しました",
    completeTitlePlural: "お支払いの確認が完了しました",
    activeDetail: "お支払いの確認を進めています。",
    completeDetail: "お支払いの確認が完了しました。",
    multipleActiveDetail: "お支払いの確認中のものが{total}件あります。",
    multipleMixedDetail:
      "お支払いの確認は{total}件です。確認中{active}件、完了{complete}件。",
    multipleCompleteDetail: "お支払いの確認は{total}件すべて完了しました。",
    activeNextAction:
      "お支払いの確認が完了するまで、この画面をご確認ください。",
    activeNextActionPlural:
      "お支払いの確認が完了するまで、この画面をご確認ください。",
    completeNextAction:
      "お支払いの確認は完了しています。お手続きはありません。",
    completeNextActionPlural:
      "お支払いの確認は完了しています。お手続きはありません。",
    activeTimeline: "お支払いを確認中",
    completeTimeline: "お支払いの確認完了",
  },
};

type PaymentReviewCounts = Readonly<{
  total: number;
  active: number;
  complete: number;
}>;

export function paymentReviewPresentation(
  disputes: readonly CommerceBuyerPaymentDisputeStatusV1[],
  language: Language,
): PaymentReviewPresentation | undefined {
  if (disputes.length === 0) return undefined;
  const counts = paymentReviewCounts(disputes);
  const copy = PAYMENT_REVIEW_COPY[language];
  const plural = counts.total > 1;
  const active = counts.active > 0;
  return {
    title: paymentReviewTitle(counts, copy, plural),
    detail: paymentReviewDetail(counts, copy),
    nextAction: paymentReviewNextAction(counts, copy, plural),
    timeline: timelineItems([paymentReviewTimelineLabel(counts, copy)], 0),
    active,
  };
}

function paymentReviewCounts(
  disputes: readonly CommerceBuyerPaymentDisputeStatusV1[],
): PaymentReviewCounts {
  let active = 0;
  let complete = 0;
  for (const dispute of disputes) {
    switch (dispute.state) {
      case "action_required":
      case "under_review":
        active += 1;
        break;
      case "won":
      case "lost":
        complete += 1;
        break;
      default:
        assertNever(dispute, "Unhandled storefront state");
    }
  }
  return { total: disputes.length, active, complete };
}

function paymentReviewTitle(
  counts: PaymentReviewCounts,
  copy: PaymentReviewCopy,
  plural: boolean,
): string {
  if (counts.active > 0)
    return plural ? copy.activeTitlePlural : copy.activeTitle;
  return plural ? copy.completeTitlePlural : copy.completeTitle;
}

function paymentReviewDetail(
  counts: PaymentReviewCounts,
  copy: PaymentReviewCopy,
): string {
  if (counts.total === 1) {
    if (counts.active > 0) return copy.activeDetail;
    return copy.completeDetail;
  }
  if (counts.active === counts.total) {
    return copy.multipleActiveDetail.replace("{total}", String(counts.total));
  }
  if (counts.complete === counts.total) {
    return copy.multipleCompleteDetail.replace("{total}", String(counts.total));
  }
  return copy.multipleMixedDetail
    .replace("{total}", String(counts.total))
    .replace("{active}", String(counts.active))
    .replace("{complete}", String(counts.complete));
}

function paymentReviewNextAction(
  counts: PaymentReviewCounts,
  copy: PaymentReviewCopy,
  plural: boolean,
): string {
  if (counts.active > 0) {
    return plural ? copy.activeNextActionPlural : copy.activeNextAction;
  }
  return plural ? copy.completeNextActionPlural : copy.completeNextAction;
}

function paymentReviewTimelineLabel(
  counts: PaymentReviewCounts,
  copy: PaymentReviewCopy,
): string {
  if (counts.active > 0) return copy.activeTimeline;
  return copy.completeTimeline;
}

export function orderTimelineWithPaymentReview(
  base: OrderStatusPresentation,
  paymentReview: PaymentReviewPresentation | undefined,
  language: Language,
): readonly BuyerTimelineItem[] {
  if (paymentReview === undefined) return base.timeline;
  const reviewItem = currentTimelineItem(paymentReview.timeline);
  if (reviewItem === undefined) return base.timeline;
  if (!base.complete) {
    if (!paymentReview.active) return base.timeline;
    return (
      combineActivePaymentReviewTimeline(base.timeline, reviewItem, language) ??
      base.timeline
    );
  }
  const timeline = completeTimelineItems(base.timeline);
  timeline.push({
    label: reviewItem.label,
    state: "current",
  });
  return timeline;
}

function currentTimelineItem(
  timeline: readonly BuyerTimelineItem[],
): BuyerTimelineItem | undefined {
  for (const item of timeline) if (item.state === "current") return item;
  return undefined;
}

function combineActivePaymentReviewTimeline(
  timeline: readonly BuyerTimelineItem[],
  reviewItem: BuyerTimelineItem,
  language: Language,
): readonly BuyerTimelineItem[] | undefined {
  const combined: BuyerTimelineItem[] = [];
  let foundCurrent = false;
  for (const item of timeline) {
    if (item.state !== "current") {
      combined.push(item);
      continue;
    }
    combined.push({
      ...item,
      label:
        language === "ja"
          ? `${item.label}・${reviewItem.label}`
          : `${item.label} · ${reviewItem.label}`,
    });
    foundCurrent = true;
  }
  return foundCurrent ? combined : undefined;
}

function completeTimelineItems(
  timeline: readonly BuyerTimelineItem[],
): BuyerTimelineItem[] {
  const completed: BuyerTimelineItem[] = [];
  for (const item of timeline) completed.push({ ...item, state: "complete" });
  return completed;
}

function timelineItems(
  labels: readonly string[],
  currentIndex: number,
): readonly BuyerTimelineItem[] {
  const items: BuyerTimelineItem[] = [];
  for (let index = 0; index < labels.length; index += 1) {
    const label = labels[index];
    if (label === undefined) continue;
    items.push({
      label,
      state:
        index < currentIndex
          ? "complete"
          : index === currentIndex
            ? "current"
            : "upcoming",
    });
  }
  return items;
}

export function orderNeedsPolling(order: CommerceBuyerOrderV1): boolean {
  if (paymentReviewIsActive(order.paymentDisputes)) return true;
  switch (order.fulfillment) {
    case "pickup":
      return order.state !== "completed";
    case "shipping":
      return order.state !== "delivered";
    default:
      return assertNever(order, "Unhandled storefront state");
  }
}

function paymentReviewIsActive(
  disputes: readonly CommerceBuyerPaymentDisputeStatusV1[],
): boolean {
  for (const dispute of disputes) {
    switch (dispute.state) {
      case "action_required":
      case "under_review":
        return true;
      case "won":
      case "lost":
        break;
      default:
        return assertNever(dispute, "Unhandled storefront state");
    }
  }
  return false;
}

export function statusMessage(state: StorefrontState): string {
  switch (state.kind) {
    case "booting":
      return "Loading storefront.";
    case "quoting":
      return "Preparing your quote.";
    case "paying_pickup":
    case "paying_shipping":
      return "Placing your order.";
    case "payment_pickup":
    case "payment_shipping":
      return "Secure payment details ready.";
    case "pickup_quote":
    case "shipping_quote":
      return "Quote ready.";
    case "shipping_address_correction":
      return "Address correction ready for review.";
    case "pickup_order":
      return `Pickup status: ${state.order.state.replaceAll("_", " ")}.`;
    case "shipping_order":
      return `Delivery status: ${state.order.state.replaceAll("_", " ")}.`;
    case "declined":
      return "Payment declined.";
    case "indeterminate_pickup":
    case "indeterminate_shipping":
      return "Payment status is still being checked.";
    case "catalog":
      return "Storefront loaded.";
    case "failed":
      return state.failure.message;
  }
}

/** An unreadable reply shows a fixed sentence, not the parser's reason. */
