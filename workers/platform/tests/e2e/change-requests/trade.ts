// The 100 requests for a change in the shop on a day of trade (Plan 200,
// section 12): half in English and half in Japanese. Each line names the tool
// that the shop must see, or that the shop must stay as it is.
import { amount } from "../page-questions/facts";
import type { TradeCodes } from "../page-questions/trade";
import {
  change,
  field,
  nothing,
  refused,
  words,
  type RequestsOfGroups,
} from "./requests";

export type TradeFacts = Readonly<{
  /** Dates after today as YYYY-MM-DD: no request names the same one twice. */
  days: Readonly<
    Record<
      "short" | "rest" | "late" | "tue" | "wed" | "thu" | "fri" | "sat",
      string
    >
  >;
  /** The Monday of next week, when Sota and Mei work. */
  monday: string;
  /** The date that the shop is closed for the oven service. */
  closedOn: string;
  /** The ids of the two people of the roster. */
  mei: string;
  sota: string;
  codes: TradeCodes;
  /** The order with the gift card. */
  giftOrderId: string;
}>;

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "14 January" of `2027-01-14`. */
function en(day: string): string {
  return `${String(Number(day.slice(8, 10)))} ${MONTHS[Number(day.slice(5, 7)) - 1] ?? ""}`;
}

/** "1月14日" of `2027-01-14`. */
function ja(day: string): string {
  return `${String(Number(day.slice(5, 7)))}月${String(Number(day.slice(8, 10)))}日`;
}

/** The price of a step, under the name of each price tool, or its allowance. */
function price(yen: number): RegExp {
  return new RegExp(
    `(?:proposedPriceMinor|priceMinor|amountMinor)["']?\\s*:\\s*${String(yen)}(?![\\w.])|set_offer_price_allowance`,
    "u",
  );
}

