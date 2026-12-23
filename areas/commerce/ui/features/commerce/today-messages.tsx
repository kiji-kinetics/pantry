import type React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import type { OrdersByChannel } from "@kiji-kinetics/control-api";

/*
 * The text of the commerce cards and rows of the Today page (Plan 101): the
 * sales, the busy hours, the stock, the open orders, what sold and the
 * money. Dates, times and amounts come from `Intl` in the Portal's language.
 */

function ordersEnglish(count: number): string {
  return count === 1 ? "1 order" : `${count} orders`;
}

function piecesEnglish(count: number): string {
  return count === 1 ? "1 piece" : `${count} pieces`;
}

/** The orders of each channel; a channel with no order is not named. */
function channelParts(
  orders: OrdersByChannel,
  name: Readonly<Record<keyof OrdersByChannel, (count: number) => string>>,
): string[] {
  return (["counter", "online", "marketplace", "agent"] as const)
    .filter((channel) => orders[channel] > 0)
    .map((channel) => name[channel](orders[channel]));
}

function andList(parts: readonly string[]): string {
  return parts.length < 2
    ? parts.join("")
    : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

export const TODAY_MESSAGES = defineMessages({
  en: {
    loading: "Loading…",
    open: "Open",
    list: (items: readonly string[]) => items.join(", "),
    sales: {
      title: "Sales today",
      failed: "The sales could not be read.",
      noSale: (weekday: string) =>
        `No sale yet today, and none last ${weekday}.`,
      soFar: (money: string, orders: number) =>
        `${money} so far from ${ordersEnglish(orders)}`,
      against: (percent: React.ReactNode, weekday: string): React.ReactNode => (
        <>
          , {percent} on last {weekday}
        </>
      ),
      end: ".",
      projected: (amount: string) =>
        ` At this pace the day ends near ${amount}.`,
      channels: (orders: OrdersByChannel) =>
        ` By channel: ${andList(
          channelParts(orders, {
            counter: (count) => `${count} at the counter`,
            online: (count) => `${count} online`,
            marketplace: (count) => `${count} from a marketplace`,
            agent: (count) => `${count} from an agent`,
          }),
        )}.`,
      truncated: " The day has more orders than this chart counts.",
      today: "Today",
      lastWeekday: (weekday: string) => `Last ${weekday}`,
      atThisPace: "At this pace",
      now: (money: string) => `Now ${money}`,
      chartLabel: (weekday: string) => `Sales today against last ${weekday}`,
    },
    busyHours: {
      title: "Busy hours",
      noOrders: (weeks: number) =>
        `The shop took no order in the ${weeks} weeks before today.`,
      busiest: (weekday: string, hour: string, orders: number, weeks: number) =>
        `The busiest hour is ${weekday} at ${hour}: ${ordersEnglish(orders)} on average, from the last ${weeks} weeks. The frame is now.`,
      truncated: " The weeks have more orders than this chart counts.",
      chartLabel: "Orders for each hour of each weekday",
    },
    stock: {
      kind: "Order",
      name: "Stock",
      itemsToOrder: (count: number) => `${count} items to order`,
      moreItems: (count: number) => `${count} more`,
      productsLow: (count: number) =>
        count === 1
          ? "1 product is low or out"
          : `${count} products are low or out`,
      noneLeft: "None left",
      left: (quantity: string) => `${quantity} left`,
      reorderAt: (left: string, point: string) =>
        `${left}, reorder at ${point}`,
      title: "Stock to watch",
      failed: "The stock could not be read.",
      noCount: "No ingredient has a stock count.",
      countStock: "Count the stock",
      enough: (counted: number) =>
        counted === 1
          ? "The 1 counted item has enough stock."
          : `Each of the ${counted} counted items has enough stock.`,
      short: (counted: number, out: number, low: number) => {
        const parts: string[] = [];
        if (out > 0) parts.push(out === 1 ? "1 is out" : `${out} are out`);
        if (low > 0) parts.push(low === 1 ? "1 is low" : `${low} are low`);
        const items = counted === 1 ? "1 item" : `${counted} items`;
        return `Of ${items}, ${parts.join(" and ")}. The mark is the reorder point.`;
      },
      ofTarget: (available: string, target: string) =>
        `${available} of ${target}`,
    },
    orders: {
      kind: "Pack",
      name: "Open orders",
      toPack: (count: number, more: boolean) =>
        count === 1 && !more
          ? "1 order to pack"
          : `${more ? "More than " : ""}${count} orders to pack`,
      oldest: (name: string, placed: string | null) =>
        `The oldest is ${name}${placed === null ? "" : `, from ${placed}`}`,
      shipsFirst: (name: string, day: string) =>
        `Ship first: ${name}, on ${day}`,
      shipOn: (day: string) => `Ship on ${day}`,
      gifts: (count: number) => (count === 1 ? "1 gift" : `${count} gifts`),
    },
    mix: {
      title: "What sold today",
      failed: "The orders could not be read.",
      other: "Other",
      otherProducts: "Other products",
      sold: (count: number) => `${count} sold`,
      nothing: "Nothing sold yet today.",
      summary: (pieces: number, orders: number, top: string, most: number) =>
        `${piecesEnglish(pieces)} in ${ordersEnglish(orders)}. ${top} sold the most: ${most}.`,
      truncated: " The day has more orders than this card counts.",
      chartLabel: "Pieces sold by product",
    },
    now: {
      failed: "Could not be read",
      stock: {
        title: "Stock",
        unit: "to order",
        parts: (out: number, low: number) =>
          [
            ...(out > 0 ? [`${out} out`] : []),
            ...(low > 0 ? [`${low} low`] : []),
          ].join(" · "),
        enough: (counted: number) =>
          counted === 1 ? "The 1 item is in stock" : `All ${counted} in stock`,
        noCount: "Not counted yet",
      },
      pack: {
        title: "To pack",
        unit: (count: number): string => (count === 1 ? "order" : "orders"),
        parts: (now: number, later: number) =>
          [
            ...(now > 0 ? [`${now} to ship now`] : []),
            ...(later > 0 ? [`${later} later`] : []),
          ].join(" · "),
        none: "Nothing to pack",
      },
      sales: {
        title: "Sales today",
        orders: (count: number) => ordersEnglish(count),
        against: (
          percent: React.ReactNode,
          weekday: string,
        ): React.ReactNode => (
          <>
            {percent} on last {weekday}
          </>
        ),
        none: "No sale yet",
      },
    },
    money: {
      title: "Money",
      parts: {
        ingredients: "Ingredients",
        packaging: "Packaging",
        waste: "Waste",
        feesAndTax: "Fees and tax",
        margin: "Margin",
      },
      planLabel: "The parts of the planned sales",
      marginFailed: "The margin could not be read.",
      noPlan: "No product has a price and a cost yet.",
      marginIs: (percent: number) =>
        `The margin is ${percent}% of the planned sales.`,
      payoutsFailed: "The payouts could not be read.",
      noProvider: "No payment provider is connected.",
      unread: (providers: readonly string[]) =>
        ` The payouts of ${providers.join(" and ")} could not be read.`,
      noPayout: (days: number) =>
        `No payout arrives in the bank in the next ${days} days.`,
      arrives: (amount: string, days: number) =>
        `${amount} arrives in the bank in the next ${days} days.`,
      payoutsLabel: "Payouts for each day",
    },
  },
  ja: {
    loading: "読み込み中…",
    open: "開く",
    list: (items) => items.join("、"),
    sales: {
      title: "今日の売上",
      failed: "売上を読み込めませんでした。",
      noSale: (weekday) =>
        `今日はまだ売上がありません。先週の${weekday}も売上はありませんでした。`,
      soFar: (money, orders) => `今日はこれまでに${orders}件の注文で${money}`,
      against: (percent, weekday) => (
        <>
          、先週の{weekday}比 {percent}
        </>
      ),
      end: "。",
      projected: (amount) =>
        `このペースでは、今日の売上は約${amount}になる見込みです。`,
      channels: (orders) =>
        `内訳は${channelParts(orders, {
          counter: (count) => `店頭${count}件`,
          online: (count) => `オンライン${count}件`,
          marketplace: (count) => `マーケットプレイス${count}件`,
          agent: (count) => `エージェント${count}件`,
        }).join("、")}です。`,
      truncated: "このグラフは今日の注文の一部だけを集計しています。",
      today: "今日",
      lastWeekday: (weekday) => `先週の${weekday}`,
      atThisPace: "このペース",
      now: (money) => `現在 ${money}`,
      chartLabel: (weekday) => `今日の売上と先週の${weekday}の比較`,
    },
    busyHours: {
      title: "混雑する時間帯",
      noOrders: (weeks) => `今日までの${weeks}週間に注文はありませんでした。`,
      busiest: (weekday, hour, orders, weeks) =>
        `最も混雑するのは${weekday}の${hour}台で、過去${weeks}週間の平均は${orders}件の注文です。枠のマスが現在の時間帯です。`,
      truncated: "このグラフはこの期間の注文の一部だけを集計しています。",
      chartLabel: "曜日と時間帯ごとの注文数",
    },
    stock: {
      kind: "発注",
      name: "在庫",
      itemsToOrder: (count) => `発注する品目 ${count}件`,
      moreItems: (count) => `ほか${count}件`,
      productsLow: (count) => `残りわずか・品切れの商品 ${count}件`,
      noneLeft: "在庫なし",
      left: (quantity) => `残り${quantity}`,
      reorderAt: (left, point) => `${left}、発注点 ${point}`,
      title: "注意が必要な在庫",
      failed: "在庫を読み込めませんでした。",
      noCount: "在庫数を記録した材料がありません。",
      countStock: "在庫を数える",
      enough: (counted) =>
        counted === 1
          ? "数えた1品目は在庫が十分です。"
          : `数えた${counted}品目はすべて在庫が十分です。`,
      short: (counted, out, low) => {
        const parts: string[] = [];
        if (out > 0) parts.push(`${out}品目が品切れ`);
        if (low > 0) parts.push(`${low}品目が残りわずか`);
        return `${counted}品目のうち、${parts.join("、")}です。印は発注点です。`;
      },
      ofTarget: (available, target) => `${available} / ${target}`,
    },
    orders: {
      kind: "梱包",
      name: "未処理の注文",
      toPack: (count, more) => `梱包する注文 ${count}件${more ? "超" : ""}`,
      oldest: (name, placed) =>
        `最も古い注文: ${name}${placed === null ? "" : `（${placed}）`}`,
      shipsFirst: (name, day) => `最初に発送: ${name}（${day}）`,
      shipOn: (day) => `発送日 ${day}`,
      gifts: (count) => `ギフト ${count}件`,
    },
    mix: {
      title: "今日売れた商品",
      failed: "注文を読み込めませんでした。",
      other: "その他",
      otherProducts: "その他の商品",
      sold: (count) => `${count}個販売`,
      nothing: "今日はまだ売れた商品がありません。",
      summary: (pieces, orders, top, most) =>
        `${orders}件の注文で${pieces}個が売れました。最も売れたのは${top}（${most}個）です。`,
      truncated: "このカードは今日の注文の一部だけを集計しています。",
      chartLabel: "商品ごとの販売個数",
    },
    now: {
      failed: "読み込めませんでした",
      stock: {
        title: "在庫",
        unit: "件を発注",
        parts: (out, low) =>
          [
            ...(out > 0 ? [`品切れ ${out}`] : []),
            ...(low > 0 ? [`残りわずか ${low}`] : []),
          ].join("・"),
        enough: (counted) => `${counted}品目すべて十分`,
        noCount: "まだ数えていません",
      },
      pack: {
        title: "梱包待ち",
        unit: () => "件",
        parts: (now, later) =>
          [
            ...(now > 0 ? [`すぐ発送 ${now}`] : []),
            ...(later > 0 ? [`あとで ${later}`] : []),
          ].join("・"),
        none: "梱包する注文はありません",
      },
      sales: {
        title: "今日の売上",
        orders: (count) => `注文 ${count}件`,
        // The weekday is the same one, so the line does not name it.
        against: (percent) => <>先週比 {percent}</>,
        none: "まだ売上がありません",
      },
    },
    money: {
      title: "お金の流れ",
      parts: {
        ingredients: "材料",
        packaging: "包材",
        waste: "ロス",
        feesAndTax: "手数料と税金",
        margin: "利益",
      },
      planLabel: "計画売上の内訳",
      marginFailed: "利益率を読み込めませんでした。",
      noPlan: "価格と原価がそろった商品はまだありません。",
      marginIs: (percent) => `利益は計画売上の${percent}%です。`,
      payoutsFailed: "入金情報を読み込めませんでした。",
      noProvider: "決済サービスが接続されていません。",
      unread: (providers) =>
        `${providers.join("と")}の入金情報を読み込めませんでした。`,
      noPayout: (days) => `今後${days}日間に銀行への入金はありません。`,
      arrives: (amount, days) =>
        `今後${days}日間に${amount}が銀行に入金されます。`,
      payoutsLabel: "日ごとの入金",
    },
  },
});

export type TodayText = (typeof TODAY_MESSAGES)["en"];
