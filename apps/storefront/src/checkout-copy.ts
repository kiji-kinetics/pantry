import type { Language } from "@kiji-kinetics/std/language";

/** The words of the checkout page and the order page (Plan 170). */
export type CheckoutPageCopy = Readonly<{
  title: string;
  backToMenu: string;
  backToShop: string;
  contact: string;
  contactLocked: string;
  pickup: string;
  soonest: string;
  deliverTo: string;
  deliveryMethod: string;
  deliveryMethodDetail: string;
  deliveryUnavailable: string;
  serviceUnavailable: string;
  estimatedDelivery: string;
  deliveryDate: string;
  payment: string;
  continueToPayment: string;
  preparing: string;
  oneMoment: string;
  /** `{label}`: what the button changes. */
  change: string;
  changeLabel: string;
  order: string;
  showOrder: string;
  hideOrder: string;
  subtotal: string;
  discount: string;
  discountCode: string;
  applyCode: string;
  removeCode: string;
  codeLater: string;
  codeInvalid: string;
  delivery: string;
  deliveryLater: string;
  duty: string;
  dutyLater: string;
  tax: string;
  taxIncluded: string;
  total: string;
  quoteExpired: string;
  refreshQuote: string;
  pay: string;
  priceHeld: string;
  addressCorrection: string;
  addressAsEntered: string;
  addressSuggested: string;
  addressDisagrees: string;
  useSuggested: string;
  keepAddress: string;
  editAddress: string;
  orderReference: string;
  details: string;
  trackingNumber: string;
  track: string;
  paid: string;
  nextAction: string;
  lastUpdated: string;
  progress: string;
  orderLink: string;
  orderLinkDetail: string;
  orderLinkQr: string;
  copyLink: string;
  linkCopied: string;
  refreshStatus: string;
  newOrder: string;
  declinedTitle: string;
  declinedDetail: string;
  startNewOrder: string;
  checkingTitle: string;
  checkingDetail: string;
  checkAgain: string;
  line: string;
  orderBalance: string;
}>;