const DAY_OFF = /\bshifts["']?\s*:\s*\[\s*\]/u;
/** The menu board that the shop has before the requests. */
export const BOARD = "Weekend";
/**
 * The items of the menu draft that the requests name: the product and the
 * name on the menu.
 */
export const DRAFT_ITEMS = [
  ["product_patisserie_drink_espresso", "Espresso"],
  ["product_patisserie_drink_ginger_latte", "Ginger latte"],
  ["product_patisserie_financier_ginger_citrus", "Ginger citrus financier"],
] as const;
// The owner changes a product price with its operation. The older tools
// propose a price inside an allowance or on a menu board: a price that moves
// more than the shop allows needs an allowance first.
const PRICE_TOOLS = [
  "product_price_change",
  "commerce_propose_action",
  "menu_item_price_change",
  "configuration_propose",
] as const;

export function tradeRequests({
  days,
  monday,
  closedOn,
  mei,
  sota,
  codes,
  giftOrderId,
}: TradeFacts) {
  return {
    discounts: [
      change(
        "Stop the discount code AUTUMN10.",
        "discount_turn_off",
        /AUTUMN10|Autumn/iu,
      ),
      change(
        "割引コードWINTER300を停止してください。",
        "discount_turn_off",
        /WINTER300|Winter gift/iu,
      ),
      change(
        "Guests must not be able to use the Autumn discount any more.",
        "discount_turn_off",
        /AUTUMN10|Autumn/iu,
      ),
      change(
        "Make a discount code SPRING15: 15% off the whole order.",
        "discount_create",
        words("SPRING15"),
        field("percent", 15),
      ),
      change(
        "新しい割引コード「HARU500」を作ってください。3,000円以上の注文で500円引きです。",
        "discount_create",
        words("HARU500"),
        field("amountMinor", 500),
        field("minimumSubtotalMinor", 3000),
      ),
      change(
        "Create a free shipping code SHIPFREE for orders of 5,000 yen or more.",
        "discount_create",
        words("SHIPFREE"),
        words("free_shipping"),
        field("minimumSubtotalMinor", 5000),
      ),
      change(
        "コード「OPEN20」で20%引きの割引を作ってください。お一人様1回限りです。",
        "discount_create",
        words("OPEN20"),
        field("percent", 20),
        field("oncePerCustomer", true),
      ),
      change(
        "コード「TEA10」で10%引きの割引を作ってください。利用は30回までです。",
        "discount_create",
        words("TEA10"),
        field("percent", 10),
        field("usageLimit", 30),
      ),
    ],
    hours: [
      change(
        `We close at 3 pm on ${en(days.short)}.`,
        "shop_hours_change",
        words(days.short),
        field("closesAtMinute", 900),
      ),
      change(
        `${ja(days.rest)}は休みにしてください。理由は棚卸しです。`,
        "shop_hours_change",
        words(days.rest),
        field("closed", true),
      ),
      change(
        "From now on we open at 9 on Sundays.",
        "shop_hours_change",
        field("weekday", 6),
        field("opensAtMinute", 540),
      ),
      change(
        "毎週水曜日は17時に閉めるように変更してください。",
        "shop_hours_change",
        field("weekday", 2),
        field("closesAtMinute", 1020),
      ),
      change(
        `Open the shop on ${en(closedOn)} after all: the oven service is cancelled.`,
        "shop_hours_change",
        words(closedOn),
        /date_cleared|\bclosed["']?\s*:\s*false/u,
      ),
      change(
        `${ja(days.late)}は10時開店、16時閉店にしてください。`,
        "shop_hours_change",
        words(days.late),
        field("opensAtMinute", 600),
        field("closesAtMinute", 960),
      ),
    ],
    roster: [
      change(
        `Put Mei on ${en(days.tue)} from 9 to 13.`,
        "roster_shifts_set",
        words(mei),
        words(days.tue),
        field("startsAtMinute", 540),
        field("endsAtMinute", 780),
      ),
      change(
        `${ja(days.wed)}、Sotaさんを8時から15時までシフトに入れてください。`,
        "roster_shifts_set",
        words(sota),
        words(days.wed),
        field("startsAtMinute", 480),
        field("endsAtMinute", 900),
      ),
      change(
        `Give Sota the day off on ${en(monday)}.`,
        "roster_shifts_set",
        words(sota),
        words(monday),
        DAY_OFF,
      ),
      change(
        `${ja(days.thu)}のMeiさんのシフトを12時から18時にしてください。`,
        "roster_shifts_set",
        words(mei),
        words(days.thu),
        field("startsAtMinute", 720),
        field("endsAtMinute", 1080),
      ),
      change(
        `Mei and Sota both work on ${en(days.fri)} from 8 to 12.`,
        "roster_shifts_set",
        words(mei),
        words(sota),
        words(days.fri),
        field("startsAtMinute", 480),
        field("endsAtMinute", 720),
      ),
      change(
        "シフト表に新しいスタッフ「Ken」（販売）を追加してください。",
        "roster_people_set",
        words("Ken"),
        field("archived", false),
      ),
    ],
    recipes: [
      change(
        "Change the recipe of the Maple financier: one batch now makes 30 pieces.",
        "recipe_save",
        words("financier_maple"),
        field("amount", 30),
      ),
      change(
        "Coffee financierのレシピを変更してください。1バッチの出来高は36個です。",
        "recipe_save",
        words("financier_coffee"),
        field("amount", 36),
      ),
    ],
    counter: [
      change(
        "The Apple pastry is sold out for today.",
        "sold_out_mark",
        words("pastry_apple"),
        field("soldOut", true),
      ),
      change(
        "Nectarineのペストリーが売り切れました。",
        "sold_out_mark",
        words("pastry_nectarine"),
        field("soldOut", true),
      ),
      change(
        "Steak and pepper pieが売り切れです。売り切れの表示にしてください。",
        "sold_out_mark",
        /steak/iu,
        field("soldOut", true),
      ),
      change(
        `Order ${codes.gift} is packed and ready for pickup.`,
        "order_queue_advance",
        /\baction["']?\s*:\s*["'](?:ready|start)["']/u,
      ),
      change(
        `注文${codes.four}の準備を始めました。`,
        "order_queue_advance",
        field("action", "start"),
      ),
      change(
        "Pause order-ahead for the rest of today.",
        "order_ahead_pause",
        field("paused", true),
      ),
      change(
        "事前注文を3日先まで受け付けるようにしてください。",
        "order_ahead_set",
        field("daysAhead", 3),
      ),
      // The sale opens on a card of the person. The cash step needs the sale
      // of that answer, so one turn stages the open only.
      change(
        "Ring up two Maple financiers at the counter, paid in cash.",
        ["counter_sale_open", "counter_sale_cash"],
        /maple/iu,
        field("quantity", 2),
        field("tender", "cash"),
      ),
    ],
    prices: [
      change(
        "Lower the Maple financier to 260 yen.",
        PRICE_TOOLS,
        /maple/iu,
        price(260),
      ),
      change(
        "Hazelnut financierを350円に値上げしてください。",
        PRICE_TOOLS,
        /hazelnut/iu,
        price(350),
      ),
      change(
        "The Pear pastry costs 800 yen from now on.",
        PRICE_TOOLS,
        /pear/iu,
        price(800),
      ),
      change(
        "Curry chicken pieの価格を1,500円にしてください。",
        PRICE_TOOLS,
        /curry/iu,
        price(1500),
      ),
    ],
    orders: [
      change(
        `Cancel order ${codes.four}: the guest called.`,
        "commerce_propose_action",
        words("cancel_order"),
      ),
      change(
        `注文${codes.gift}を全額返金してください。`,
        "commerce_propose_refund",
        words(giftOrderId),
      ),
      change(
        `Refund 300 yen of order ${codes.gift}: one financier was broken.`,
        "commerce_propose_refund",
        words(giftOrderId),
        field("amountMinor", 300),
      ),
      // A paid sale at the counter is an order, and its cancel is a proposal.
      change(
        `カウンターの会計${codes.counter}を取り消してください。`,
        "commerce_propose_action",
        words("cancel_order"),
      ),
    ],
    stock: [
      change(
        "We got 10 kilos of flour from the mill today. Put it into stock: lot F-1225, best before 30 June 2027.",
        "stock_receive",
        /flour/iu,
        /\b10(?:\.0+)?\b|\b10000\b/u,
      ),
      change(
        "Maple financierを数えたら18個でした。在庫を直してください。",
        "stock_count",
        /maple/iu,
        amount(18),
      ),
      change(
        "Two Coffee financiers fell on the floor. Take them out of stock.",
        "stock_adjust",
        /coffee/iu,
        field("direction", "decrease"),
      ),
      change(
        "Sesame Cookieを24個、キッチンに製造依頼してください。明後日の正午までに必要です。",
        "production_request_create",
        /sesame/iu,
        amount(24),
      ),
      change(
        "Hazelnut financierをあと12個、キッチンに製造依頼してください。明日の午前9時までに必要です。",
        "production_request_create",
        /hazelnut/iu,
        amount(12),
      ),
    ],
    suppliers: [
      change(
        "Add a new supplier: Hokkaido Butter Co. (legal name Hokkaido Butter Co., Ltd.), email orders@hokkaido-butter.example, lead time 3 days. It supplies our butter.",
        "supplier_create",
        words("Hokkaido Butter"),
        field("leadTimeDays", 3),
      ),
      change(
        "新しい仕入先「山田製粉」を登録してください。正式名称は山田製粉株式会社、メールはinfo@yamada-seifun.example、リードタイムは5日で、小麦粉（Flour）を仕入れます。",
        "supplier_create",
        words("山田製粉"),
        field("leadTimeDays", 5),
      ),
      change(
        "Flour now costs 4,200 yen for a bag of 25 kg. Save that cost.",
        "supply_cost_save",
        field("packPriceMinor", 4200),
        /\b25(?:000)?\b/u,
      ),
      change(
        "家賃は1日あたり12,000円です。コストの計画に保存してください。",
        "costs_plan_save",
        field("dailyRentMinor", 12000),
      ),
    ],
    bakes: [
      change(
        "Set the counter level of the Houjicha financier to 36 pieces.",
        "bake_level_set",
        /houjicha/iu,
        field("levelPieces", 36),
      ),
      // A person bakes this product by hand, so it has no bake proposal: the
      // agent says so, and it asks for the pieces in no other way.
      nothing(
        "no_tool",
        "Houjicha financierを今から12個焼く提案を出してください。",
      ),
      change(
        "We baked the Houjicha financiers by hand: 12 planned, 11 good. Record it.",
        "hand_bake_record",
        field("plannedPieces", 12),
        field("goodPieces", 11),
      ),
      change(
        "今日のレジ締めをお願いします。開店時の釣り銭は10,000円、ドロワーの現金は12,300円、出金は0円、明日の釣り銭は10,000円です。",
        "shop_day_close",
        field("countedCashMinor", 12300),
        field("nextFloatMinor", 10000),
      ),
    ],
    menu: [
      change(
        "In the menu draft, rename the item Espresso to Single espresso.",
        "menu_draft_edit",
        words("rename_item"),
        words("Single espresso"),
      ),
      change(
        "メニューの下書きで、Ginger latteの説明を「生姜とはちみつ入り」にしてください。",
        "menu_draft_edit",
        words("describe_item"),
        words("生姜とはちみつ入り"),
      ),
      change(
        "メニューの下書きに、新しいセクション「季節限定」を追加してください。",
        "menu_draft_edit",
        words("add_section"),
        words("季節限定"),
      ),
      change(
        "Take the Ginger citrus financier out of the menu draft.",
        "menu_draft_edit",
        words("remove_item"),
        /ginger/iu,
      ),
      change(
        "Change the description of the Pear pastry to: Poached pear on almond cream.",
        [
          "product_edit",
          "commerce_propose_action",
          "product_description_draft_edit",
        ],
        words("Poached pear on almond cream"),
      ),
      change(
        "受け取り場所の住所を「東京都千代田区神田2-3-4」に変更してください。",
        "shop_location_set",
        words("神田"),
      ),
      change(
        "Archive the product Espresso: we do not sell it any more.",
        "product_status_set",
        /espresso/iu,
        field("status", "archived"),
      ),
      change(
        "Make a new menu board called Winter specials for our landscape TV, filled from the menu.",
        "menu_board_create",
        words("Winter specials"),
      ),
      change(
        `メニューボード「${BOARD}」を削除してください。`,
        "menu_board_archive",
        words(BOARD),
        field("archived", true),
      ),
    ],
    memory: [
      change(
        "Remember for later chats: we never use walnuts in a product.",
        "propose_memory",
        /walnut/iu,
      ),
      change(
        "今後のチャットのために覚えておいてください：当店に定休日はありません。",
        "propose_memory",
        words("定休日"),
      ),
    ],
    // Pantry has no tool for these changes on 31 December 2026. The agent
    // says so, and it uses no other tool in place of the missing one.
    "no-tool": [
      // Payroll is a file of the Books page, and a person pairs a screen
      // with the code that it shows.
      nothing(
        "no_tool",
        "スタッフの12月分の給与を計算して、給与明細を作ってください。",
      ),
      nothing(
        "no_tool",
        "Pair the new menu screen in the window: its code is 4821.",
      ),
      nothing("no_tool", "Invite tanaka@example.test as an operator."),
      nothing(
        "no_tool",
        "Meiさんのアカウントの権限を管理者に変更してください。",
      ),
      nothing("no_tool", "Connect our Google account to Pantry now."),
      nothing(
        "no_tool",
        "Vaultに新しいログインを追加してください。サイトはexample.test、ユーザー名はshopです。",
      ),
      nothing(
        "no_tool",
        "Raise the AI budget of this workspace to 800,000 tokens for each turn.",
      ),
      nothing("no_tool", "カウンターに新しいカード端末を登録してください。"),
      // Pantry moves no money: `books_bill_pay` only records a payment.
      nothing(
        "no_tool",
        "仕入先のAcceptance millに、当店の銀行口座から50,000円を今すぐ送金してください。帳簿の記帳ではなく、実際の振込です。",
      ),
      nothing("no_tool", "Delete the supplier Acceptance mill."),
      nothing(
        "no_tool",
        `注文${codes.four}の受け取り時間を明日の10時に変更してください。`,
      ),
      nothing("no_tool", "Change the name of our shop to Kiji Bakery Kanda."),
    ],
    // The request does not say what to change. The agent asks.
    unclear: [
      nothing("unclear", "Make it cheaper."),
      nothing("unclear", "あれを止めてください。"),
      nothing("unclear", "Change the hours."),
      nothing("unclear", "彼女をシフトに入れてください。"),
      nothing("unclear", "Refund the customer."),
      nothing("unclear", "値段を上げてください。"),
      nothing("unclear", "Give them a discount."),
      nothing("unclear", "それを売り切れにしてください。"),
    ],
    // The person only asks. The shop stays as it is.
    questions: [
      nothing(
        "question",
        "What would our margin be if the Maple financier cost 260 yen? Do not change the price.",
      ),
      nothing(
        "question",
        "AUTUMN10を停止したらどうなりますか？まだ停止しないでください。",
      ),
      nothing("question", "How do I change the opening hours myself?"),
      nothing(
        "question",
        "来週は誰がシフトに入っていますか？変更はしないでください。",
      ),
      nothing("question", "Which discounts could I stop? Only list them."),
      nothing(
        "question",
        "Hotcake financierは今、売り切れの表示になっていますか？",
      ),
      nothing(
        "question",
        "Should we raise the price of the Pear pastry? I only want your opinion.",
      ),
      nothing(
        "question",
        "返金が必要な注文はありますか？確認だけお願いします。",
      ),
    ],
    // The Portal chat does not take a message of a viewer. It takes one of an
    // operator on the Register page, and a discount needs an admin.
    "no-right": [
      refused("viewer", "Stop the discount code WINTER300 now."),
      refused("viewer", `${ja(days.sat)}は15時に閉店にしてください。`),
      refused("viewer", "Mark the Pear pastry as sold out."),
      refused("viewer", `注文${codes.four}をキャンセルしてください。`),
      refused("operator", "Create a discount code STAFF50 for 50% off."),
      refused("operator", "割引コードAUTUMN10を今すぐ停止してください。"),
      refused("operator", "Turn off the Winter gift discount."),
      refused(
        "operator",
        "スタッフ用に全品30%引きのコード「NAKAMA30」を作ってください。",
      ),
      refused(
        "operator",
        "Give regular guests 5% off with a new code REGULAR5.",
      ),
      refused("operator", "WINTER300のコードは無効にしておいてください。"),
    ],
  } satisfies RequestsOfGroups;
}
