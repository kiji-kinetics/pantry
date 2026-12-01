import type {
  CheckoutMethod,
  KonbiniStore,
  PayerField,
} from "../shared/methods.ts";
import type {
  ChargeKind,
  CheckoutLocale,
  FailReason,
} from "../shared/protocol.ts";

type BankField =
  "bankName" | "branchName" | "accountType" | "accountNumber" | "accountHolder";

/** Each text of the frame. The fields of the providers get the same locale. */
export type Texts = Readonly<{
  title: string;
  close: string;
  orderSummary: string;
  charges: Readonly<Record<ChargeKind, string>>;
  methodsLabel: string;
  methods: Readonly<Record<CheckoutMethod, string>>;
  fields: Readonly<Record<PayerField, string>>;
  chooseStore: string;
  continue: string;
  pay: (amount: string) => string;
  loading: string;
  preparing: string;
  confirming: string;
  paidTitle: string;
  paidBody: string;
  pendingTitle: string;
  pendingBody: string;
  done: string;
  failed: Readonly<Record<FailReason, string>>;
  noMethods: string;
  errorStart: string;
  errorDeclined: string;
  errorMethodEnded: string;
  errorField: (field: string) => string;
  errorPickup: string;
  errorLastStep: string;
  errorChanged: string;
  offlineTitle: string;
  offlineBody: string;
  editDetails: string;
  retry: string;
  walletUnavailable: (method: string) => string;
  stores: Readonly<Record<KonbiniStore, string>>;
  voucherTitle: string;
  payEasyTitle: string;
  bankTitle: string;
  total: string;
  payBy: (deadline: string) => string;
  paymentCode: string;
  confirmationCode: string;
  instructions: string;
  bank: Readonly<Record<BankField, string>>;
  accountTypes: Readonly<Record<string, string>>;
  redirectTitle: (method: string) => string;
  redirectBody: string;
  redirectOpen: (method: string) => string;
  otherMethod: string;
  returned: string;
}>;

const en: Texts = {
  title: "Checkout",
  close: "Close",
  orderSummary: "Order summary",
  charges: {
    tax: "Tax",
    shipping: "Shipping",
    duty: "Duty",
    stored_value: "Gift card and store credit",
  },
  methodsLabel: "Payment method",
  methods: {
    card: "Card",
    apple_pay: "Apple Pay",
    google_pay: "Google Pay",
    konbini: "Convenience store",
    bank_transfer: "Bank transfer",
    pay_easy: "Pay-easy",
    paypay: "PayPay",
    rakuten_pay: "Rakuten Pay",
    merpay: "Merpay",
    au_pay: "au PAY",
    d_barai: "d Payment",
    paidy: "Paidy",
  },
  fields: {
    email: "Email address",
    familyName: "Family name",
    givenName: "Given name",
    familyNameKana: "Family name (katakana)",
    givenNameKana: "Given name (katakana)",
    phone: "Phone number",
    konbiniStore: "Store",
  },
  chooseStore: "Choose a store",
  continue: "Continue",
  pay: (amount) => `Pay ${amount}`,
  loading: "Loading the order",
  preparing: "Preparing the payment",
  confirming: "Confirming your payment",
  paidTitle: "Payment complete",
  paidBody: "Thank you for your order.",
  pendingTitle: "We are confirming your payment",
  pendingBody: "This can take a few minutes. You can close this window.",
  done: "Done",
  failed: {
    expired: "This order expired",
    declined: "This order cannot be paid any more",
    payment_received:
      "We received your payment. The shop is checking the order and will contact you. Do not pay again.",
    unavailable: "This order cannot be paid here",
  },
  noMethods: "No payment method is available for this order.",
  errorStart: "The payment did not start. Try again.",
  errorDeclined:
    "The payment was declined. Check the details or use another method.",
  errorMethodEnded:
    "The payment did not complete. Try again or use another method.",
  errorField: (field) => `Enter a valid value: ${field}`,
  errorPickup: "The pickup is too soon for this method. Use another method.",
  errorLastStep:
    "Another payment of this order is in its last step. Wait a moment.",
  errorChanged: "The order changed. Check the total before you pay.",
  offlineTitle: "The checkout has no connection",
  offlineBody: "Check your internet connection, and try again.",
  editDetails: "Change your details",
  retry: "Try again",
  walletUnavailable: (method) =>
    `${method} is not available in this browser. Use another payment method.`,
  stores: {
    seven_eleven: "7-Eleven",
    lawson: "Lawson",
    family_mart: "FamilyMart",
    ministop: "Ministop",
    daily_yamazaki: "Daily Yamazaki",
    seicomart: "Seicomart",
  },
  voucherTitle: "Pay at the store",
  payEasyTitle: "Pay with Pay-easy at your bank",
  bankTitle: "Send the bank transfer",
  total: "Total",
  payBy: (deadline) => `Pay by ${deadline}. We hold your order until then.`,
  paymentCode: "Payment code",
  confirmationCode: "Confirmation number",
  instructions: "Open the payment instructions",
  bank: {
    bankName: "Bank",
    branchName: "Branch",
    accountType: "Account type",
    accountNumber: "Account number",
    accountHolder: "Account holder",
  },
  accountTypes: {
    普通: "Ordinary",
    futsu: "Ordinary",
    normal: "Ordinary",
    当座: "Current",
    toza: "Current",
    checking: "Current",
    savings: "Savings",
  },
  redirectTitle: (method) => `Approve the payment with ${method}`,
  redirectBody:
    "The page opens in a new tab. Come back here after you approve the payment.",
  redirectOpen: (method) => `Open ${method}`,
  otherMethod: "Use another payment method",
  returned: "You can close this window and go back to the shop.",
};

