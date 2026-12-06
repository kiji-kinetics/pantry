import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import {
  CAFE_BEVERAGE_ROTATION,
  VITRINE_ORDER_CHANNELS,
  VITRINE_RUSH_PRESETS,
} from "@kiji-kinetics/production-simulation/recipes/bakery/vitrine-demand";
import { clock } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-queries";
import {
  type VitrineStockSnapshot,
  type CafeBeverageRecipeId,
  type VitrineOrderChannel,
  type VitrineRushPresetId,
} from "@kiji-kinetics/production-simulation/recipes/bakery/vitrine-types";

/*
 * The text that the Details panel of the shift shares with its Inputs tab
 * and the order drawer (Plan 101): the tabs, the order controls and the
 * names of the fixed values of the vitrine model.
 */
export const DETAILS_MESSAGES = defineMessages({
  en: {
    category: "Details category",
    tabs: {
      inputs: "Inputs",
      batches: "Batches",
      workers: "Workers",
      equipment: "Equipment",
    },
    autoScale: "Auto-scale batches",
    orderArrivals: "Order arrivals",
    applyRecommended: (batches: number, workers: number, trays: number) =>
      `Apply recommended (${batches}B · ${workers}W · ${trays}T)`,
    box: "box",
    pieces: "pcs",
    minutes: "m",
    channelFor: (id: string) => `Channel for ${id}`,
    beverageFor: (id: string) => `Beverage recipe for ${id}`,
    remove: "Remove",
  },
  ja: {
    category: "詳細の種類",
    tabs: {
      inputs: "条件",
      batches: "バッチ",
      workers: "作業者",
      equipment: "設備",
    },
    autoScale: "バッチを自動調整",
    orderArrivals: "注文の到着",
    applyRecommended: (batches, workers, trays) =>
      `推奨値を適用（${batches}バッチ・${workers}人・天板${trays}枚）`,
    box: "箱",
    pieces: "個",
    minutes: "分",
    channelFor: (id) => `${id}の注文経路`,
    beverageFor: (id) => `${id}のドリンク`,
    remove: "削除",
  },
});

/** The Japanese names of the model's fixed values; English keeps the model's. */
const JAPANESE = {
  channel: {
    counter: "店頭レジ",
    "qr-order": "テーブルQR",
    "walk-in": "来店",
    "click-collect": "受け取り予約",
    boutique: "ブティック",
  } satisfies Record<VitrineOrderChannel, string>,
  beverage: {
    espresso: "ダブルエスプレッソ（61E）",
    "black-sesame-milk": "黒ごまミルク（61B）",
    "ginger-black-tea": "ジンジャー紅茶（61C）",
    "ginger-milk-tea": "ジンジャーミルクティー（61D）",
    "siphon-coffee": "Hario サイフォンコーヒー（61E）",
  } satisfies Record<CafeBeverageRecipeId, string>,
  preset: {
    quiet: "静かな朝",
    normal: "通常の朝",
    "weekend-rush": "週末の混雑",
  } satisfies Record<VitrineRushPresetId, string>,
  presetDescription: {
    quiet:
      "客足の少ない朝です。開店時の在庫で朝の注文をまかなえます（自動調整: 2バッチ・作業者2人・オーブン天板4枚）。",
    normal:
      "通常の客足です。ORD-105は1回目の補充を待ちます（自動調整: 3バッチ・作業者2人・オーブン天板4枚）。",
    "weekend-rush":
      "土曜の混雑です。早く品切れになり、注文は1〜5回目の補充を待ちます（自動調整: 5バッチ・作業者3人・オーブン天板6枚）。",
  } satisfies Record<VitrineRushPresetId, string>,
} as const;

function japanese(): boolean {
  return portalLanguage() === "ja";
}

/** The name of an order channel, such as "Counter POS". */
export function channelName(
  channel: Readonly<{ id: VitrineOrderChannel; label: string }>,
): string {
  return japanese() ? JAPANESE.channel[channel.id] : channel.label;
}

/** The short name of a café drink, such as "Double Espresso (61E)". */
function beverageName(
  beverage: Readonly<{ recipe: CafeBeverageRecipeId; shortName: string }>,
): string {
  return japanese() ? JAPANESE.beverage[beverage.recipe] : beverage.shortName;
}

/** The order channels of a Select, in the page's language. */
export function channelItems(): readonly Readonly<{
  value: VitrineOrderChannel;
  label: string;
}>[] {
  return VITRINE_ORDER_CHANNELS.map((ch) => ({
    value: ch.id,
    label: channelName(ch),
  }));
}

/** The café drinks of a Select, in the page's language. */
export function beverageItems(): readonly Readonly<{
  value: CafeBeverageRecipeId;
  label: string;
}>[] {
  return CAFE_BEVERAGE_ROTATION.map((bev) => ({
    value: bev.recipe,
    label: beverageName(bev),
  }));
}

/** The drinks of an order: the model's label, or the drink and its cups. */
export function orderBeverage(
  order: Readonly<{
    beverageRecipe: CafeBeverageRecipeId;
    beverageCount: number;
    beverageLabel: string;
  }>,
): string {
  return japanese()
    ? `${JAPANESE.beverage[order.beverageRecipe]} ×${order.beverageCount}`
    : order.beverageLabel;
}

