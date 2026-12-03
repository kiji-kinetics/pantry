import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import {
  checkoutPaymentBindingLabel,
  type CheckoutPaymentBinding,
} from "@kiji-kinetics/commerce-control-api/portal/checkout-payment-routes";

/*
 * The text of the Checkout page (Plan 101): the profile, how customers buy,
 * the settings form, the checks, the reviews, the versions and the sites.
 * Names, ids, addresses and server errors stay as they are.
 */
export const CHECKOUT_MESSAGES = defineMessages({
  en: {
    tryAgain: "Try again",
    cancel: "Cancel",
    notSet: "Not set",
    required: "Required",
    optional: "Optional",
    profile: "Profile",
    profileName: "Profile name",
    revisionLabel: "Revision",
    revision: (revision: number) => `Revision ${revision}`,
    storefront: "Storefront",
    currency: "Currency",
    paymentMethods: "Payment methods",
    guestCheckout: "Guest checkout",
    refundGovernance: "Every refund requires merchant approval.",
    list: (items: readonly string[]) => items.join(", "),
    lifecycle: { draft: "Draft", published: "Published", retired: "Retired" },
    page: {
      loading: "Loading checkout settings",
      emptyTitle: "Set up how customers buy",
      emptyBody:
        "Connect your commerce system to configure customer details, payment, pickup, and shipping. Kiji support helps activate your storefront and installs the starting checkout settings for you to review.",
      openIntegrations: "Open integrations",
      label: "Checkout profiles",
      unsaved: "Unsaved changes",
      hideSettings: "Hide settings",
      editSettings: "Edit settings",
      viewSettings: "View settings",
      retiredNote:
        "Retired profiles are locked and cannot be activated again. In-flight checkouts stay valid.",
      notLive: "Not live on a storefront",
      liveOn: (count: number) =>
        `Live on ${count} ${count === 1 ? "storefront" : "storefronts"}`,
    },
    toast: {
      draftCreated: "Draft created. Configure it, then review publication.",
      draftChanged: "The selected draft changed. Review it before saving.",
      notReady: "The checkout profile is not ready.",
      revisionSaved: (revision: number) => `Revision ${revision} saved.`,
      operationFailed: "Checkout profile operation failed.",
      published: "Profile published. Review a storefront before activation.",
      activated: "Profile activated for new buyer sessions.",
      retired: "Profile retired.",
    },
    readiness: {
      profileFields: "Profile fields",
      profileFieldsDetail: "Names, currency, and policy references are set.",
      cartLimits: "Cart limits",
      cartLimitsDetail: "Line and quantity limits are valid.",
      paymentReady:
        "Each method has a payment account. Activation needs active accounts.",
      paymentNotReady:
        "Turn on one method, and choose an account that takes each method.",
      blocker: (label: string, detail: string) => `${label}: ${detail}`,
      checksLabel: "Checks before publishing",
      passed: (count: number) => `${count} of ${count} checks passed`,
      toResolve: (count: number) => `${count} to resolve`,
      savedRevision: "Saved revision",
      saveFirst: "Save these changes before reviewing publication.",
      matchesSaved: "These settings match the saved draft.",
      reviewPublication: "Review publication",
      activeHere: "Active on this storefront",
      reviewActivation: "Review activation",
      reviewRetirement: "Review retirement",
    },
    experience: {
      label: "How customers buy",
      intro:
        "Customers keep using the active checkout until you publish and activate a saved version.",
      shop: "Shop",
      name: "Name",
      nameNeeded: "Storefront name needed",
      orderLimit: "Order limit",
      items: (count: number) => `${count} items`,
      customerDetails: "Customer details",
      account: "Account",
      guestOrAccount: "Guest or account",
      email: "Email",
      phone: "Phone",
      receiving: "Receiving the order",
      choices: "Choices",
      fulfillmentRules: "Fulfillment rules",
      configured: "Configured",
      setupNeeded: "Setup needed",
      payment: "Payment",
      payIn: "Pay in",
      methods: "Methods",
      tax: "Tax",
      taxIncluded: "Included in prices",
      taxQuoted: "Quoted at checkout",
      afterPurchase: "After the purchase",
      refunds: "Refunds",
      support: "Customer support",
      addSupport: "Add a support contact",
      fulfillment: {
        pickup_only: "Collect in store",
        shipping_only: "Ship to an address",
        buyer_choice: "Pickup or shipping",
      },
    },
    editor: {
      buyerKinds: {
        guest_or_account: "Guest or customer account",
      },
      contacts: {
        email_required_phone_optional: "Email required, phone optional",
        email_and_phone_required: "Email and phone required",
      },
      fulfillmentKinds: {
        pickup_only: "Pickup only",
        shipping_only: "Shipping only",
        buyer_choice: "Buyer chooses pickup or shipping",
      },
      taxKinds: {
        merchant_inclusive: "Merchant-inclusive tax",
        provider_quoted: "Provider-quoted tax",
      },
      whereCustomersShop: "1. Where customers shop",
      currencyHelp: "Three-letter settlement currency, such as JPY or SGD.",
      merchantDisplayName: "Merchant display name",
      locale: "Checkout locale",
      termsPolicy: "Terms policy",
      privacyPolicy: "Privacy policy",
      supportContact: "Support contact",
      whoCanOrder: "2. Who can order and what they can buy",
      minimumLines: "Minimum distinct products",
      maximumLines: "Maximum distinct products",
      maximumQuantity: "Maximum items per order",
      buyerAccess: "Buyer access",
      requiredContact: "Required contact",
      salesChannel: "Sales channel",
      howCustomersReceive: "3. How customers receive their order",
      fulfillmentChoices: "Fulfillment choices",
      taxCalculation: "Tax calculation",
      paymentAndCare: "4. Payment and after-purchase care",
      paymentHelp:
        "Turn on each method that customers can use, and choose the payment account that takes it.",
      cancellationPolicy: "Cancellation policy",
      refundPolicy: "Refund policy",
      save: "Save checkout settings",
      saveNote: "Saving preserves every earlier revision.",
      pickupPolicy: "Pickup policy",
      shippingPolicy: "Shipping policy",
      jurisdictionPolicy: "Jurisdiction policy",
      taxCapability: "Tax capability",
      taxRegistrationPolicy: "Tax registration policy",
    },
    routes: {
      noAccount:
        "No payment account takes payments yet. Connect Stripe or KOMOJU on the Integrations page.",
      accountFor: (method: string) => `Payment account for ${method}`,
      off: "Off",
      noneOn: "No payment method is on.",
      bindingMissing: "No such payment account",
      bindingInactive: "Not taking payments now",
      methodNotTaken: "This account does not take this method",
    },
    review: {
      publishTitle: "Publish this profile?",
      activateTitle: "Activate this revision?",
      retireTitle: "Retire this profile?",
      publishDescription:
        "Publishing locks this revision. Then a storefront can use it.",
      activateDescription:
        "New checkouts use this revision. Open carts and checkouts keep their revision.",
      retireDescription:
        "A retired profile cannot be activated again. Open checkouts stay valid.",
      publish: "Publish revision",
      activate: "Activate revision",
      retire: "Retire profile",
    },
    versions: {
      label: "Checkout versions",
      title: "Versions",
      cancelNew: "Cancel new draft",
      newDraft: "New draft",
      fromSelected: "New draft from the selected version",
      profileId: "Profile ID",
      idHelp: "Use lowercase letters, numbers, underscores, and hyphens.",
      create: "Create draft",
      active: (count: number) => `${count} active`,
    },
    sites: {
      formRule:
        "Give https:// and the host, such as https://shop.example. No path, no final slash and no wildcard.",
      title: "Sites",
      intro:
        "Your own sites that may show this checkout. Kiji's own pages always can.",
      loading: "Loading sites…",
      duplicate: "This site is already in the list.",
      limit: (limit: number) =>
        `A storefront can list ${limit} sites. Remove one first.`,
      none: "No site of your own yet.",
      listLabel: (storefrontId: string) => `Sites of ${storefrontId}`,
      remove: (site: string) => `Remove ${site}`,
      address: "Site address",
      add: "Add site",
      readAgain: "Read it again",
      errors: {
        site_origins_stale: "Another person changed the list. Read it again.",
        site_origins_invalid:
          "The shop refused this list. Check the form of each site.",
        storefront_not_found: "This storefront is no longer listed.",
        organisation_role_insufficient:
          "Only an owner or an admin can change the sites.",
      },
    },
  },
  ja: {
    tryAgain: "再試行",
    cancel: "キャンセル",
    notSet: "未設定",
    required: "必須",
    optional: "任意",
    profile: "プロファイル",
    profileName: "プロファイル名",
    revisionLabel: "リビジョン",
    revision: (revision) => `リビジョン ${revision}`,
    storefront: "ストアフロント",
    currency: "通貨",
    paymentMethods: "支払い方法",
    guestCheckout: "ゲスト購入",
    refundGovernance: "返金はすべて店舗の承認が必要です。",
    list: (items) => items.join("、"),
    lifecycle: { draft: "下書き", published: "公開済み", retired: "廃止済み" },
    page: {
      loading: "チェックアウト設定を読み込み中",
      emptyTitle: "お客様の購入方法を設定",
      emptyBody:
        "販売システムを接続すると、お客様情報、支払い、受け取り、発送を設定できます。Kiji のサポートがストアフロントの有効化を手伝い、確認用に最初のチェックアウト設定を用意します。",
      openIntegrations: "連携を開く",
      label: "チェックアウトプロファイル",
      unsaved: "未保存の変更",
      hideSettings: "設定を隠す",
      editSettings: "設定を編集",
      viewSettings: "設定を表示",
      retiredNote:
        "廃止したプロファイルはロックされ、再び有効にできません。手続き中のチェックアウトは引き続き有効です。",
      notLive: "ストアフロントで未使用",
      liveOn: (count) => `${count}件のストアフロントで使用中`,
    },
    toast: {
      draftCreated:
        "下書きを作成しました。設定してから、公開を確認してください。",
      draftChanged:
        "選択中の下書きが変更されました。保存する前に確認してください。",
      notReady: "チェックアウトプロファイルの準備ができていません。",
      revisionSaved: (revision) => `リビジョン ${revision} を保存しました。`,
      operationFailed: "チェックアウトプロファイルの操作に失敗しました。",
      published:
        "プロファイルを公開しました。有効にする前にストアフロントを確認してください。",
      activated: "新しい購入手続きでプロファイルを有効にしました。",
      retired: "プロファイルを廃止しました。",
    },
    readiness: {
      profileFields: "プロファイルの項目",
      profileFieldsDetail: "名前、通貨、ポリシーの参照が設定されています。",
      cartLimits: "カートの上限",
      cartLimitsDetail: "商品数と数量の上限は有効です。",
      paymentReady:
        "各支払い方法に決済アカウントがあります。有効にするには、有効な決済アカウントが必要です。",
      paymentNotReady:
        "支払い方法を1つ以上オンにして、それぞれを受け付けるアカウントを選んでください。",
      blocker: (label, detail) => `${label}：${detail}`,
      checksLabel: "公開前のチェック",
      passed: (count) => `${count}件中${count}件のチェックに合格`,
      toResolve: (count) => `解決が必要な項目 ${count}件`,
      savedRevision: "保存済みのリビジョン",
      saveFirst: "公開を確認する前に、変更を保存してください。",
      matchesSaved: "この設定は保存済みの下書きと一致しています。",
      reviewPublication: "公開を確認",
      activeHere: "このストアフロントで有効",
      reviewActivation: "有効化を確認",
      reviewRetirement: "廃止を確認",
    },
    experience: {
      label: "お客様の購入方法",
      intro:
        "保存したバージョンを公開して有効にするまで、お客様は現在有効なチェックアウトを使います。",
      shop: "ショップ",
      name: "名前",
      nameNeeded: "ストアフロント名が必要です",
      orderLimit: "注文の上限",
      items: (count) => `${count}個`,
      customerDetails: "お客様情報",
      account: "アカウント",
      guestOrAccount: "ゲストまたはアカウント",
      email: "メール",
      phone: "電話",
      receiving: "注文の受け取り",
      choices: "選択肢",
      fulfillmentRules: "お渡しのルール",
      configured: "設定済み",
      setupNeeded: "設定が必要",
      payment: "支払い",
      payIn: "支払い通貨",
      methods: "支払い方法",
      tax: "税",
      taxIncluded: "価格に含む",
      taxQuoted: "チェックアウト時に計算",
      afterPurchase: "購入後",
      refunds: "返金",
      support: "お客様サポート",
      addSupport: "サポート窓口を追加してください",
      fulfillment: {
        pickup_only: "店頭で受け取り",
        shipping_only: "住所へ発送",
        buyer_choice: "受け取りまたは発送",
      },
    },
    editor: {
      buyerKinds: {
        guest_or_account: "ゲストまたは会員アカウント",
      },
      contacts: {
        email_required_phone_optional: "メール必須、電話は任意",
        email_and_phone_required: "メールと電話が必須",
      },
      fulfillmentKinds: {
        pickup_only: "受け取りのみ",
        shipping_only: "発送のみ",
        buyer_choice: "お客様が受け取りか発送を選択",
      },
      taxKinds: {
        merchant_inclusive: "税込価格（店舗が設定）",
        provider_quoted: "外部サービスで税を計算",
      },
      whereCustomersShop: "1. お客様が購入する場所",
      currencyHelp: "精算通貨の3文字のコードです（JPY、SGD など）。",
      merchantDisplayName: "店舗の表示名",
      locale: "チェックアウトのロケール",
      termsPolicy: "利用規約ポリシー",
      privacyPolicy: "プライバシーポリシー",
      supportContact: "サポート窓口",
      whoCanOrder: "2. 注文できる人と購入できるもの",
      minimumLines: "商品の種類の最小数",
      maximumLines: "商品の種類の最大数",
      maximumQuantity: "1注文あたりの最大個数",
      buyerAccess: "購入できる人",
      requiredContact: "必須の連絡先",
      salesChannel: "販売チャネル",
      howCustomersReceive: "3. 注文の受け取り方法",
      fulfillmentChoices: "お渡しの選択肢",
      taxCalculation: "税の計算",
      paymentAndCare: "4. 支払いと購入後の対応",
      paymentHelp:
        "お客様が使える支払い方法をオンにして、それを受け付ける決済アカウントを選んでください。",
      cancellationPolicy: "キャンセルポリシー",
      refundPolicy: "返金ポリシー",
      save: "チェックアウト設定を保存",
      saveNote: "保存しても、以前のリビジョンはすべて残ります。",
      pickupPolicy: "受け取りポリシー",
      shippingPolicy: "発送ポリシー",
      jurisdictionPolicy: "課税地域ポリシー",
      taxCapability: "税計算機能",
      taxRegistrationPolicy: "税登録ポリシー",
    },
    routes: {
      noAccount:
        "支払いを受け付ける決済アカウントがまだありません。「連携」ページで Stripe か KOMOJU を接続してください。",
      accountFor: (method) => `${method}の決済アカウント`,
      off: "オフ",
      noneOn: "オンの支払い方法がありません。",
      bindingMissing: "この決済アカウントはありません",
      bindingInactive: "現在は支払いを受け付けていません",
      methodNotTaken: "このアカウントはこの支払い方法を受け付けません",
    },
    review: {
      publishTitle: "このプロファイルを公開しますか？",
      activateTitle: "このリビジョンを有効にしますか？",
      retireTitle: "このプロファイルを廃止しますか？",
      publishDescription:
        "公開すると、このリビジョンは固定されます。その後、ストアフロントで使えます。",
      activateDescription:
        "新しいチェックアウトはこのリビジョンを使います。開いているカートとチェックアウトは元のリビジョンのままです。",
      retireDescription:
        "廃止したプロファイルは再び有効にできません。開いているチェックアウトは引き続き有効です。",
      publish: "リビジョンを公開",
      activate: "リビジョンを有効化",
      retire: "プロファイルを廃止",
    },
    versions: {
      label: "チェックアウトのバージョン",
      title: "バージョン",
      cancelNew: "新しい下書きをキャンセル",
      newDraft: "新しい下書き",
      fromSelected: "選択中のバージョンから新しい下書きを作成",
      profileId: "プロファイルID",
      idHelp: "英小文字、数字、アンダースコア、ハイフンを使ってください。",
      create: "下書きを作成",
      active: (count) => `${count}件で有効`,
    },
    sites: {
      formRule:
        "https:// とホスト名を入力してください（例: https://shop.example）。パス、末尾のスラッシュ、ワイルドカードは使えません。",
      title: "サイト",
      intro:
        "このチェックアウトを表示できる自社サイトです。Kiji のページはいつでも表示できます。",
      loading: "サイトを読み込み中…",
      duplicate: "このサイトはすでに一覧にあります。",
      limit: (limit) =>
        `1つのストアフロントに登録できるサイトは${limit}件までです。先に1件削除してください。`,
      none: "自社サイトはまだありません。",
      listLabel: (storefrontId) => `${storefrontId}のサイト`,
      remove: (site) => `${site}を削除`,
      address: "サイトのアドレス",
      add: "サイトを追加",
      readAgain: "再読み込み",
      errors: {
        site_origins_stale:
          "別の人が一覧を変更しました。再読み込みしてください。",
        site_origins_invalid:
          "ショップがこの一覧を受け付けませんでした。各サイトの形式を確認してください。",
        storefront_not_found: "このストアフロントは一覧にありません。",
        organisation_role_insufficient:
          "サイトを変更できるのはオーナーか管理者だけです。",
      },
    },
  },
});

export type CheckoutText = (typeof CHECKOUT_MESSAGES)["en"];

/** The text of the Checkout page for code outside a component. */
export function checkoutText(): CheckoutText {
  return CHECKOUT_MESSAGES[portalLanguage()];
}

/** The words of a payment account, such as "KOMOJU (test)" or "KOMOJU（テスト）". */
export function paymentBindingName(binding: CheckoutPaymentBinding): string {
  if (portalLanguage() !== "ja" || binding.environment === "production")
    return checkoutPaymentBindingLabel(binding);
  return `${checkoutPaymentBindingLabel({ ...binding, environment: "production" })}（テスト）`;
}
