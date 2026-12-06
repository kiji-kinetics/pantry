import type { CompiledScenario } from "@kiji-kinetics/production-simulation";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import type { FactoryStationSource } from "../workflow-simulator/spatial/factory-stations";
import { MORNING_SHIFT_STATIONS } from "./morning-shift-appliances";
import {
  FINANCIER_FLAVOUR_PRODUCTS,
  financierFlavourOf,
} from "@kiji-kinetics/production-simulation/recipes/bakery/financier-flavours";
import {
  PIE_PRODUCTS,
  pieTypeOf,
} from "@kiji-kinetics/production-simulation/recipes/bakery/pie-products";

/**
 * Operator names for the places, equipment and steps of the recurring
 * financier and morning shift routes. Unknown identities keep their engine names.
 */
const PLACES = defineMessages({
  en: {
    "clean-trays": "Clean trays",
    "filled-moulds": "Filled trays",
    "oven-mould": "Oven",
    "cooling-mould": "Mould cooling position",
    "mould-sink": "Tray wash",
    "empty-grids": "Empty cooling grids",
    "loaded-grids": "Cooling rack",
    "packing-grid": "Packing table",
    "prep-vessels": "Preparation vessels",
    "clean-pan": "Clean pan",
    "clean-pans": "Clean pans",
    "clean-bowl": "Clean bowl",
    "hob-vessel": "Hob",
    "sink-vessels": "Vessel wash",
    "hazelnut-batter-holding": "Hazelnut batter container",
    "coffee-batter-holding": "Coffee batter container",
    "matcha-batter-holding": "Matcha batter container",
    "black-sesame-batter-holding": "Black sesame batter container",
    "shortcrust-fridge": "Shortcrust in the refrigerator",
    "steak-and-pepper-filling-fridge":
      "Steak and pepper filling in the refrigerator",
    "beef-bourguignon-filling-fridge":
      "Beef bourguignon filling in the refrigerator",
    "clean-braise-pans": "Clean braising pans",
    "braise-prep": "Braising pan on the bench",
    "braise-hob-positions": "Braising hob",
    "braise-pan-wash": "Braising pan wash",
    "clean-pie-trays": "Clean pie trays",
    "pie-bench": "Pie assembly bench",
    "oven-pie-tray": "Oven",
    "oven-pie-trays": "Oven",
    "pie-cooling-rack": "Pie cooling rack",
    "pie-packing": "Packing table",
    "pie-tray-wash": "Pie tray wash",
    "braise-hob": "Braising hob zones",
    "concentrate-fridge": "Sesame concentrate in the refrigerator",
    "black-tea-ginger-decoction-fridge":
      "Black tea ginger decoction in the refrigerator",
    "milk-tea-ginger-decoction-fridge":
      "Milk tea ginger decoction in the refrigerator",
    "bar-hob": "Bar induction hob",
    "bar-hob-power": "Bar induction zone",
    "bar-scale": "Bar scale",
    baker: "Baker",
    barista: "Barista",
    "prep-bench": "Preparation bench",
    "heatproof-rest": "Heatproof rest",
    "wash-pans": "Pan wash",
    "wash-area": "Wash area",
    "receiving-position": "Beverage receiving bar",
    "wash-receivers": "Receiver wash",
    "pan-staging-table": "Cobot pan staging table",
    "pan-staging-rack": "Cobot pan & carrier rack",
    "grinder-bowl": "Grinder bowl",
    "blender-jug": "Blender jug",
    "chilled-concentrate": "Chilled sesame concentrate",
    "frother-jug": "Frother jug",
    "clean-jug": "Clean frother jug",
    "oven-roast-tray": "Oven roast tray",
    "roasted-sesame-tray": "Roasted sesame tray",
    bakers: "A baker",
    "tea-worker": "Baker 1",
    "tea-worker-2": "Baker 2",
    oven: "Oven",
    scale: "Scale",
    hob: "Hob",
    "hob-power": "Induction hob zone",
    sink: "Sink",
    packing: "Packing table",
    grinder: "Spice grinder",
    blender: "Quiet blender",
    frother: "Milk frother",
    "cooling-bath": "Chiller & cooling bath",
    "staging-arm": "FAIRINO FR10 cobot",
    "coffee-grinder": "Coffee grinder",
    "espresso-machine": "Espresso machine",
    "espresso-cup": "Espresso cup",
    "pour-over-station": "Pour-over station",
    "pour-over-arm": "FAIRINO FR10 pour-over arm",
    "gooseneck-kettle": "Gooseneck kettle",
    "whisk-bowl": "Whisking bowl (chawan)",
    kettle: "Temperature-controlled kettle",
    "milk-pitcher": "Milk pitcher",
    "steam-wand": "Steam wand",
    "bar-sink": "Bar rinse sink",
    mixer: "Mixer · KPL9000S",
    "clean-pastry-trays": "Clean pastry trays",
    "pastry-bench": "Pastry assembly bench",
    "oven-pastry-trays": "Oven · MBCO-4ME",
    "pastry-cooling-rack": "Pastry cooling rack",
    "pastry-packing": "Packing table",
    "pastry-tray-wash": "Pastry tray wash",
  },
  ja: {
    "clean-trays": "きれいな天板",
    "filled-moulds": "生地を詰めた天板",
    "oven-mould": "オーブン",
    "cooling-mould": "型の冷却場所",
    "mould-sink": "天板の洗い場",
    "empty-grids": "空の冷却網",
    "loaded-grids": "冷却ラック",
    "packing-grid": "包装台",
    "prep-vessels": "仕込み用の容器",
    "clean-pan": "きれいな鍋",
    "clean-pans": "きれいな鍋",
    "clean-bowl": "きれいなボウル",
    "hob-vessel": "IH コンロ",
    "sink-vessels": "容器の洗い場",
    "hazelnut-batter-holding": "ヘーゼルナッツ生地の容器",
    "coffee-batter-holding": "コーヒー生地の容器",
    "matcha-batter-holding": "抹茶生地の容器",
    "black-sesame-batter-holding": "黒ごま生地の容器",
    "shortcrust-fridge": "冷蔵庫のショートクラスト",
    "steak-and-pepper-filling-fridge": "冷蔵庫のステーキ&ペッパーのフィリング",
    "beef-bourguignon-filling-fridge":
      "冷蔵庫のブッフ・ブルギニョンのフィリング",
    "clean-braise-pans": "きれいな煮込み鍋",
    "braise-prep": "作業台の煮込み鍋",
    "braise-hob-positions": "煮込み用コンロ",
    "braise-pan-wash": "煮込み鍋の洗い場",
    "clean-pie-trays": "きれいなパイ皿",
    "pie-bench": "パイの組み立て台",
    "oven-pie-tray": "オーブン",
    "oven-pie-trays": "オーブン",
    "pie-cooling-rack": "パイの冷却ラック",
    "pie-packing": "包装台",
    "pie-tray-wash": "パイ皿の洗い場",
    "braise-hob": "煮込み用コンロの口",
    "concentrate-fridge": "冷蔵庫の黒ごまの濃縮液",
    "black-tea-ginger-decoction-fridge": "冷蔵庫の紅茶用ジンジャー煮出し液",
    "milk-tea-ginger-decoction-fridge":
      "冷蔵庫のミルクティー用ジンジャー煮出し液",
    "bar-hob": "バーの IH コンロ",
    "bar-hob-power": "バーの IH の口",
    "bar-scale": "バーのはかり",
    baker: "ベーカー",
    barista: "バリスタ",
    "prep-bench": "仕込み台",
    "heatproof-rest": "耐熱置き台",
    "wash-pans": "鍋の洗い場",
    "wash-area": "洗い場",
    "receiving-position": "ドリンクの受け取り台",
    "wash-receivers": "受け容器の洗い場",
    "pan-staging-table": "協働ロボットの鍋置き台",
    "pan-staging-rack": "協働ロボットの鍋・容器ラック",
    "grinder-bowl": "グラインダーのボウル",
    "blender-jug": "ブレンダーのジャグ",
    "chilled-concentrate": "冷やした黒ごまの濃縮液",
    "frother-jug": "フローサーのジャグ",
    "clean-jug": "きれいなフローサーのジャグ",
    "oven-roast-tray": "オーブンの焙煎用天板",
    "roasted-sesame-tray": "焙煎したごまの天板",
    bakers: "ベーカー",
    "tea-worker": "ベーカー1",
    "tea-worker-2": "ベーカー2",
    oven: "オーブン",
    scale: "はかり",
    hob: "IH コンロ",
    "hob-power": "IH コンロの口",
    sink: "シンク",
    packing: "包装台",
    grinder: "スパイスグラインダー",
    blender: "静音ブレンダー",
    frother: "ミルクフローサー",
    "cooling-bath": "チラーと冷却槽",
    "staging-arm": "FAIRINO FR10 協働ロボット",
    "coffee-grinder": "コーヒーグラインダー",
    "espresso-machine": "エスプレッソマシン",
    "espresso-cup": "エスプレッソカップ",
    "pour-over-station": "ハンドドリップのステーション",
    "pour-over-arm": "FAIRINO FR10 ドリップアーム",
    "gooseneck-kettle": "グースネックケトル",
    "whisk-bowl": "茶碗",
    kettle: "温度調節ケトル",
    "milk-pitcher": "ミルクピッチャー",
    "steam-wand": "スチームノズル",
    "bar-sink": "バーの洗い場",
    mixer: "ミキサー · KPL9000S",
    "clean-pastry-trays": "きれいな天板",
    "pastry-bench": "デニッシュ作業台",
    "oven-pastry-trays": "オーブン · MBCO-4ME",
    "pastry-cooling-rack": "デニッシュ冷却ラック",
    "pastry-packing": "包装台",
    "pastry-tray-wash": "天板の洗い場",
  },
});

