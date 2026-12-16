import { ROBOTS } from "@kiji-kinetics/bakery-model/bakery-robots";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

export type SpannerRobotModel =
  "fairino-fr10" | "universal-robots-ur5e" | "fanuc-crx10ial";

export type SpannerRunMode = "transfer" | "oven-cycle" | "rack-cycle";

export type SpannerScenario = "nominal" | "blocked" | "closed-door" | "slip";

export type OvenRouteFixture = "oven-rack" | "spanner-oven-rack";

export type SpannerLaunchRequest = Readonly<{
  robot: SpannerRobotModel;
  mode: SpannerRunMode;
  scenario: SpannerScenario;
}>;

export const SPANNER_ROBOT_IDS: readonly SpannerRobotModel[] = [
  "fairino-fr10",
  "universal-robots-ur5e",
  "fanuc-crx10ial",
];

export const SPANNER_ROBOT_ITEMS: readonly Readonly<{
  value: SpannerRobotModel;
  label: string;
}>[] = SPANNER_ROBOT_IDS.map((robot) => ({
  value: robot,
  label: ROBOTS[robot].label,
}));

type Item<Value extends string> = Readonly<{ value: Value; label: string }>;

/** The words of the oven routes and the spanner-oven cobot (Plan 101). */
const MESSAGES = defineMessages({
  en: {
    modes: [
      {
        value: "rack-cycle",
        label: "Oven → table → cooling rack (3-leg cycle)",
      },
      { value: "oven-cycle", label: "Oven load and retrieve cycle (2-leg)" },
      { value: "transfer", label: "Oven load to Rail #2 (single transfer)" },
    ] as readonly Item<SpannerRunMode>[],
    scenarios: [
      { value: "nominal", label: "Nominal" },
      { value: "blocked", label: "Blocked destination" },
      { value: "closed-door", label: "Closed door" },
      { value: "slip", label: "Slip (lost grasp)" },
    ] as readonly Item<SpannerScenario>[],
    fixtures: [
      { value: "oven-rack", label: "Standard oven cell · fork clamp (UR5e)" },
      {
        value: "spanner-oven-rack",
        label: "MBCO-4ME spanner oven · overhead spanner",
      },
    ] as readonly Item<OvenRouteFixture>[],
    cobotArm: "Cobot arm",
    cannotPrepare: (code: string) => `Cannot prepare the oven cell: ${code}.`,
    notPrepared: "The oven cell could not be prepared.",
    nameAndNote: "Enter a name and note for this route.",
    failed: "Route preparation failed.",
  },
  ja: {
    modes: [
      {
        value: "rack-cycle",
        label: "オーブン → 台 → 冷却ラック (3区間のサイクル)",
      },
      {
        value: "oven-cycle",
        label: "オーブンへの投入と取り出しのサイクル (2区間)",
      },
      { value: "transfer", label: "Rail #2 へのオーブン投入 (1回の移動)" },
    ],
    scenarios: [
      { value: "nominal", label: "通常" },
      { value: "blocked", label: "行き先がふさがっている" },
      { value: "closed-door", label: "扉が閉じている" },
      { value: "slip", label: "すべり (つかみ損ね)" },
    ],
    fixtures: [
      {
        value: "oven-rack",
        label: "標準のオーブンセル · フォーククランプ (UR5e)",
      },
      {
        value: "spanner-oven-rack",
        label: "MBCO-4ME スパナーオーブン · 頭上のスパナー",
      },
    ],
    cobotArm: "協働ロボットのアーム",
    cannotPrepare: (code) => `オーブンのセルを準備できません: ${code}。`,
    notPrepared: "オーブンのセルを準備できませんでした。",
    nameAndNote: "この経路の名前とメモを入力してください。",
    failed: "経路の準備に失敗しました。",
  },
});

/** The words of the oven routes in the Portal's language. */
export function ovenRouteText(): (typeof MESSAGES)["en"] {
  return MESSAGES[portalLanguage()];
}

export function isSpannerRobot(
  value: string | null,
): value is SpannerRobotModel {
  return (
    value === "fairino-fr10" ||
    value === "universal-robots-ur5e" ||
    value === "fanuc-crx10ial"
  );
}

export function spannerRobotShortLabel(robot: SpannerRobotModel): string {
  switch (robot) {
    case "fairino-fr10":
      return "FR10";
    case "universal-robots-ur5e":
      return "UR5e";
    case "fanuc-crx10ial":
      return "CRX-10iA/L";
  }
}