/** The short name of a demand preset, such as "Normal morning". */
export function presetName(
  preset: Readonly<{ id: VitrineRushPresetId; shortLabel: string }>,
): string {
  return japanese() ? JAPANESE.preset[preset.id] : preset.shortLabel;
}

/** What a demand preset holds and what it scales to. */
export function presetDescription(
  preset: Readonly<{ id: VitrineRushPresetId; description: string }>,
): string {
  return japanese()
    ? JAPANESE.presetDescription[preset.id]
    : preset.description;
}

type Wave = NonNullable<VitrineStockSnapshot["activeWave"]>;

/** The vitrine's state in Japanese, as the model words it in English. */
function vitrineStatusJapanese(vitrine: VitrineStockSnapshot): string {
  const target = vitrine.activeWave ?? vitrine.nextWave;
  const wave = (w: Wave): string =>
    `${w.waveNumber}回目の補充 (バッチ${w.batchId})`;
  switch (vitrine.status) {
    case "restocking":
      return vitrine.activeWave === null
        ? "ショーケースを補充中"
        : `ショーケースを補充中 · ${wave(vitrine.activeWave)}`;
    case "awaiting-refill":
      return target === null
        ? `お客様の注文${vitrine.waitingOrders.length}件がショーケースの補充を待っています`
        : `お客様の注文${vitrine.waitingOrders.length}件が${wave(target)}を待っています`;
    case "low-stock":
      return target === null
        ? "ショーケースの在庫が少なくなっています"
        : `ショーケースの在庫が少なくなっています · ${wave(target)}が待機中`;
    default:
      return "ショーケースは在庫あり";
  }
}

/** The staff and oven line of the vitrine in Japanese. */
function vitrineCapacityJapanese(
  vitrine: VitrineStockSnapshot,
  runEndSeconds: number,
): string {
  const counts = `作業者 ${vitrine.scheduledWorkerCount}/${vitrine.recommendedWorkerCount}人 · オーブン天板 ${vitrine.scheduledOvenTrays}/${vitrine.recommendedOvenTrays}枚`;
  if (vitrine.workerDeficit > 0 || vitrine.ovenTrayDeficit > 0)
    return `${counts} (${vitrine.recommendedBatchCount}バッチには作業者${vitrine.recommendedWorkerCount}人とオーブン天板${vitrine.recommendedOvenTrays}枚をおすすめします)`;
  if (vitrine.unfinishedWavesAtHorizon > 0)
    return `${counts} (${vitrine.unfinishedWavesAtHorizon}回の補充が${Math.round(runEndSeconds / 60)}分の期間を超えます)`;
  return `${counts} (${vitrine.scheduledBatchCount}回の補充がすべてシフト内に終わります)`;
}

/** The café bar line of the vitrine in Japanese. */
function vitrineBarJapanese(vitrine: VitrineStockSnapshot): string {
  const brewing = vitrine.brewingOrder;
  return brewing === null
    ? `${vitrine.servedBeverageCups} / ${vitrine.totalBeverageCups}杯を提供 · バーの最大待ち時間 ${vitrine.maxBeverageWaitSeconds}秒 (目標 900秒未満)`
    : `${orderBeverage(brewing)}を用意中 (${brewing.id} · ${brewing.beverageEquipment})`;
}

/** The arrivals line of the vitrine in Japanese. */
function vitrineArrivalsJapanese(vitrine: VitrineStockSnapshot): string {
  const orders = vitrine.orders;
  const span = `注文${orders.length}件 · ${clock(orders[0]?.orderedAt ?? 0)}–${clock(orders.at(-1)?.orderedAt ?? 0)}`;
  return vitrine.hasCustomArrivals
    ? `到着時刻を${vitrine.customArrivalCount}件編集 (${span})`
    : `プリセットの予定 (${span})`;
}

/** A demand preset with its orders and pieces, as the model's label. */
function presetJapanese(id: VitrineRushPresetId): string {
  const preset = VITRINE_RUSH_PRESETS.find((p) => p.id === id);
  return preset === undefined
    ? JAPANESE.preset[id]
    : `${JAPANESE.preset[id]} (注文${preset.orderCount}件 · ${preset.totalRequestedPieces}個)`;
}

/**
 * The lines that the vitrine model words in English: its demand, staff and
 * oven, state, café bar and arrivals. English gives the model's own words.
 */
export function vitrineText(
  vitrine: VitrineStockSnapshot,
  runEndSeconds: number,
): Readonly<{
  demand: string;
  capacity: string;
  status: string;
  bar: string;
  arrivals: string;
}> {
  if (!japanese())
    return {
      demand: vitrine.rushPresetLabel,
      capacity: vitrine.capacityRecommendationLabel,
      status: vitrine.statusLabel,
      bar: vitrine.barStatusLabel,
      arrivals: vitrine.customArrivalSummary,
    };
  return {
    demand: presetJapanese(vitrine.rushPreset),
    capacity: vitrineCapacityJapanese(vitrine, runEndSeconds),
    status: vitrineStatusJapanese(vitrine),
    bar: vitrineBarJapanese(vitrine),
    arrivals: vitrineArrivalsJapanese(vitrine),
  };
}