export function placeLabel(id: string): string {
  const language = portalLanguage();
  const names: Readonly<Record<string, string | undefined>> = PLACES[language];
  const known = names[id];
  if (known !== undefined) return known;
  const baker = /^baker-(\d+)$/u.exec(id);
  if (baker === null) return id;
  return language === "ja"
    ? `ベーカー${baker[1] ?? ""}`
    : `Baker ${baker[1] ?? ""}`;
}

/** The station names of the factory scenes in Japanese, by their English name. */
const JA_STATIONS: Readonly<Record<string, string>> = {
  Preparation: "仕込み",
  Hob: "IH コンロ",
  Oven: "オーブン",
  "Mould cooling": "型の冷却",
  "Cooling rack": "冷却ラック",
  Wash: "洗い場",
  Packing: "包装",
  "Pie pastry bench · Scale": "パイ生地の作業台 · はかり",
  "Fruit pastry bench · Scale": "デニッシュ作業台 · はかり",
  "Mixer · KPL9000S": "ミキサー · KPL9000S",
  "Braising hob": "煮込み用コンロ",
  "Oven · MBCO-4ME": "オーブン · MBCO-4ME",
  "Chiller & pie cooling rack": "チラーとパイの冷却ラック",
  "Cooling rack · Pastry": "冷却ラック · デニッシュ",
  "Wash · UC-L": "洗い場 · UC-L",
  "Scale · Ohaus": "はかり · Ohaus",
  "Grinder & Blender": "グラインダーとブレンダー",
  "Induction Hobs": "IH コンロ",
  "Chiller & Rack": "チラーとラック",
  "Coffee, Tea & Frother": "コーヒー・紅茶・フローサー",
};