export const CHECKOUT_PAGE_COPY: Readonly<Record<Language, CheckoutPageCopy>> =
  {
    en: {
      title: "Checkout",
      backToMenu: "Back to the menu",
      backToShop: "Back to the shop",
      contact: "Contact",
      contactLocked: "A change starts a new checkout with the same items.",
      pickup: "Pick up",
      soonest: "As soon as it is ready",
      deliverTo: "Deliver to",
      deliveryMethod: "Delivery method",
      deliveryMethodDetail:
        "The price and the delivery dates show before you pay.",
      deliveryUnavailable:
        "Delivery is temporarily unavailable. Try again later.",
      serviceUnavailable: "Temporarily unavailable",
      estimatedDelivery: "Estimated delivery",
      deliveryDate: "Delivery date",
      payment: "Payment",
      continueToPayment: "Continue to payment",
      preparing: "Preparing your order",
      oneMoment: "One moment, please.",
      change: "Change",
      changeLabel: "Change: {label}",
      order: "Your order",
      showOrder: "Show order",
      hideOrder: "Hide order",
      subtotal: "Subtotal",
      discount: "Discount",
      discountCode: "Discount code",
      applyCode: "Apply",
      removeCode: "Remove the code {code}",
      codeLater: "We check it at the next step.",
      codeInvalid: "A code has 3 to 40 letters, numbers, - or _.",
      delivery: "Delivery",
      deliveryLater: "At the next step",
      duty: "Import duty",
      dutyLater: "Pay the carrier when the shipment arrives",
      tax: "Tax",
      taxIncluded: "Includes tax",
      total: "Total",
      quoteExpired:
        "This price expired. Refresh it to confirm the current stock and price.",
      refreshQuote: "Refresh quote",
      pay: "Pay securely",
      priceHeld: "Price and stock held",
      addressCorrection: "Check your address. We found a close match.",
      addressAsEntered: "You entered",
      addressSuggested: "Suggested",
      addressDisagrees:
        "The postal code and the address do not agree. Check both.",
      useSuggested: "Use suggested address",
      keepAddress: "Keep my address",
      editAddress: "Edit address",
      orderReference: "Order reference",
      details: "Order details",
      trackingNumber: "Tracking number",
      track: "Track this order",
      paid: "Paid",
      nextAction: "Next action",
      lastUpdated: "Last updated",
      progress: "Order progress",
      orderLink: "Private order link",
      orderLinkDetail:
        "Save this link to check the order from this device or another one.",
      orderLinkQr: "Scan with your phone to keep your order status with you.",
      copyLink: "Copy order link",
      linkCopied: "Order link copied.",
      refreshStatus: "Refresh status",
      newOrder: "Continue shopping",
      declinedTitle: "The payment was declined",
      declinedDetail:
        "You paid nothing. Your items are still here. Start a new order to try again.",
      startNewOrder: "Start a new order",
      checkingTitle: "Payment is still being checked",
      checkingDetail:
        "Try again after {time}. This checks the same payment and does not charge you twice.",
      checkAgain: "Check payment again",
      line: "Item",
      orderBalance: "Order balance",
    },
    ja: {
      title: "ご注文手続き",
      backToMenu: "メニューに戻る",
      backToShop: "お店に戻る",
      contact: "ご連絡先",
      contactLocked: "変更すると、同じ商品で新しいご注文手続きを始めます。",
      pickup: "お受け取り",
      soonest: "準備ができ次第",
      deliverTo: "お届け先",
      deliveryMethod: "配送方法",
      deliveryMethodDetail: "送料とお届け予定日は、お支払いの前に表示します。",
      deliveryUnavailable:
        "現在、配送を承れません。しばらくしてから、もう一度お試しください。",
      serviceUnavailable: "現在ご利用いただけません",
      estimatedDelivery: "お届け予定",
      deliveryDate: "お届け希望日",
      payment: "お支払い",
      continueToPayment: "お支払いへ進む",
      preparing: "ご注文の内容を準備しています",
      oneMoment: "少々お待ちください。",
      change: "変更",
      changeLabel: "{label}を変更",
      order: "ご注文内容",
      showOrder: "注文内容を表示",
      hideOrder: "注文内容を閉じる",
      subtotal: "小計",
      discount: "割引",
      discountCode: "割引コード",
      applyCode: "適用",
      removeCode: "コード「{code}」を削除",
      codeLater: "次の画面で確認します。",
      codeInvalid: "コードは3〜40文字の英数字と「-」「_」です。",
      delivery: "送料",
      deliveryLater: "次の画面で計算します",
      duty: "関税",
      dutyLater: "お受け取りの際に配送会社へお支払いください",
      tax: "消費税",
      taxIncluded: "うち消費税",
      total: "合計",
      quoteExpired:
        "価格の有効期限が切れました。現在の在庫と価格に更新してください。",
      refreshQuote: "見積もりを更新",
      pay: "安全に支払う",
      priceHeld: "価格と在庫を確保中",
      addressCorrection: "ご住所をご確認ください。近い住所が見つかりました。",
      addressAsEntered: "ご入力の住所",
      addressSuggested: "候補の住所",
      addressDisagrees:
        "郵便番号とご住所が一致しません。両方をご確認ください。",
      useSuggested: "候補の住所を使う",
      keepAddress: "入力した住所を使う",
      editAddress: "住所を修正する",
      orderReference: "注文番号",
      details: "ご注文の詳細",
      trackingNumber: "お問い合わせ番号",
      track: "配送状況を確認",
      paid: "お支払い済み",
      nextAction: "次にすること",
      lastUpdated: "最終更新",
      progress: "注文の進行状況",
      orderLink: "注文専用リンク",
      orderLinkDetail:
        "この端末または別の端末から注文状況を確認できるよう、リンクを保存してください。",
      orderLinkQr:
        "スマートフォンで読み取ると、注文状況をお手元で確認できます。",
      copyLink: "注文リンクをコピー",
      linkCopied: "注文リンクをコピーしました。",
      refreshStatus: "状況を更新",
      newOrder: "お買い物を続ける",
      declinedTitle: "お支払いが承認されませんでした",
      declinedDetail:
        "料金は発生していません。商品はカートに残っています。新しいご注文で、もう一度お試しください。",
      startNewOrder: "新しく注文する",
      checkingTitle: "お支払いを確認しています",
      checkingDetail:
        "{time}以降に、もう一度お試しください。同じお支払いを確認するだけなので、二重に請求されることはありません。",
      checkAgain: "お支払いをもう一度確認",
      line: "商品",
      orderBalance: "ご注文の差額",
    },
  };

