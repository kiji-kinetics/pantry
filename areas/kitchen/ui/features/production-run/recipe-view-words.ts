import { defineMessages } from "@kiji-kinetics/std/language";

/*
 * The words that several recipe stations share (Plan 101): the drinks, the
 * financier stages and the pastry bench. A text of one recipe stays in a
 * catalogue at the top of its file. Equipment models stay as names. The
 * station's own words ("Stage", "Camera view") are in RECIPE_MESSAGES.
 */
export const RECIPE_VIEW_WORDS = defineMessages({
  en: {
    stationView: "Station view",
    benchView: "Bench view",
    processCheck: "Process check",
    brewTime: "Brew time",
    deviations: "Deviations",
    brewDeviations: "Brew deviations",
    stoppedAfterFailure: "Stopped after a failure",
    robotUnavailable: "The robot visual is unavailable.",
    workcellPrepared: "Workcell prepared at t = 0.00 s.",
    workcellReset: "Workcell reset to t = 0.00 s.",
    applyToSchedule: "Apply to Tier 3 schedule",
    scenarioApplied: (recipe: string) => `Updated ${recipe} scenario applied.`,
    inductionHob: "Induction hob",
    inductionHobModel: "Induction hob model",
    espressoMachine: "Espresso machine",
    carrierSlipRecovery:
      "Fault-recovery calibration · 14 mm carrier slip & FR10 cell 1 re-seat",
    cellTwoRestage:
      "Fault-recovery calibration · 18 mm clamp hold & Cell 1 → Cell 2 failover",
    /** The hobs of a recipe author, with the kind of each. */
    authorHobs: {
      maruzen: "Maruzen MIH-02C (2.0 kW ceramic plate)",
      vollrath: "Vollrath Mirage Pro 59500P (1.8 kW countertop)",
      "panasonic-kz-ck1402": "Panasonic KZ-CK1402 (1.4 kW / 100 V starter hob)",
      "rinnai-rsb-150pj": "Rinnai RSB-150PJ (5.23 kW gas stove)",
    },
  },
  ja: {
    stationView: "ステーション全体",
    benchView: "作業台全体",
    processCheck: "工程チェック",
    brewTime: "抽出時間",
    deviations: "ずれ",
    brewDeviations: "抽出のずれ",
    stoppedAfterFailure: "失敗のため停止",
    robotUnavailable: "ロボットの表示を利用できません。",
    workcellPrepared: "ワークセルを t = 0.00 秒で準備しました。",
    workcellReset: "ワークセルを t = 0.00 秒に戻しました。",
    applyToSchedule: "Tier 3 の予定に適用",
    scenarioApplied: (recipe) => `${recipe}のシナリオを更新して適用しました。`,
    inductionHob: "IH コンロ",
    inductionHobModel: "IH コンロの機種",
    espressoMachine: "エスプレッソマシン",
    carrierSlipRecovery:
      "障害復旧のキャリブレーション・キャリア 14 mm のずれと FR10 セル1 の再設置",
    cellTwoRestage:
      "障害復旧のキャリブレーション・クランプ 18 mm 保持とセル1 → セル2 への切り替え",
    authorHobs: {
      maruzen: "Maruzen MIH-02C（2.0 kW セラミックプレート）",
      vollrath: "Vollrath Mirage Pro 59500P（1.8 kW 卓上型）",
      "panasonic-kz-ck1402": "Panasonic KZ-CK1402（1.4 kW / 100 V 入門機）",
      "rinnai-rsb-150pj": "Rinnai RSB-150PJ（5.23 kW ガスコンロ）",
    },
  },
});

type RecipeViewWords = (typeof RECIPE_VIEW_WORDS)["en"];

/** The hob choices of a recipe author. */
export function authorHobItems(
  words: RecipeViewWords,
): readonly Readonly<{ value: string; label: string }>[] {
  return [
    { value: "maruzen", label: words.authorHobs.maruzen },
    { value: "vollrath", label: words.authorHobs.vollrath },
    {
      value: "panasonic-kz-ck1402",
      label: words.authorHobs["panasonic-kz-ck1402"],
    },
    { value: "rinnai-rsb-150pj", label: words.authorHobs["rinnai-rsb-150pj"] },
  ];
}

/** The espresso machines of the espresso and latte authors. */
export const ESPRESSO_MACHINE_ITEMS = [
  { value: "linea", label: "La Marzocco Linea Classic S" },
  { value: "eagle-one", label: "Victoria Arduino Eagle One" },
];
