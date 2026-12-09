import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * The text of the payment account part of the Integrations page (Plan 101):
 * the shop's own KOMOJU account. Account ids, keys, addresses and the field
 * names that Commerce refuses stay as they are.
 */

export const PAYMENT_ACCOUNT_MESSAGES = defineMessages({
  en: {
    cancel: "Cancel",
    list: (items: readonly string[]) => items.join(", "),
    errors: {
      refused: "KOMOJU refused this account for the shop.",
      komojuField: (field: string) => `Check the KOMOJU details: ${field}.`,
      komojuInvalid: "Check the KOMOJU details.",
      ownerOnly: "Only an owner or an admin can change the KOMOJU account.",
    },
    komoju: {
      reading: "Reading the shop's KOMOJU account…",
      keyWarning:
        "KOMOJU has no restricted key. The secret key has full access to your KOMOJU account. Pantry passes it to Kiji Checkout, which keeps it sealed, and never shows it again.",
      mode: "Mode",
      live: "Live",
      test: "Test",
      methods: "Methods",
      offlineDays: "Voucher and bank transfer days",
      days: (days: number) => `${days} ${days === 1 ? "day" : "days"}`,
      webhookUrl: "Webhook URL",
      dashboardHint:
        "In KOMOJU's dashboard, add a webhook with this URL and the webhook secret that you entered here. KOMOJU then tells Kiji Checkout when a customer pays.",
      copied: "Copied",
      copyUrl: "Copy webhook URL",
      replaceKeys: "Replace keys",
      intro:
        "KOMOJU takes konbini, bank transfer, Pay-easy and Japanese app payments for the shop's online orders. Enter the keys of your own KOMOJU account.",
      replaceLabel: "Replace KOMOJU keys",
      connect: "Connect KOMOJU",
      publishableKey: "Publishable key",
      secretKey: "Secret key",
      webhookSecret: "Webhook secret",
      methodsLegend: "Methods that customers can use",
      daysLabel: "Days to pay a voucher or a bank transfer",
      daysHint:
        "From 1 to 30. A pickup order gets fewer days when its pickup is sooner.",
      saveKeys: "Save new keys",
    },
  },
  ja: {
    cancel: "キャンセル",
    list: (items) => items.join("、"),
    errors: {
      refused: "KOMOJU がこのショップのアカウントを受け付けませんでした。",
      komojuField: (field) => `KOMOJU の情報を確認してください: ${field}`,
      komojuInvalid: "KOMOJU の情報を確認してください。",
      ownerOnly: "KOMOJU アカウントを変更できるのはオーナーか管理者だけです。",
    },
    komoju: {
      reading: "ショップの KOMOJU アカウントを読み込み中…",
      keyWarning:
        "KOMOJU には権限を制限したキーがありません。シークレットキーは KOMOJU アカウント全体にアクセスできます。Pantry はこのキーを Kiji Checkout に渡し、Kiji Checkout が封印して保管します。キーが再び表示されることはありません。",
      mode: "モード",
      live: "本番",
      test: "テスト",
      methods: "支払い方法",
      offlineDays: "コンビニ払いと銀行振込の支払期限",
      days: (days) => `${days}日`,
      webhookUrl: "Webhook URL",
      dashboardHint:
        "KOMOJU のダッシュボードで、この URL と、ここで入力した Webhook シークレットで Webhook を追加してください。お客様が支払うと、KOMOJU が Kiji Checkout に知らせます。",
      copied: "コピーしました",
      copyUrl: "Webhook URL をコピー",
      replaceKeys: "キーを差し替え",
      intro:
        "KOMOJU は、ショップのオンライン注文でコンビニ払い、銀行振込、ペイジー、国内のアプリ決済を受け付けます。ご自身の KOMOJU アカウントのキーを入力してください。",
      replaceLabel: "KOMOJU のキーを差し替え",
      connect: "KOMOJU を接続",
      publishableKey: "公開可能キー",
      secretKey: "シークレットキー",
      webhookSecret: "Webhook シークレット",
      methodsLegend: "お客様が使える支払い方法",
      daysLabel: "コンビニ払いと銀行振込の支払期限（日数）",
      daysHint: "1〜30日です。受け取りが近い注文は、期限が短くなります。",
      saveKeys: "新しいキーを保存",
    },
  },
});