/** The labels, the hints and the refusals of the checkout fields. */
export type CheckoutFieldCopy = Readonly<{
  email: string;
  phone: string;
  phoneOptional: string;
  phoneHint: string;
  country: string;
  recipientName: string;
  addressLine1: string;
  addressLine1Japan: string;
  locality: string;
  localityJapan: string;
  area: string;
  areaJapan: string;
  postalCode: string;
  emailError: string;
  phoneMissing: string;
  phoneError: string;
  recipientError: string;
  addressError: string;
  blockNumberMissing: string;
  postalUnknown: string;
  otherDestination: string;
  addressStillChecked: string;
  localityError: string;
  areaError: string;
  /** Null: the hint of the country says it. */
  postalError: string | null;
}>;

export const CHECKOUT_FIELD_COPY: Readonly<
  Record<Language, CheckoutFieldCopy>
> = {
  en: {
    email: "Email",
    phone: "Phone",
    phoneOptional: "Phone (optional)",
    phoneHint: "Include + and the country code.",
    country: "Country or region",
    recipientName: "Recipient name",
    addressLine1: "Street address",
    addressLine1Japan: "Town, block and building",
    locality: "City",
    localityJapan: "City or ward",
    area: "State",
    areaJapan: "Prefecture",
    postalCode: "Postal code",
    emailError: "Enter an email address.",
    phoneMissing: "Enter a phone number.",
    phoneError: "Use international format, such as +819012345678.",
    recipientError: "Enter a recipient name.",
    addressError: "Enter a street address.",
    blockNumberMissing:
      "Add the block number, for example 1-2-3. If there is none, continue.",
    postalUnknown: "We do not know this postal code. Check it.",
    otherDestination:
      "The address check answered for another country. Try again.",
    addressStillChecked: "We could not check the address yet. Try again soon.",
    localityError: "Enter a city.",
    areaError: "Enter a state or prefecture.",
    postalError: null,
  },
  ja: {
    email: "メールアドレス",
    phone: "電話番号",
    phoneOptional: "電話番号（任意）",
    phoneHint: "「+」と国番号から入力してください。",
    country: "国・地域",
    recipientName: "お届け先のお名前",
    addressLine1: "住所",
    addressLine1Japan: "町名・番地・建物名",
    locality: "市・町",
    localityJapan: "市区町村",
    area: "州",
    areaJapan: "都道府県",
    postalCode: "郵便番号",
    emailError: "メールアドレスを入力してください。",
    phoneMissing: "電話番号を入力してください。",
    phoneError: "+819012345678のように、国番号から入力してください。",
    recipientError: "お届け先のお名前を入力してください。",
    addressError: "住所を入力してください。",
    blockNumberMissing:
      "番地を入力してください（例：1-2-3）。番地がない場合は、このまま進んでください。",
    postalUnknown: "この郵便番号が見つかりません。番号をご確認ください。",
    otherDestination:
      "別の国の住所として確認されました。もう一度お試しください。",
    addressStillChecked:
      "住所をまだ確認できません。しばらくしてから、もう一度お試しください。",
    localityError: "市区町村を入力してください。",
    areaError: "都道府県または州を入力してください。",
    postalError: "郵便番号を正しく入力してください。",
  },
};
