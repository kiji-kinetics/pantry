import { floorPlanWorkspace } from "./floor-plan-workspace";
import { isRecord } from "@kiji-kinetics/std";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

export type FloorMaterialId =
  | "herringbone-oak"
  | "terrazzo-stone"
  | "porcelain-terrazzo"
  | "wide-oak"
  | "limestone-checker"
  | "quarry-terracotta"
  | "smoked-cedar";

export type WallMaterialId =
  | "white-navy"
  | "limewash-hinoki"
  | "parisian-boiserie"
  | "board-concrete"
  | "juraku-lattice";

export type FixtureFinishId = "blackened-steel" | "aged-brass" | "natural-oak";

export type LightingStyleId =
  "brass-pendants" | "atelier-track" | "washi-lanterns";

export type WallHeightMode = "cutaway" | "smart-cutaway" | "full";

export type StoreInteriorPresetId =
  | "kuramae-artisan"
  | "noix-parisien"
  | "kiyosumi-minimal"
  | "kyoto-machiya"
  | "fujii-navy";

export type StoreInteriorDesign = Readonly<{
  preset: StoreInteriorPresetId | "custom";
  floorMaterial: FloorMaterialId;
  wallMaterial: WallMaterialId;
  fixtureFinish: FixtureFinishId;
  lightingStyle: LightingStyleId;
  wallHeightMode: WallHeightMode;
  showGantry: boolean;
  showFurnishings: boolean;
}>;

export type InteriorChoice<T extends string> = Readonly<{
  id: T;
  label: string;
  detail: string;
  swatchHex: string;
}>;

export const FLOOR_MATERIAL_CHOICES: readonly InteriorChoice<FloorMaterialId>[] =
  [
    {
      id: "herringbone-oak",
      label: "Herringbone white oak",
      detail: "Warm chevron parquet in the main hall, ceramic tile in wet bay",
      swatchHex: "#c8a97e",
    },
    {
      id: "porcelain-terrazzo",
      label: "White terrazzo",
      detail: "Fine blue and porcelain chips in warm white stone",
      swatchHex: "#eeeae2",
    },
    {
      id: "terrazzo-stone",
      label: "Tokyo artisan terrazzo",
      detail: "Honed warm alabaster concrete with marble aggregate chips",
      swatchHex: "#d8d2c5",
    },
    {
      id: "wide-oak",
      label: "Natural oak planks",
      detail: "Wide, straight oak boards with a matte finish",
      swatchHex: "#cfad83",
    },
    {
      id: "limestone-checker",
      label: "Parisian limestone & cabochon",
      detail: "Honed cream stone tiles with charcoal corner cabochons",
      swatchHex: "#e2dccd",
    },
    {
      id: "quarry-terracotta",
      label: "Boulangerie quarry terracotta",
      detail: "Warm clay bakery pavers with slip-resistant grout joints",
      swatchHex: "#b97352",
    },
    {
      id: "smoked-cedar",
      label: "Smoked cedar wide plank",
      detail: "Deep roasted Japanese sugi timber boards",
      swatchHex: "#6f533d",
    },
  ];

export const WALL_MATERIAL_CHOICES: readonly InteriorChoice<WallMaterialId>[] =
  [
    {
      id: "white-navy",
      label: "White plaster and navy panels",
      detail: "Warm white walls above fluted navy panels",
      swatchHex: "#203953",
    },
    {
      id: "limewash-hinoki",
      label: "Limewash & fluted hinoki",
      detail: "Warm mineral plaster with vertical hinoki timber wainscot",
      swatchHex: "#eee6d5",
    },
    {
      id: "parisian-boiserie",
      label: "Parisian ivory boiserie",
      detail: "Molded pâtisserie wall panels with warm brass chair rail",
      swatchHex: "#f4efe4",
    },
    {
      id: "board-concrete",
      label: "Architectural concrete & oak",
      detail: "Cast concrete walls and pilasters with warm oak acoustic slats",
      swatchHex: "#c2c5be",
    },
    {
      id: "juraku-lattice",
      label: "Kyoto juraku & cedar koushi",
      detail: "Warm sand-textured earth plaster with vertical cedar lattice",
      swatchHex: "#dfd3be",
    },
  ];

export const FIXTURE_FINISH_CHOICES: readonly InteriorChoice<FixtureFinishId>[] =
  [
    {
      id: "blackened-steel",
      label: "Blackened steel & brass",
      detail:
        "Anodized dark bronze storefront mullions with brushed brass pulls",
      swatchHex: "#2e3330",
    },
    {
      id: "aged-brass",
      label: "Aged pâtisserie brass",
      detail: "Warm burnished brass frames, vitrine trim, and hardware",
      swatchHex: "#b58e4c",
    },
    {
      id: "natural-oak",
      label: "Natural hinoki & stainless",
      detail: "Timber storefront frames with satin stainless hardware",
      swatchHex: "#ba9466",
    },
  ];

