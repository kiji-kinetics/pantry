/**
 * What staff say when something happened in the shop, and the step that
 * records it. A statement is a request to record the fact: the search must
 * find the step from these words, in English and in Japanese.
 */
export const STATEMENTS: Readonly<
  Record<string, Readonly<{ en: readonly string[]; ja: readonly string[] }>>
> = {
  sold_out_mark: {
    en: ["The nectarine pastry is sold out.", "We ran out of croissants."],
    ja: [
      "Nectarineのペストリーが売り切れました。",
      "クロワッサンが完売しました。",
    ],
  },
  sell_out_ask_record: {
    en: ["A customer asked for the lemon tart."],
    ja: ["お客様にレモンタルトを聞かれました。"],
  },
  order_queue_advance: {
    en: ["I started to prepare order X-259.", "Order K-486 is ready."],
    ja: ["注文X-259の準備を始めました。", "注文K-486ができました。"],
  },
  stock_receive: {
    en: ["We got 10 kilos of flour.", "The butter delivery arrived."],
    ja: ["小麦粉が10キロ届きました。", "バターが入荷しました。"],
  },
  stock_count: {
    en: ["I counted 12 cartons of milk."],
    ja: ["牛乳を数えました。12本残っています。"],
  },
  hand_bake_record: {
    en: ["I baked 24 financiers by hand."],
    ja: ["フィナンシェを24個焼きました。"],
  },
};