/**
 * The name of a factory station in the Portal's language. A station keeps
 * its English `label` as data; a name that the catalogue lacks stays as it is.
 */
export function stationName(label: string): string {
  return portalLanguage() === "ja" ? (JA_STATIONS[label] ?? label) : label;
}

const INSTANCES = defineMessages({
  en: {
    batch: (number: number) => `Batch ${number}`,
    preheat: "Oven preheat",
    flavourTray: (title: string, tray: string) => `${title} tray ${tray}`,
    flavourBatter: (title: string, number: number) =>
      `${title} batter ${number}`,
    shortcrust: "Shortcrust",
    filling: (title: string) => `${title} filling`,
    pies: (title: string) => `${title}s`,
    sesameBatch: (number: number) => `Sesame batch ${number}`,
    sesameRoast: (number: number) => `Sesame roast ${number}`,
    blackTea: (number: number) => `Black tea ${number}`,
    milkTea: (number: number) => `Milk tea ${number}`,
    espresso: (number: number) => `Espresso ${number}`,
    pourOver: (number: number) => `Pour-over ${number}`,
    carrier: { grid: "grid", vessel: "vessel", tray: "tray" },
    carriers: (one: string, count: number) => (count === 1 ? one : `${one}s`),
  },
  ja: {
    batch: (number) => `バッチ${number}`,
    preheat: "オーブンの予熱",
    flavourTray: (title, tray) => `${title} 天板${tray}`,
    flavourBatter: (title, number) => `${title} 生地${number}`,
    shortcrust: "ショートクラスト",
    filling: (title) => `${title}のフィリング`,
    pies: (title) => title,
    sesameBatch: (number) => `ごまバッチ${number}`,
    sesameRoast: (number) => `ごまの焙煎${number}`,
    blackTea: (number) => `紅茶${number}`,
    milkTea: (number) => `ミルクティー${number}`,
    espresso: (number) => `エスプレッソ${number}`,
    pourOver: (number) => `ハンドドリップ${number}`,
    carrier: { grid: "網", vessel: "容器", tray: "天板" },
    carriers: (one) => one,
  },
});