export const LIGHTING_STYLE_CHOICES: readonly InteriorChoice<LightingStyleId>[] =
  [
    {
      id: "brass-pendants",
      label: "Holophane glass & brass pendants",
      detail: "Warm ribbed glass café pendants over counter and prep line",
      swatchHex: "#e3b868",
    },
    {
      id: "atelier-track",
      label: "Architectural linear & track spots",
      detail: "Suspended gallery task rails with warm 3000K spots",
      swatchHex: "#3a3f3d",
    },
    {
      id: "washi-lanterns",
      label: "Sculptural washi lanterns",
      detail: "Soft diffused Japanese paper globes with timber rings",
      swatchHex: "#f7eed6",
    },
  ];

export const WALL_HEIGHT_CHOICES: readonly InteriorChoice<WallHeightMode>[] = [
  {
    id: "smart-cutaway",
    label: "Smart doll-house cutaway",
    detail:
      "Taller rear & partition walls, low front storefront for clear orbit",
    swatchHex: "#8d9289",
  },
  {
    id: "cutaway",
    label: "Low 1.15 m cutaway",
    detail: "Uniform waist-high walls for 360° unobstructed sightlines",
    swatchHex: "#b7bdb0",
  },
  {
    id: "full",
    label: "Full 2.7 m ceiling height",
    detail: "Full architectural enclosure with suspended ceiling lights",
    swatchHex: "#5c685e",
  },
];

export const STORE_INTERIOR_PRESETS: Readonly<
  Record<
    StoreInteriorPresetId,
    Readonly<{
      id: StoreInteriorPresetId;
      label: string;
      detail: string;
      design: StoreInteriorDesign;
    }>
  >
> = {
  "fujii-navy": {
    id: "fujii-navy",
    label: "Fujii · White and navy",
    detail: "White terrazzo, navy panels and warm white plaster",
    design: {
      preset: "fujii-navy",
      floorMaterial: "porcelain-terrazzo",
      wallMaterial: "white-navy",
      fixtureFinish: "blackened-steel",
      lightingStyle: "brass-pendants",
      wallHeightMode: "smart-cutaway",
      showGantry: false,
      showFurnishings: true,
    },
  },
  "kuramae-artisan": {
    id: "kuramae-artisan",
    label: "Kuramae Artisan Pâtisserie",
    detail: "Herringbone oak, limewash & hinoki wainscot, blackened steel",
    design: {
      preset: "kuramae-artisan",
      floorMaterial: "herringbone-oak",
      wallMaterial: "limewash-hinoki",
      fixtureFinish: "blackened-steel",
      lightingStyle: "brass-pendants",
      wallHeightMode: "smart-cutaway",
      showGantry: false,
      showFurnishings: true,
    },
  },
  "noix-parisien": {
    id: "noix-parisien",
    label: "Parisian Pâtisserie · Noix",
    detail: "Limestone cabochon tile, ivory boiserie, aged brass & marble",
    design: {
      preset: "noix-parisien",
      floorMaterial: "limestone-checker",
      wallMaterial: "parisian-boiserie",
      fixtureFinish: "aged-brass",
      lightingStyle: "brass-pendants",
      wallHeightMode: "smart-cutaway",
      showGantry: false,
      showFurnishings: true,
    },
  },
  "kiyosumi-minimal": {
    id: "kiyosumi-minimal",
    label: "Kiyosumi Roastery & Concrete",
    detail: "Artisan terrazzo, board-formed concrete, linear gallery lighting",
    design: {
      preset: "kiyosumi-minimal",
      floorMaterial: "terrazzo-stone",
      wallMaterial: "board-concrete",
      fixtureFinish: "blackened-steel",
      lightingStyle: "atelier-track",
      wallHeightMode: "smart-cutaway",
      showGantry: false,
      showFurnishings: true,
    },
  },
  "kyoto-machiya": {
    id: "kyoto-machiya",
    label: "Kyoto Machiya Timber & Plaster",
    detail: "Smoked cedar planks, juraku plaster, cedar lattice & washi lamps",
    design: {
      preset: "kyoto-machiya",
      floorMaterial: "smoked-cedar",
      wallMaterial: "juraku-lattice",
      fixtureFinish: "natural-oak",
      lightingStyle: "washi-lanterns",
      wallHeightMode: "smart-cutaway",
      showGantry: false,
      showFurnishings: true,
    },
  },
};

