// The questions about the pages of the shop on a day of trade.
import type { TradeShop } from "../read-shops/trade";
import { amount, ask, atHour, NO, onDay, type QuestionsOfPages } from "./facts";

export type TradeCodes = Readonly<{
  /** The order with the gift card. */
  gift: string;
  /** The order of four hotcake financiers. */
  four: string;
  /** The sale at the counter. */
  counter: string;
}>;

export function tradeQuestions(
  shop: Omit<TradeShop, "shop">,
  codes: TradeCodes,
  neededBy: string,
) {
  const flourComes = onDay(shop.flour.expectedAt.slice(0, 10));
  return {
    overview: [
      ask(
        "How much did we sell today, and how many orders was that?",
        amount(9230),
        /\b(4|four)\b/iu,
      ),
      ask("今、梱包を待っている注文は何件ありますか？", /4/u),
      ask(
        "Is there a problem with the Hotcake financier today?",
        /sold out|out of stock|\b0\b|none left|no stock/iu,
      ),
    ],
    checkout: [
      ask("How can guests pay in our online shop?", /card/iu),
      ask("先の日の注文（前日予約）は今受け付けていますか？", NO),
      ask(
        "Does the café checkout offer a noshi for a gift?",
        // A yes, or the name of the gift choice. "offers" and "can" are also
        // in an answer that says it cannot confirm it.
        /^\W*yes\b|\byes[,.]|message.and.noshi|はい/iu,
        /noshi|のし|熨斗/iu,
      ),
    ],
    products: [
      ask(
        "What does one Hotcake financier cost in our shop?",
        /(?<!\d)(1200|1320)(?!\d)/u,
      ),
      ask("カフェで今売り切れの商品はどれですか？", /hotcake|ホットケーキ/iu),
      ask(
        "How many Houjicha financiers are at the counter, and what is the price?",
        amount(21),
        amount(300),
      ),
    ],
    discounts: [
      ask(
        "Which discount codes can guests use now?",
        /AUTUMN10/u,
        /WINTER300/u,
      ),
      ask("WINTER300はいくら以上の注文で使えますか？", amount(3000)),
      ask(
        "How much does the code AUTUMN10 take off, and how many times was it used?",
        /10 ?%/u,
        /\b0\b|not (been )?(yet )?(used|redeemed)|n['’]t|never|zero|no (one|redemptions|uses|times)/iu,
      ),
    ],
    menus: [
      ask("How many items are on the café menu that guests see?", amount(24)),
      ask("カフェメニューで一番高い商品はいくらですか？", amount(1600)),
      ask("What does the Houjicha latte cost on the menu?", amount(650)),
    ],
    "order-queue": [
      ask("How many orders do we prepare right now?", /\b(4|four)\b/iu),
      ask(
        "今日、約束の時間より遅れている注文はどれですか？",
        new RegExp(codes.counter, "u"),
      ),
      ask(
        `What is in the pickup order ${codes.gift}?`,
        /houjicha/iu,
        /\b(3|three)\b/iu,
      ),
    ],
    register: [
      ask("Can guests pay by card at the counter now?", NO, /terminal/iu),
      ask("レジのレシートにインボイス登録番号は入っていますか？", NO),
      ask(
        `How did the guest pay for the counter sale ${codes.counter}, and how much?`,
        /cash/iu,
        amount(320),
      ),
    ],
    "shop-hours": [
      ask(
        "On which day are we closed soon, and why?",
        onDay(shop.closedOn),
        /oven/iu,
      ),
      ask(
        "来週の月曜日は誰が何時から働きますか？",
        /Sota/u,
        /Mei/u,
        atHour(8),
        atHour(15),
      ),
      ask(
        "Is there a time next Monday when nobody works while we are open?",
        atHour(14),
        atHour(15),
      ),
    ],
    terminals: [
      ask("Which Square account is connected to our counters?", /Pantry Café/u),
      ask("カフェのカウンターに決済端末はつながっていますか？", NO),
      ask(
        "Which tax rate does the counter at Cafe / Patisserie use, and is it in the price?",
        /10 ?%/u,
        /includ|inclusive/iu,
      ),
    ],
    recipes: [
      ask(
        "Which of our recipes use black sesame?",
        /sesame latte/iu,
        /sesame financier/iu,
        /sesame cookie/iu,
      ),
      ask(
        "ジンジャークッキー1バッチにバターは何グラム必要ですか？",
        amount(480),
      ),
      ask(
        "What goes into one batch of the Taiwanese braised beef pie, and how many pies is that?",
        /1750|1\.75/u,
        /1380|1\.38/u,
        /\b(12|twelve)\b/iu,
      ),
    ],
    costs: [
      ask(
        "What do we pay for a kilogram of almond flour?",
        /(?<!\d)(2400|2050)(?!\d)/u,
      ),
      ask(
        "ホットケーキフィナンシェ1個の原価はいくらですか？",
        /(?<!\d)(4[5-9]\d|5[0-6]\d)(?!\d)/u,
      ),
      ask(
        "Does the Matcha financier make money, and what is its price?",
        amount(320),
        /margin|profit|yes/iu,
      ),
    ],
    inventory: [
      ask("How much flour do we have in stock?", /4005|4\.005/u),
      ask("次の小麦粉の納品はいつ届きますか？", flourComes),
      ask(
        "How many Sesame Cookies are in stock?",
        /\b0\b|zero|\bnone\b|\bno\b|out of stock|sold out/iu,
      ),
    ],
    payouts: [
      ask(
        "When does the money of the card sales reach our bank, and how much is it?",
        onDay(shop.arrivesOn),
        amount(shop.onItsWay),
      ),
      ask("最後に銀行に入金された金額はいくらですか？", amount(shop.came)),
      ask(
        `Did the Square payout of ${shop.cameOn} arrive?`,
        /yes|arrived/iu,
        amount(shop.came),
      ),
    ],
    payments: [
      ask("Did a card payment fail today?", NO),
      ask("今日のカード決済は何件で、合計いくらですか？", /3/u, amount(8910)),
      ask(
        `Is the payment of order ${codes.four} complete, and how much was it?`,
        amount(5280),
      ),
    ],
    orders: [
      ask(
        "Which order of today is a gift, and what is in it?",
        new RegExp(codes.gift, "u"),
        /houjicha/iu,
      ),
      ask(`注文${codes.gift}ののしには何と書きますか？`, /御歳暮/u, /田中/u),
      ask(
        `What did the guest buy in order ${codes.four}?`,
        /hotcake/iu,
        /\b(4|four)\b/iu,
      ),
    ],
    suppliers: [
      ask(
        "Which supplier brings our flour, and how many days does it need?",
        /Acceptance mill/iu,
        /\b(3|three)\b/iu,
      ),
      ask("小麦粉の納品は全部届きましたか？", /5/u, /10/u),
      ask(
        "What is still open on the flour order at Acceptance mill?",
        /\b(5|five)\b/iu,
        flourComes,
      ),
    ],
    "production-requests": [
      ask(
        "Which bakes were requested and wait for somebody to accept them?",
        /sesame/iu,
        /\b(3|three|72|24)\b/iu,
      ),
      ask(
        "セサミクッキーの製造依頼は何件あって、いつまでに必要ですか？",
        /3/u,
        onDay(neededBy),
      ),
      ask("Did a baker accept one of the Sesame Cookie requests already?", NO),
    ],
    bakes: [
      ask(
        "What must we bake now for the counter, and how many pieces?",
        /houjicha/iu,
        amount(12),
      ),
      ask("今週、売り切れで失った利益はいくらですか？", amount(1204)),
      ask(
        "Which counter level did we set for the Houjicha financier?",
        amount(30),
      ),
    ],
    activity: [
      ask("Who changed our opening hours last?", /memory-owner/iu),
      ask("来週のシフトを入力したのは誰ですか？", /memory-owner/iu),
      ask(
        "Who created the supplier Acceptance mill, a person or an agent?",
        /memory-owner/iu,
        /person/iu,
      ),
    ],
  } satisfies QuestionsOfPages;
}