/** The kind of unit a store holds: a cooling grid, a vessel or a tray. */
export function carrierKind(store: string): "grid" | "vessel" | "tray" {
  return store.includes("grid") || store === "loaded-grids"
    ? "grid"
    : store.includes("vessel") ||
        store.includes("pan") ||
        store.includes("bowl") ||
        store.includes("jug") ||
        store.includes("concentrate") ||
        store === "receiving-position" ||
        store === "wash-receivers"
      ? "vessel"
      : "tray";
}

/** The unit a store holds, for sentences such as "2 of 2 trays". */
export function carrierNoun(store: string, count: number): string {
  const words = INSTANCES[portalLanguage()];
  return words.carriers(words.carrier[carrierKind(store)], count);
}

export function instanceLabel(instance: string): string {
  const separator = instance.lastIndexOf("#");
  const source = instance.slice(0, separator);
  const sequence = Number(instance.slice(separator + 1));
  const words = INSTANCES[portalLanguage()];
  if (source === "financier-batches") return words.batch(sequence + 1);
  if (source === "financier-preheat") return words.preheat;
  const flavour = financierFlavourOf(source);
  if (flavour !== null) {
    const title = FINANCIER_FLAVOUR_PRODUCTS[flavour].title;
    return source.startsWith("load-")
      ? words.flavourTray(title, source.slice(-1).toUpperCase())
      : words.flavourBatter(title, sequence + 1);
  }
  if (source === "shortcrust-batches") return words.shortcrust;
  const pie = pieTypeOf(source);
  if (pie !== null)
    return source.endsWith("-filling-batches")
      ? words.filling(PIE_PRODUCTS[pie].title)
      : words.pies(PIE_PRODUCTS[pie].title);
  if (source === "sesame-batches") return words.sesameBatch(sequence + 1);
  if (source === "sesame-roast") return words.sesameRoast(sequence + 1);
  if (source === "black-tea-batches") return words.blackTea(sequence + 1);
  if (source === "milk-tea-batches") return words.milkTea(sequence + 1);
  if (source === "espresso-orders") return words.espresso(sequence + 1);
  if (source === "pour-over-order") return words.pourOver(sequence + 1);
  return instance;
}

function stepLabel(key: string): string {
  const tray = /^tray-(\d+)\.(.+)$/u.exec(key);
  if (tray === null) return key.replaceAll("-", " ");
  return `tray ${tray[1] ?? ""} · ${(tray[2] ?? "").replaceAll("-", " ")}`;
}

export function taskLabel(task: string): string {
  const separator = task.indexOf("/");
  if (separator < 0) return task;
  return `${instanceLabel(task.slice(0, separator))} · ${stepLabel(task.slice(separator + 1))}`;
}