export const STORE_INTERIOR_PRESET_ORDER: readonly StoreInteriorPresetId[] = [
  "kuramae-artisan",
  "noix-parisien",
  "kiyosumi-minimal",
  "kyoto-machiya",
  "fujii-navy",
];

const STORAGE_KEY = "pantry:bakery-interior-design:v1";

const FUJII_KEY = STORAGE_KEY + ":mukojima-fujii-102";
function designKey() {
  const plan = floorPlanWorkspace.getActivePlan();
  return plan === "asakusabashi-t101940"
    ? STORAGE_KEY
    : STORAGE_KEY + ":" + plan;
}
function loadInitialInteriorDesign(key: string): StoreInteriorDesign {
  let fallback = STORE_INTERIOR_PRESETS["kuramae-artisan"].design;
  if (key === FUJII_KEY) fallback = STORE_INTERIOR_PRESETS["fujii-navy"].design;
  if (key === STORAGE_KEY + ":nihonbashi-duke-scala") {
    fallback = {
      ...fallback,
      preset: "custom",
      floorMaterial: "wide-oak",
      lightingStyle: "atelier-track",
    };
  }
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (
      isRecord(parsed) &&
      isChoice(FLOOR_MATERIAL_CHOICES, parsed.floorMaterial) &&
      isChoice(WALL_MATERIAL_CHOICES, parsed.wallMaterial) &&
      isChoice(FIXTURE_FINISH_CHOICES, parsed.fixtureFinish) &&
      isChoice(LIGHTING_STYLE_CHOICES, parsed.lightingStyle) &&
      isChoice(WALL_HEIGHT_CHOICES, parsed.wallHeightMode) &&
      typeof parsed.showFurnishings === "boolean"
    ) {
      return {
        preset: storedPreset(parsed),
        floorMaterial: parsed.floorMaterial,
        wallMaterial: parsed.wallMaterial,
        fixtureFinish: parsed.fixtureFinish,
        lightingStyle: parsed.lightingStyle,
        wallHeightMode: parsed.wallHeightMode,
        showGantry: parsed.showGantry === true,
        showFurnishings: parsed.showFurnishings,
      };
    }
  } catch {
    // Ignore storage read errors in restricted contexts.
  }
  return fallback;
}

function storedPreset(
  value: Record<string, unknown>,
): StoreInteriorPresetId | "custom" {
  for (const id of STORE_INTERIOR_PRESET_ORDER) {
    if (value.preset !== id) continue;
    const design = STORE_INTERIOR_PRESETS[id].design;
    if (
      value.floorMaterial === design.floorMaterial &&
      value.wallMaterial === design.wallMaterial &&
      value.fixtureFinish === design.fixtureFinish &&
      value.lightingStyle === design.lightingStyle &&
      value.wallHeightMode === design.wallHeightMode &&
      value.showFurnishings === design.showFurnishings
    )
      return id;
  }
  return "custom";
}

function isChoice<T extends string>(
  choices: readonly Readonly<{ id: T }>[],
  value: unknown,
): value is T {
  for (const choice of choices) {
    if (choice.id === value) return true;
  }
  return false;
}

const designs = new Map<string, StoreInteriorDesign>();
const listeners = new Set<() => void>();

function saveAndNotify(next: StoreInteriorDesign): void {
  const key = designKey();
  designs.set(key, next);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Ignore storage write errors.
    }
  }
  for (const listener of listeners) listener();
}

export function getStoreInteriorDesign(): StoreInteriorDesign {
  const key = designKey();
  const cached = designs.get(key);
  if (cached) return cached;
  const design = loadInitialInteriorDesign(key);
  designs.set(key, design);
  return design;
}

export function applyStoreInteriorPreset(
  presetId: StoreInteriorPresetId,
): void {
  const preset = STORE_INTERIOR_PRESETS[presetId];
  saveAndNotify({
    ...preset.design,
    showGantry: getStoreInteriorDesign().showGantry,
  });
}

export function setGantryVisibility(showGantry: boolean): void {
  const design = getStoreInteriorDesign();
  if (design.showGantry !== showGantry)
    saveAndNotify({ ...design, showGantry });
}

export function updateStoreInteriorDesign(
  patch: Partial<Omit<StoreInteriorDesign, "preset">>,
): void {
  const next: StoreInteriorDesign = {
    ...getStoreInteriorDesign(),
    ...patch,
    preset: "custom",
  };
  saveAndNotify(next);
}

