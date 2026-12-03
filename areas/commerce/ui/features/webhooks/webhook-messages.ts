import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * The text of the Webhooks page (Plan 101). Addresses, event names and the
 * secret stay as they are.
 */

/** The event groups that the form offers, in its order. */
export const EVENT_GROUP_TOPICS = [
  "order.*",
  "checkout.*",
  "refund.*",
  "return.*",
  "dispute.*",
  "fulfillment.*",
  "shipment.*",
  "product.*",
  "inventory.*",
  "customer.*",
  "discount.*",
  "gift_card.*",
] as const;

type EventGroupTopic = (typeof EVENT_GROUP_TOPICS)[number];

export const WEBHOOK_MESSAGES = defineMessages({
  en: {
    eventGroups: {
      "order.*": "Orders",
      "checkout.*": "Checkouts and payments",
      "refund.*": "Refunds",
      "return.*": "Returns",
      "dispute.*": "Payment disputes",
      "fulfillment.*": "Pickup and fulfillment",
      "shipment.*": "Shipments",
      "product.*": "Products",
      "inventory.*": "Stock",
      "customer.*": "Customers",
      "discount.*": "Discounts",
      "gift_card.*": "Gift cards",
    } satisfies Record<EventGroupTopic, string>,
    everyEvent: "Every event",
    list: (items: readonly string[]) => items.join(", "),
    ownersOnly: "Webhooks are for owners and admins",
    addWebhook: "Add webhook",
    loading: "Loading webhooks…",
    tryAgain: "Try again",
    none: "No webhooks",
    listLabel: "Webhooks",
    urlInvalid:
      "Give the full https address, such as https://shop.example/hooks.",
    chooseEvent: "Choose at least one event.",
    secretTitle: "Webhook secret",
    secretNote:
      "Copy this secret now, and put it in the system that gets the posts. Kiji Pantry cannot show it again.",
    secretGone:
      "Somebody read this secret before, or the webhook changed. If nobody has it, make a new secret.",
    done: "Done",
    notListed: "This webhook is no longer listed.",
    hoursInvalid: (most: number) =>
      `Give a whole number of hours from 0 to ${most}.`,
    showSecret: "Show the secret",
    restart: "Restart",
    newSecretMenu: "New secret…",
    deleteMenu: "Delete…",
    deleteQuestion: "Delete this webhook?",
    deleteConsequence:
      "The system at this address gets no more posts. Its waiting posts go too.",
    deleteConfirm: "Delete webhook",
    adding: "Adding…",
    address: "Address",
    urlHint:
      "The shop posts each event to this https address, with a signature.",
    events: "Events",
    changing: "Changing…",
    makeSecret: "Make a new secret",
    hoursLabel: "Hours that the old secret still signs",
    hoursHint:
      "From 0 to 24. Until then, each post carries both signatures, so your system can change its secret without losing a post.",
    failing: "Failing",
    secretNotRead: "Secret not read",
    state: "State",
    failingDetail:
      "Failing. Posts failed for 48 hours, so it gets no more posts until you restart it.",
    active: "Active",
    posts: "Posts",
    postCounts: (delivered: number, waiting: number, failed: number) =>
      `${delivered} delivered, ${waiting} waiting, ${failed} failed`,
    secret: "Secret",
    secretUnread: "Nobody has read it yet. Kiji Pantry shows it one time.",
    oldSecret: "Old secret",
    stillSigns: (moment: string) => `Still signs until ${moment}`,
    added: "Added",
    newSecretTitle: "New secret",
    webhook: "Webhook",
    waiting: (count: number) => ` · ${count} waiting`,
    failed: (count: number) => ` · ${count} failed`,
    errors: {
      webhook_request_invalid:
        "Give a full https address and choose at least one event.",
      webhook_url_refused:
        "The shop cannot post to this address. Use a public https address.",
      webhook_exists: "A webhook already sends these events to this address.",
      webhook_changed:
        "Another person changed this webhook. Close it and open it again.",
      webhook_not_failing:
        "This webhook is active, so there is nothing to restart.",
      webhook_refused: "The shop refused this change.",
      organisation_role_insufficient:
        "Only an owner or an admin can change webhooks.",
    },
  },
  ja: {
    eventGroups: {
      "order.*": "注文",
      "checkout.*": "チェックアウトと決済",
      "refund.*": "返金",
      "return.*": "返品",
      "dispute.*": "決済の異議申し立て",
      "fulfillment.*": "受け取りとお渡し",
      "shipment.*": "発送",
      "product.*": "商品",
      "inventory.*": "在庫",
      "customer.*": "お客様",
      "discount.*": "割引",
      "gift_card.*": "ギフトカード",
    },
    everyEvent: "すべてのイベント",
    list: (items) => items.join("、"),
    ownersOnly: "Webhook はオーナーと管理者だけが使えます",
    addWebhook: "Webhook を追加",
    loading: "Webhook を読み込み中…",
    tryAgain: "再試行",
    none: "Webhook はありません",
    listLabel: "Webhook",
    urlInvalid:
      "https から始まる完全なアドレスを入力してください（例: https://shop.example/hooks）。",
    chooseEvent: "イベントを1つ以上選んでください。",
    secretTitle: "Webhook シークレット",
    secretNote:
      "今すぐこのシークレットをコピーして、送信を受け取るシステムに設定してください。Kiji Pantry では再表示できません。",
    secretGone:
      "このシークレットはすでに誰かが表示したか、Webhook が変更されました。誰も持っていない場合は、新しいシークレットを作成してください。",
    done: "完了",
    notListed: "この Webhook は一覧にありません。",
    hoursInvalid: (most) => `0〜${most}の整数で時間を入力してください。`,
    showSecret: "シークレットを表示",
    restart: "再開",
    newSecretMenu: "新しいシークレット…",
    deleteMenu: "削除…",
    deleteQuestion: "この Webhook を削除しますか？",
    deleteConsequence:
      "このアドレスのシステムには今後送信されません。送信待ちのものも削除されます。",
    deleteConfirm: "Webhook を削除",
    adding: "追加中…",
    address: "アドレス",
    urlHint:
      "ショップは各イベントを署名付きでこの https アドレスに送信します。",
    events: "イベント",
    changing: "変更中…",
    makeSecret: "新しいシークレットを作成",
    hoursLabel: "古いシークレットで署名を続ける時間",
    hoursHint:
      "0〜24時間です。それまでは各送信に両方の署名が付くため、送信を失わずにシステムのシークレットを変更できます。",
    failing: "失敗中",
    secretNotRead: "シークレット未表示",
    state: "状態",
    failingDetail:
      "失敗中です。48時間送信に失敗したため、再開するまで送信しません。",
    active: "有効",
    posts: "送信",
    postCounts: (delivered, waiting, failed) =>
      `配信済み ${delivered}件、待機中 ${waiting}件、失敗 ${failed}件`,
    secret: "シークレット",
    secretUnread:
      "まだ誰も表示していません。Kiji Pantry では1回だけ表示できます。",
    oldSecret: "古いシークレット",
    stillSigns: (moment) => `${moment}まで署名を続けます`,
    added: "追加日",
    newSecretTitle: "新しいシークレット",
    webhook: "Webhook",
    waiting: (count) => ` · 待機中 ${count}件`,
    failed: (count) => ` · 失敗 ${count}件`,
    errors: {
      webhook_request_invalid:
        "https から始まる完全なアドレスを入力し、イベントを1つ以上選んでください。",
      webhook_url_refused:
        "ショップはこのアドレスに送信できません。公開されている https アドレスを使ってください。",
      webhook_exists:
        "これらのイベントをこのアドレスに送る Webhook がすでにあります。",
      webhook_changed:
        "別の人がこの Webhook を変更しました。閉じてから、もう一度開いてください。",
      webhook_not_failing:
        "この Webhook は有効なため、再開する必要はありません。",
      webhook_refused: "ショップがこの変更を受け付けませんでした。",
      organisation_role_insufficient:
        "Webhook を変更できるのはオーナーか管理者だけです。",
    },
  },
});

export type WebhookText = (typeof WEBHOOK_MESSAGES)["en"];
