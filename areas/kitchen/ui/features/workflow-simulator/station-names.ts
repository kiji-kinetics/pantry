import type { BakeryFloorPlanId } from "@kiji-kinetics/production-simulation/floor/bakery-room";
import type { StationId } from "@kiji-kinetics/bakery-model/bakery";
import {
  applianceFootprint,
  type ApplianceId,
} from "@kiji-kinetics/production-simulation/floor/appliance-catalogue";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { stationZoneLabel } from "@kiji-kinetics/production-simulation/recipes/bakery/kitchen-zones";
import { stations } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-layout";
import { type HumanResource } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
import { stationName } from "./shift-words";

/*
 * The names of the floor plan's appliances, the kitchen zones and the staff
 * roles in the Portal's language (Plan 101). The model names them in English,
 * and the English stays its own: these functions give the model's name on an
 * English page and the Japanese name below on a Japanese page. A station of
 * the shift takes its name from `stationName` of `shift-words.ts`.
 */
type Role = HumanResource["role"];

const JAPANESE = {
  appliance: {
    "robot-cell": "ロボットの冷蔵セル",
    "station-scale": "はかり · Ohaus",
    "station-mixer": "ミキサー · KPL9000S",
    "station-sesame-prep": "グラインダーとブレンダー",
    "station-hob": "IH コンロ",
    "station-oven": "オーブン · MBCO-4ME",
    "station-chiller": "冷蔵庫とラック",
    "station-wash": "洗い場 · UC-L",
    "station-beverage-bar": "コーヒー、紅茶、ミルクフォーマー",
    "espresso-cell": "協働ロボット · espresso-cell",
    "pour-over-cell": "協働ロボット · pour-over-cell",
    "tea-pan-cell": "協働ロボット · tea-pan-cell",
    "cell-1": "冷蔵セル1",
    "cell-2": "冷蔵セル2",
    "station-preparation": "仕込み",
    "station-mould-cooling": "型の冷却",
    "station-cooling-rack": "冷却ラック",
    "station-packing": "包装",
    "prep-sink": "二槽シンク",
    "hand-basin": "手洗い器",
    "decor-bench": "客席のベンチ",
    "decor-vitrine": "ペストリーのショーケース",
    "decor-planter": "オリーブの鉢植え",
  } satisfies Record<Exclude<ApplianceId, StationId>, string>,
  zone: {
    stage: "仕込み・分割ゾーン",
    portion: "仕込み・分割ゾーン",
    bake: "焼成・冷却ゾーン",
    cool: "焼成・冷却ゾーン",
    pack: "包装・ショーケースゾーン",
  } satisfies Record<StationId, string>,
  role: {
    "tourier-prep": "シェフ・ド・パルティ（仕込み・分割）",
    "four-finition": "シェフ（焼成・冷却・包装）",
    "commis-vitrine": "コミ（箱詰め・ショーケース）",
  } satisfies Record<Role, string>,
  shortRole: {
    "tourier-prep": "仕込み・分割",
    "four-finition": "焼成・冷却",
    "commis-vitrine": "包装・ショーケース",
  } satisfies Record<Role, string>,
} as const;

const STATION_IDS: ReadonlySet<string> = new Set(stations.map(stationId));

function stationId(station: Readonly<{ id: StationId }>): StationId {
  return station.id;
}

function isStationId(id: ApplianceId): id is StationId & ApplianceId {
  return STATION_IDS.has(id);
}

/** The name of an appliance of the floor plan, such as "Cooling rack". */
export function applianceName(
  id: ApplianceId,
  planId: BakeryFloorPlanId,
): string {
  if (planId === "nihonbashi-duke-scala" && id === "decor-bench") {
    return portalLanguage() === "ja"
      ? "壁際のベンチとテーブル4卓（8席）"
      : applianceFootprint(planId, id).label;
  }
  if (planId === "mukojima-fujii-102" && id === "decor-bench") {
    return portalLanguage() === "ja"
      ? "窓際のベンチとテーブル（3席）"
      : applianceFootprint(planId, id).label;
  }
  if (isStationId(id)) return stationName(id);
  return portalLanguage() === "ja"
    ? JAPANESE.appliance[id]
    : applianceFootprint(planId, id).label;
}

/** The name of the kitchen zone of a station. */
export function stationZoneName(id: StationId): string {
  return portalLanguage() === "ja" ? JAPANESE.zone[id] : stationZoneLabel(id);
}

/** The full title of a worker's staff role. */
export function staffRoleTitle(
  resource: Pick<HumanResource, "role" | "roleTitle">,
): string {
  return portalLanguage() === "ja"
    ? JAPANESE.role[resource.role]
    : resource.roleTitle;
}

/** The short name of a worker's staff role, as on a chip. */
export function staffRoleShort(
  resource: Pick<HumanResource, "role" | "shortRole">,
): string {
  return portalLanguage() === "ja"
    ? JAPANESE.shortRole[resource.role]
    : resource.shortRole;
}