/** Simulated clock time, h:mm:ss from the start of the shift. */
export function clock(microseconds: number): string {
  const total = Math.round(microseconds / 1e6);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/** The recurring financier bakery, along a back counter and a front counter. */
const FINANCIER_STATIONS: readonly FactoryStationSource[] = [
  {
    id: "station-preparation",
    label: "Preparation",
    model: "prep-table",
    x: -4.2,
    z: -1.8,
    stores: ["prep-vessels", "clean-trays", "filled-moulds"],
    primary: "filled-moulds",
    resources: ["scale"],
    locations: ["prep"],
  },
  {
    id: "station-hob",
    label: "Hob",
    model: "hob",
    x: -2.4,
    z: -1.8,
    stores: ["hob-vessel"],
    primary: "hob-vessel",
    resources: ["hob"],
    locations: ["hob"],
  },
  {
    id: "station-oven",
    label: "Oven",
    model: "oven",
    x: -0.4,
    z: -1.8,
    stores: ["oven-mould"],
    primary: "oven-mould",
    resources: ["oven"],
    locations: ["oven"],
  },
  {
    id: "station-mould-cooling",
    label: "Mould cooling",
    model: "cooling-table",
    x: 1.6,
    z: -1.8,
    stores: ["cooling-mould"],
    primary: "cooling-mould",
    resources: [],
    locations: ["cooling"],
  },
  {
    id: "station-cooling-rack",
    label: "Cooling rack",
    model: "cooling-rack",
    x: 3.6,
    z: -1.8,
    stores: ["loaded-grids", "empty-grids"],
    primary: "loaded-grids",
    resources: [],
    locations: [],
  },
  {
    id: "station-wash",
    label: "Wash",
    model: "wash-sink",
    x: -2.4,
    z: 1.8,
    stores: ["mould-sink", "sink-vessels", "clean-pan", "clean-bowl"],
    primary: "mould-sink",
    resources: ["sink"],
    locations: ["sink"],
  },
  {
    id: "station-packing",
    label: "Packing",
    model: "packing-table",
    x: 2.6,
    z: 1.8,
    stores: ["packing-grid"],
    primary: "packing-grid",
    resources: ["packing"],
    locations: ["packing"],
  },
];

/**
 * Savoury pie bakery layout connecting the marble pastry bench to the Maruzen oven.
 *
 * @public `scripts/production-simulation/verify-pastry-bench-browser.js` imports
 * this name in the browser at run time.
 */
export const PIE_STATIONS: readonly FactoryStationSource[] = [
  {
    id: "station-scale",
    label: "Pie pastry bench · Scale",
    model: "scale-station",
    x: -4.6,
    z: -2.2,
    stores: ["prep-vessels", "braise-prep", "pie-bench"],
    primary: "pie-bench",
    resources: ["scale"],
    locations: ["prep"],
  },
  {
    id: "station-mixer",
    label: "Mixer · KPL9000S",
    model: "mixer-station",
    x: -2.8,
    z: -2.2,
    stores: ["clean-bowl"],
    primary: "clean-bowl",
    resources: [],
    locations: [],
  },
  {
    id: "station-hob",
    label: "Braising hob",
    model: "dual-hob-station",
    x: 1.0,
    z: -2.2,
    stores: ["braise-hob-positions", "clean-braise-pans"],
    primary: "braise-hob-positions",
    resources: ["braise-hob"],
    locations: ["hob"],
  },
  {
    id: "station-oven",
    label: "Oven · MBCO-4ME",
    model: "oven",
    x: 3.0,
    z: -2.2,
    stores: ["oven-pie-trays", "oven-pie-tray"],
    primary: "oven-pie-trays",
    resources: ["oven"],
    locations: ["oven"],
  },
  {
    id: "station-chiller",
    label: "Chiller & pie cooling rack",
    model: "chiller-rack-station",
    x: 4.8,
    z: -2.2,
    stores: [
      "pie-cooling-rack",
      "shortcrust-fridge",
      "steak-and-pepper-filling-fridge",
      "beef-bourguignon-filling-fridge",
    ],
    primary: "pie-cooling-rack",
    resources: ["cooling-bath"],
    locations: ["cooling"],
  },
  {
    id: "station-wash",
    label: "Wash · UC-L",
    model: "dishwasher-sink-station",
    x: -3.6,
    z: 2.0,
    stores: [
      "clean-pie-trays",
      "pie-tray-wash",
      "braise-pan-wash",
      "sink-vessels",
    ],
    primary: "pie-tray-wash",
    resources: ["sink"],
    locations: ["sink"],
  },
  {
    id: "station-packing",
    label: "Packing",
    model: "packing-table",
    x: 4.2,
    z: 2.0,
    stores: ["pie-packing"],
    primary: "pie-packing",
    resources: ["packing"],
    locations: ["packing"],
  },
];

const FRUIT_PASTRY_STATIONS: readonly FactoryStationSource[] = [
  {
    id: "station-scale",
    label: "Fruit pastry bench · Scale",
    model: "scale-station",
    x: -4.6,
    z: -2.2,
    stores: ["pastry-bench"],
    primary: "pastry-bench",
    resources: ["scale"],
    locations: ["prep"],
  },
  {
    id: "station-mixer",
    label: "Mixer · KPL9000S",
    model: "mixer-station",
    x: -2.4,
    z: -2.2,
    stores: ["almond-flour"],
    primary: "almond-flour",
    resources: ["mixer"],
    locations: ["mixer"],
  },
  {
    id: "station-oven",
    label: "Oven · MBCO-4ME",
    model: "oven",
    x: 1.6,
    z: -2.2,
    stores: ["oven-pastry-trays"],
    primary: "oven-pastry-trays",
    resources: ["oven"],
    locations: ["oven"],
  },
  {
    id: "station-chiller",
    label: "Cooling rack · Pastry",
    model: "chiller-rack-station",
    x: 4.4,
    z: -2.2,
    stores: ["pastry-cooling-rack"],
    primary: "pastry-cooling-rack",
    resources: [],
    locations: ["cooling"],
  },
  {
    id: "station-wash",
    label: "Wash · UC-L",
    model: "dishwasher-sink-station",
    x: -3.6,
    z: 2.0,
    stores: ["clean-pastry-trays", "pastry-tray-wash"],
    primary: "pastry-tray-wash",
    resources: ["sink"],
    locations: ["sink"],
  },
  {
    id: "station-packing",
    label: "Packing",
    model: "packing-table",
    x: 4.2,
    z: 2.0,
    stores: ["pastry-packing"],
    primary: "pastry-packing",
    resources: ["packing"],
    locations: ["packing"],
  },
];

function isFruitPastryScenario(scenario: CompiledScenario): boolean {
  return scenario.workflows.some((w) => w.id.endsWith("-pastry-batch"));
}

export function isPieScenario(scenario: CompiledScenario): boolean {
  return scenario.workflows.some(
    (w) =>
      w.id === "shortcrust" ||
      w.id.endsWith("-pies") ||
      w.id.endsWith("-filling"),
  );
}

export function factoryStationsForScenario(
  scenario: CompiledScenario,
): readonly FactoryStationSource[] | null {
  if (scenario.id === "bakery-shift") return MORNING_SHIFT_STATIONS;
  if (isPieScenario(scenario)) return PIE_STATIONS;
  if (isFruitPastryScenario(scenario)) return FRUIT_PASTRY_STATIONS;
  return null;
}

export function financierStation(
  id: string,
  scenario?: CompiledScenario,
): FactoryStationSource | null {
  const stations =
    scenario !== undefined
      ? (factoryStationsForScenario(scenario) ?? [
          ...FINANCIER_STATIONS,
          ...PIE_STATIONS,
          ...FRUIT_PASTRY_STATIONS,
          ...MORNING_SHIFT_STATIONS,
        ])
      : [
          ...MORNING_SHIFT_STATIONS,
          ...FINANCIER_STATIONS,
          ...PIE_STATIONS,
          ...FRUIT_PASTRY_STATIONS,
        ];
  for (const station of stations) if (station.id === id) return station;
  return null;
}