export function subscribeStoreInteriorDesign(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

type InteriorText = Readonly<{ label: string; detail: string }>;

/** The Japanese name and note of each interior choice and theme (Plan 101). */
const JAPANESE_INTERIOR: Readonly<Record<string, InteriorText | undefined>> = {
  "fujii-navy": {
    label: "藤井ビル・白と紺",
    detail: "白いテラゾー、紺の腰壁と温かみのある白い漆喰",
  },
  "porcelain-terrazzo": {
    label: "白いテラゾー",
    detail: "白地に青色と磁器の細かい骨材",
  },
  "white-navy": {
    label: "白い漆喰と紺の腰壁",
    detail: "温かみのある白い壁と紺の縦溝パネル",
  },
  "herringbone-oak": {
    label: "ホワイトオークのヘリンボーン",
    detail: "ホールは温かみのあるパーケット、洗い場はタイル",
  },
  "terrazzo-stone": {
    label: "東京の職人テラゾー",
    detail: "大理石の粒を混ぜた、温かいアラバスター色の研ぎ出し",
  },
  "wide-oak": {
    label: "ナチュラルオークの幅広板",
    detail: "つやを抑えた幅広のオーク材をまっすぐに張った床",
  },
  "limestone-checker": {
    label: "パリの石灰岩とカボション",
    detail: "クリーム色の石のタイルに、炭色のカボション",
  },
  "quarry-terracotta": {
    label: "ブーランジェリーのテラコッタ",
    detail: "滑りにくい目地の、温かい粘土の床タイル",
  },
  "smoked-cedar": {
    label: "燻した杉の幅広板",
    detail: "深く焼いた日本の杉の板",
  },
  "limewash-hinoki": {
    label: "石灰塗りとヒノキの腰壁",
    detail: "温かい塗り壁と、縦溝のヒノキの腰壁",
  },
  "parisian-boiserie": {
    label: "パリのアイボリーの羽目板",
    detail: "パティスリーの装飾壁と、真鍮の見切り",
  },
  "board-concrete": {
    label: "コンクリートとオーク",
    detail: "打ち放しの壁と柱に、オークの吸音ルーバー",
  },
  "juraku-lattice": {
    label: "京都の聚楽壁と杉の格子",
    detail: "砂の質感の土壁と、縦の杉格子",
  },
  "blackened-steel": {
    label: "黒皮鉄と真鍮",
    detail: "濃いブロンズの店頭サッシと、真鍮の取っ手",
  },
  "aged-brass": {
    label: "古色の真鍮",
    detail: "磨いた真鍮の枠、ショーケースの縁、金物",
  },
  "natural-oak": {
    label: "ヒノキとステンレス",
    detail: "木の店頭サッシと、つや消しステンレスの金物",
  },
  "brass-pendants": {
    label: "ガラスと真鍮のペンダント",
    detail: "カウンターと作業台の上の、リブ入りガラスのペンダント",
  },
  "atelier-track": {
    label: "ライン照明とスポット",
    detail: "吊り下げのレールに、3000K の温かいスポット",
  },
  "washi-lanterns": {
    label: "和紙のランタン",
    detail: "木の輪のついた、やわらかい和紙の照明",
  },
  "smart-cutaway": {
    label: "ドールハウス風の断面",
    detail: "奥と仕切りの壁は高く、店頭は低く、見回しやすい表示",
  },
  cutaway: {
    label: "1.15 m の低い断面",
    detail: "腰の高さの壁で、360°見渡せます",
  },
  full: {
    label: "天井まで 2.7 m",
    detail: "天井の照明まで含めた、全体の囲い",
  },
  "kuramae-artisan": {
    label: "蔵前の職人パティスリー",
    detail: "オークのヘリンボーン、石灰塗りとヒノキの腰壁、黒皮鉄",
  },
  "noix-parisien": {
    label: "パリのパティスリー · Noix",
    detail: "石灰岩のカボション、アイボリーの羽目板、古色の真鍮と大理石",
  },
  "kiyosumi-minimal": {
    label: "清澄のロースタリーとコンクリート",
    detail: "テラゾー、打ち放しコンクリート、ライン照明",
  },
  "kyoto-machiya": {
    label: "京町家の木と漆喰",
    detail: "燻した杉の床、聚楽壁、杉格子と和紙の照明",
  },
} satisfies Record<
  | FloorMaterialId
  | WallMaterialId
  | FixtureFinishId
  | LightingStyleId
  | WallHeightMode
  | StoreInteriorPresetId,
  InteriorText
>;

/** The name and note of an interior choice or theme in the Portal's language. */
export function interiorText(
  choice: Readonly<{ id: string } & InteriorText>,
): InteriorText {
  return (
    (portalLanguage() === "ja" ? JAPANESE_INTERIOR[choice.id] : undefined) ??
    choice
  );
}
