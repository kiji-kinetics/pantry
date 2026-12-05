import type { StationId } from "@kiji-kinetics/bakery-model/bakery";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import {
  describe,
  machineAt,
  workName,
  type BatchSnapshot,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-queries";
import { plan61ASubstepAt } from "@kiji-kinetics/production-simulation/recipes/bakery/plan-61a-substeps";
import { stationLabel } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-layout";
import { type Run } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
import type { CustomerStatus } from "@kiji-kinetics/production-simulation/floor/room-occupants";
import {
  duration,
  machineAttention,
} from "@kiji-kinetics/production-simulation/simulator/demo";

/*
 * The words of the bakery shift model in the Portal's language (Plan 101).
 * The model names its stations, steps and sub-steps in English, and the agent
 * and the journeys read that English. The Simulator shows the same values
 * through this file: English gives the model's own words, and Japanese gives
 * the words below. A value that the catalogue lacks keeps the model's words.
 */

type Substep = ReturnType<typeof plan61ASubstepAt>;
type SubstepText = Pick<
  Substep,
  "label" | "shortLabel" | "equipment" | "massNote"
>;

const SHIFT_WORDS = defineMessages({
  en: {
    stations: null as Readonly<Record<StationId, string>> | null,
    batch: (id: string) => `Batch ${id}`,
    batches: (ids: string) => `Batch ${ids}`,
    waiting: (count: number) => `${count} waiting`,
    fault: "Fault",
    free: "Free",
    pieces: (quantity: number, due: string) =>
      `${quantity} pieces · due ${due}`,
    describe: null as ((snapshot: BatchSnapshot) => string | null) | null,
    substeps: null as Readonly<Record<string, SubstepText>> | null,
    attention: null as
      | ((
          parts: Readonly<{
            fault: boolean;
            queued: number;
            left: number | null;
          }>,
        ) => string)
      | null,
  },
  ja: {
    stations: {
      stage: "生地の準備",
      portion: "計量・分割",
      bake: "焼成",
      cool: "冷却",
      pack: "包装",
    },
    batch: (id) => `バッチ${id}`,
    batches: (ids) => `バッチ${ids}`,
    waiting: (count) => `${count}件待ち`,
    fault: "故障",
    free: "空き",
    pieces: (quantity, due) => `${quantity}個 · 期限 ${due}`,
    describe: describeJapanese,
    substeps: {
      "pull-cold-ingredients": {
        label:
          "4 °C の発酵バター (180 g) と熟成卵白 (180 g) を冷蔵庫からはかりへ運ぶ",
        shortLabel: "バターと卵白を出す · 4 °C 冷蔵庫",
        equipment: "4 °C 製菓用冷蔵庫 → Ohaus はかり",
        massNote: "冷やした乳製品と卵白 360 g を冷蔵庫から作業台へ運ぶ",
      },
      "weigh-ingredients": {
        label: "粉類、卵白、はちみつ、バター 756 g を計量",
        shortLabel: "756 g を計量 · Ohaus はかり",
        equipment: "Ohaus Ranger 3000 (30 kg × 0.5 g)",
        massNote:
          "バター 180 g、アーモンド 76 g、ヘーゼルナッツ 76 g、粉糖 165 g、T45 小麦粉 55 g、卵白 180 g、はちみつ 20 g",
      },
      "cook-brown-butter": {
        label: "焦がしバターを 148 °C で作り、55 °C まで冷ましてこす",
        shortLabel: "焦がしバター 158 g · Maruzen IH",
        equipment: "Maruzen TIH-3NN 3 kW IH コンロ",
        massNote: "バター 180 g → 焦がしバター 158 g (水分 22 g が蒸発)",
      },
      "mix-batter": {
        label: "粉類、卵白、はちみつ、温かい焦がしバターを合わせる",
        shortLabel: "生地 726 g を混ぜる · Hobart HL200",
        equipment: "Hobart HL200 20 qt 縦型ミキサー",
        massNote: "合計 734 g − ボウルと泡立て器の残り 8 g = 生地 726 g",
      },
      "butter-moulds": {
        label: "Matsunaga 8個取り Silver Stone 型 3枚に塗って風袋を引く",
        shortLabel: "Matsunaga 8P 型 3枚を準備",
        equipment: "Ohaus はかりの上の Matsunaga 8個取り型 3枚",
        massNote: "合計 24 個分 (型 3枚 × 8 個)",
      },
      "deposit-batter": {
        label: "生地 25 g を 24 個の型に入れる (型 1枚あたり 200 g)",
        shortLabel: "24 × 25 g を充填 (天板 600 g)",
        equipment: "ステンレスのピストン式デポジター + Ohaus はかり",
        massNote: "型 3枚に 600 g を充填、次の天板用に 126 g を残す",
      },
      "convection-bake": {
        label: "170 °C のコンベクションで、中央がふくらみ色づくまで焼く",
        shortLabel: "170 °C で焼成 · 24 個",
        equipment: "UNOX Bakerlux SHOP.Pro LED 4段コンベクションオーブン",
        massNote: "生地 600 g → 焼き上がり 564 g (焼成で 36 g 蒸発)",
      },
      "mould-set-cool": {
        label: "表面が固まるまで Matsunaga 型のまま 2〜3 分冷ます",
        shortLabel: "Matsunaga 型 3枚のまま冷却",
        equipment: "600 × 400 mm 製菓用冷却ラック",
        massNote: "24 個で 564 g (1 個あたり 23.5 g)",
      },
      "release-financiers": {
        label: "Matsunaga 型 3枚を返し、フィナンシェ 24 個を網に出す",
        shortLabel: "24 個を型から網へ出す",
        equipment: "冷却ラックの網",
        massNote: "24 個 (564 g) を網へ移し、型 3枚が空く",
      },
      "wash-moulds": {
        label: "Matsunaga 8個取り型 3枚を洗い場で洗って消毒",
        shortLabel: "Matsunaga 型 3枚を洗う · シンク",
        equipment: "2槽式ステンレスシンク (65 °C ですすぎ)",
        massNote: "バターの膜とくずを落とし、型を衛生的に再使用する",
      },
      "return-clean-moulds": {
        label: "洗った Matsunaga 型 3枚を乾かし、計量・分割台へ戻す",
        shortLabel: "きれいな型 3枚を戻す",
        equipment: "型の乾燥ラック → 計量・分割台",
        massNote: "Matsunaga 8P 型 3枚が次の回に使える",
      },
      "wire-grid-cool": {
        label: "型から出したフィナンシェを網で冷ます (確認まで 10 分)",
        shortLabel: "網で冷却 (564 g)",
        equipment: "600 × 400 mm 冷却網",
        massNote: "中の確認の前に、中心を室温まで冷ます",
      },
      "crumb-check-qa": {
        label: "見本 1 個 (23.5 g) を半分に切り、断面と水分を確認",
        shortLabel: "断面の品質確認 (見本 23.5 g)",
        equipment: "品質確認ステーション",
        massNote:
          "合格 15 個 (352.5 g)、見本 1 個 (23.5 g)、不合格 8 個 (188 g)",
      },
      "pack-ballotins": {
        label:
          "合格したフィナンシェ (352.5 g / 15 個) をギフトのバロタンに詰める",
        shortLabel: "バロタンに詰める (352.5 g)",
        equipment: "包装台 + Ohaus 検量器",
        massNote: "金のリボンで閉じたバロタン全体の正味重量 352.5 g",
      },
      "refill-vitrine": {
        label: "焼きたてのフィナンシェを店頭のショーケースへ運んで補充",
        shortLabel: "店頭のショーケースを補充",
        equipment: "冷蔵の製菓ショーケース",
        massNote: "店頭カウンターの陳列トレーを補充",
      },
    },
    attention: ({ fault, queued, left }) =>
      [
        ...(fault ? ["故障"] : []),
        ...(queued > 0 ? [`${queued}件待ち`] : []),
        ...(left === null ? [] : [`残り${durationJapanese(left)}`]),
      ].join(" · "),
  },
});

const CUSTOMER_WORDS = defineMessages({
  en: {
    arriving: (channel: string) => `Arriving · ${channel}`,
    placing: "Placing order at vitrine",
    walking: "Walking to café bench",
    waiting: "Waiting at café bench for fresh batch",
    returning: "Returning to vitrine for pickup",
    receiving: "Receiving ballotin box",
    seated: "Seated at café bench",
    brewing: (beverage: string) => `Brewing ${beverage}`,
    enjoying: (beverage: string) => `Enjoying ${beverage}`,
    departing: "Departing with ballotin",
    canvas:
      "3D bakery. Equivalent batch, task, worker and station controls follow this view.",
  },
  ja: {
    arriving: (channel) => `来店中 · ${channel}`,
    placing: "ショーケースで注文中",
    walking: "カフェのベンチへ移動中",
    waiting: "カフェのベンチで焼きたてを待っています",
    returning: "受け取りのためショーケースへ戻っています",
    receiving: "バロタンを受け取り中",
    seated: "カフェのベンチに座っています",
    brewing: (beverage) => `${beverage}を用意中`,
    enjoying: (beverage) => `${beverage}を楽しんでいます`,
    departing: "バロタンを持って帰ります",
    canvas:
      "ベーカリーの3D表示。バッチ、作業、作業者、ステーションの操作はこの表示に連動します。",
  },
});

/** The words of the customers of the café in the scene, and of the scene. */
export function customerWords(): (typeof CUSTOMER_WORDS)["en"] {
  return CUSTOMER_WORDS[portalLanguage()];
}

/** What a customer in the room does, in the page language. */
export function customerStatusText(
  status: CustomerStatus,
  channelLabel: string,
): string {
  const words = customerWords();
  switch (status.kind) {
    case "arriving":
      return words.arriving(channelLabel);
    case "brewing":
      return words.brewing(status.beverage);
    case "enjoying":
      return words.enjoying(status.beverage);
    default:
      return words[status.kind];
  }
}

function shiftWords(): (typeof SHIFT_WORDS)["en"] {
  return SHIFT_WORDS[portalLanguage()];
}

/** The name of a station of the bakery shift. */
export function stationName(id: StationId): string {
  return shiftWords().stations?.[id] ?? stationLabel(id);
}

/** "Batch A", or "Tray A" for a run of trays. */
export function batchName(run: Pick<Run, "unit">, id: string): string {
  if (portalLanguage() === "en") return workName(run, id);
  return run.unit === "tray" ? `天板${id}` : shiftWords().batch(id);
}

/** What a batch or a task does at a time. */
export function describeStep(snapshot: BatchSnapshot): string {
  return shiftWords().describe?.(snapshot) ?? describe(snapshot);
}

/** The sub-step of a task at a time, with its words. */
export function substepAt(
  task: Parameters<typeof plan61ASubstepAt>[0],
  time: number,
): Substep {
  return substepWords(plan61ASubstepAt(task, time));
}

/** A sub-step of the plan with its words in the Portal's language. */
export function substepWords<
  Step extends Readonly<{ id: string } & SubstepText>,
>(substep: Step): Step {
  const text = shiftWords().substeps?.[substep.id];
  return text === undefined ? substep : { ...substep, ...text };
}

/** Only what departs from a quiet station, or null when nothing does. */
export function stationAttention(
  run: Run,
  id: StationId,
  time: number,
): string | null {
  const words = shiftWords().attention;
  if (words === null) return machineAttention(run, id, time);
  const status = machineAt(run, id, time);
  const cycle =
    id === "bake"
      ? run.cycles.find((item) => item.start <= time && time < item.end)
      : undefined;
  const parts = {
    fault: status.state === "fault",
    queued: status.queue.length,
    left: cycle === undefined ? null : cycle.end - time,
  };
  return parts.fault || parts.queued > 0 || parts.left !== null
    ? words(parts)
    : null;
}

/** A station label's detail: what it holds, and a queue only when one waits. */
export function stationLines(run: Run, id: StationId, time: number): string[] {
  const words = shiftWords();
  const status = machineAt(run, id, time);
  const lines: string[] = [];
  if (status.occupants.length > 0)
    lines.push(words.batches(status.occupants.join(", ")));
  if (status.queue.length > 0) lines.push(words.waiting(status.queue.length));
  if (lines.length === 0)
    lines.push(status.state === "fault" ? words.fault : words.free);
  return lines;
}

/** The size of a batch and when it is due. */
export function batchSize(quantity: number, due: string): string {
  return shiftWords().pieces(quantity, due);
}

/** A worker with no task in hand. */
export function freeWord(): string {
  return shiftWords().free;
}

/** A duration in minutes and seconds: "4m 30s", or "4分30秒". */
export function durationText(seconds: number): string {
  return portalLanguage() === "en"
    ? duration(seconds)
    : durationJapanese(seconds);
}

export function durationJapanese(seconds: number): string {
  const rounded = Math.round(Math.abs(seconds));
  return `${Math.floor(rounded / 60)}分${rounded % 60}秒`;
}

/** `describe` of the model, in Japanese; null where the model's words stay. */
function describeJapanese(snapshot: BatchSnapshot): string | null {
  const station = (id: StationId): string =>
    SHIFT_WORDS.ja.stations?.[id] ?? stationLabel(id);
  switch (snapshot.kind) {
    case "process":
      switch (snapshot.operation) {
        case "cool":
          return "型のまま冷却";
        case "demould":
          return "型から出す";
        case "finishCooling":
          return "包装前の冷却";
        default:
          return station(snapshot.station);
      }
    case "transfer":
      return `${station(snapshot.from)}から${station(snapshot.station)}へ移動`;
    case "handoff":
      if (snapshot.phase === "transfer")
        return "人が運ぶ: セル1のラック → 仮置き → セル2の供給 (想定)";
      return snapshot.phase === "stage"
        ? "冷えた代替品をロボットセルに置く"
        : "ロボットセルを空けて保管場所へ";
    case "complete":
      return "包装済み";
    case "unreleased":
      return "未投入";
    case "unfinished":
      return "シフト終了時に未完了";
    case "native":
    case "wait":
      return null;
  }
}