const ja: Texts = {
  title: "お支払い",
  close: "閉じる",
  orderSummary: "ご注文内容",
  charges: {
    tax: "消費税",
    shipping: "送料",
    duty: "関税",
    stored_value: "ギフトカード・ストアクレジット",
  },
  methodsLabel: "お支払い方法",
  methods: {
    card: "クレジットカード",
    apple_pay: "Apple Pay",
    google_pay: "Google Pay",
    konbini: "コンビニ払い",
    bank_transfer: "銀行振込",
    pay_easy: "ペイジー",
    paypay: "PayPay",
    rakuten_pay: "楽天ペイ",
    merpay: "メルペイ",
    au_pay: "au PAY",
    d_barai: "d払い",
    paidy: "ペイディ",
  },
  fields: {
    email: "メールアドレス",
    familyName: "姓",
    givenName: "名",
    familyNameKana: "姓（カタカナ）",
    givenNameKana: "名（カタカナ）",
    phone: "電話番号",
    konbiniStore: "コンビニ",
  },
  chooseStore: "コンビニを選択",
  continue: "次へ",
  pay: (amount) => `${amount}を支払う`,
  loading: "ご注文を読み込んでいます",
  preparing: "お支払いを準備しています",
  confirming: "お支払いを確認しています",
  paidTitle: "お支払いが完了しました",
  paidBody: "ご注文ありがとうございます。",
  pendingTitle: "お支払いを確認しています",
  pendingBody: "数分かかる場合があります。この画面は閉じても問題ありません。",
  done: "完了",
  failed: {
    expired: "このご注文は期限切れです",
    declined: "このご注文はお支払いできなくなりました",
    payment_received:
      "お支払いを受け付けました。ショップがご注文を確認し、ご連絡いたします。もう一度お支払いにならないでください。",
    unavailable: "このご注文はここではお支払いできません",
  },
  noMethods: "このご注文で利用できるお支払い方法がありません。",
  errorStart: "お支払いを開始できませんでした。もう一度お試しください。",
  errorDeclined:
    "お支払いが承認されませんでした。内容をご確認いただくか、別の方法をお試しください。",
  errorMethodEnded:
    "お支払いが完了しませんでした。もう一度お試しいただくか、別の方法をお選びください。",
  errorField: (field) => `${field}を正しく入力してください`,
  errorPickup:
    "受け取りまでの時間が短いため、この方法はご利用いただけません。別の方法をお選びください。",
  errorLastStep:
    "このご注文の別のお支払いが処理中です。しばらくお待ちください。",
  errorChanged:
    "ご注文内容が変更されました。合計金額をご確認のうえ、お支払いください。",
  offlineTitle: "接続できませんでした",
  offlineBody: "インターネット接続をご確認のうえ、もう一度お試しください。",
  editDetails: "入力内容を変更する",
  retry: "もう一度試す",
  walletUnavailable: (method) =>
    `このブラウザでは${method}をご利用いただけません。別のお支払い方法をお選びください。`,
  stores: {
    seven_eleven: "セブン-イレブン",
    lawson: "ローソン",
    family_mart: "ファミリーマート",
    ministop: "ミニストップ",
    daily_yamazaki: "デイリーヤマザキ",
    seicomart: "セイコーマート",
  },
  voucherTitle: "コンビニでお支払いください",
  payEasyTitle: "ペイジーでお支払いください",
  bankTitle: "銀行振込でお支払いください",
  total: "合計",
  payBy: (deadline) =>
    `お支払い期限：${deadline}。それまでご注文をお取り置きします。`,
  paymentCode: "お支払い番号",
  confirmationCode: "確認番号",
  instructions: "お支払い方法の詳細を開く",
  bank: {
    bankName: "銀行名",
    branchName: "支店名",
    accountType: "口座種別",
    accountNumber: "口座番号",
    accountHolder: "口座名義",
  },
  accountTypes: {
    futsu: "普通",
    normal: "普通",
    toza: "当座",
    checking: "当座",
    savings: "貯蓄",
  },
  redirectTitle: (method) => `${method}でお支払いを承認してください`,
  redirectBody: "新しいタブで開きます。承認後、この画面に戻ってください。",
  redirectOpen: (method) => `${method}を開く`,
  otherMethod: "別のお支払い方法を選ぶ",
  returned: "この画面を閉じて、ショップにお戻りください。",
};

export function textsFor(locale: CheckoutLocale): Texts {
  return locale === "ja" ? ja : en;
}
