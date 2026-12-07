import React from "react";
import {
  Blend,
  Bot,
  Coffee,
  CookingPot,
  Croissant,
  Droplets,
  Flame,
  FolderOpen,
  Gauge,
  Gift,
  Leaf,
  Milk,
  Repeat,
  Search,
  Store,
  Sunrise,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import {
  photoByNameWords,
  usePagePhotos,
} from "@kiji-kinetics/ui/product-photos";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import type { CatalogSection } from "./recipe-views";
import "./workflow-catalog.css";

/** What a workflow is for: a drink, a bake, a robot move, or a shift. */
type CatalogKind = "drink" | "bake" | "robot" | "shift";

/** The kinds in the order of the catalog. */
const KINDS: readonly CatalogKind[] = ["drink", "bake", "robot", "shift"];

type CatalogEntry = Readonly<{
  kind: CatalogKind;
  /** The picture of the row. A screen reader does not hear it. */
  icon: LucideIcon;
  /**
   * Words of the shop product that the workflow makes, best first. The row
   * shows the photo of the first product whose name holds one, or the icon.
   */
  product?: readonly string[];
}>;

/** The text of a row. */
type EntryText = Readonly<{
  name: string;
  /** One line under the name: what the workflow does. */
  does: string;
  /** The main equipment. The search reads it; the row does not show it. */
  kit?: string;
  /** The tag of a shift row, which tells a loop, a shift and the saved runs apart. */
  tag?: string;
}>;

/** A row of the catalog: a view that it opens, or the Financier morning shift. */
export type CatalogEntryId = CatalogSection | "financier-morning";

const MESSAGES = defineMessages({
  en: {
    kinds: {
      drink: "Drinks",
      bake: "Bakes",
      robot: "Robots",
      shift: "Shifts",
    } satisfies Record<CatalogKind, string>,
    all: "All",
    search: "Search recipes",
    noMatch: "No recipe matches this search.",
    showing: "Showing",
    workflowKinds: "Workflow kinds",
    workflows: (count: number) =>
      count === 1 ? "1 workflow" : `${count} workflows`,
    entries: {
      "pour-over": {
        name: "Pour-over",
        does: "A robot pours a filter coffee",
        kit: "FR10 · kettle",
      },
      espresso: {
        name: "Espresso",
        does: "Pull an espresso for each order",
        kit: "Linea Classic S",
      },
      latte: {
        tag: "Preview",
        name: "Caffe latte",
        does: "Steam the milk and pour a latte",
        kit: "FR10 · steam wand",
      },
      "matcha-latte": {
        name: "Matcha latte",
        does: "Whisk ceremonial matcha and pour with steamed milk",
        kit: "Chasen · kettle · steam wand",
      },
      "houjicha-latte": {
        name: "Houjicha latte",
        does: "Whisk roasted green tea and pour with steamed milk",
        kit: "Chasen · kettle · steam wand",
      },
      "black-sesame": {
        name: "Black sesame milk",
        does: "Grind, blend and serve twelve drinks",
        kit: "WSG60 · Vitamix",
      },
      "ginger-tea": {
        name: "Ginger tea and milk tea",
        does: "Make ginger tea and milk tea in two pans",
        kit: "FR10 · two pans",
      },
      "financier-batter": {
        tag: "Preview",
        name: "Financier batter",
        does: "Weigh and mix the batter",
        kit: "Hob · scale · mixer",
      },
      "financier-bake": {
        tag: "Preview",
        name: "Financier bake",
        does: "Fill the moulds and bake a tray",
        kit: "Matsunaga 8P",
      },
      "financier-pack": {
        tag: "Preview",
        name: "Financier pack",
        does: "Cool the financiers and pack a gift box",
        kit: "Wire grid",
      },
      "pastry-bench": {
        name: "Pie pastry",
        does: "Make shortcrust pies with a puff lid",
      },
      "apple-pastry": {
        name: "Apple pastry",
        does: "Bake puff pastry with apple, vanilla and honey glaze",
        kit: "Bench · MBCO-4ME",
      },
      "pear-pastry": {
        name: "Pear pastry",
        does: "Bake puff pastry with pear and almond cream",
        kit: "Bench · KPL9000S · MBCO-4ME",
      },
      "nectarine-pastry": {
        name: "Nectarine pastry",
        does: "Bake puff pastry with nectarine, almond cream and glaze",
        kit: "Bench · KPL9000S · MBCO-4ME",
      },
      "rehearsal-production": {
        name: "Robot tray rehearsal",
        does: "A robot moves a tray from rack to rack",
      },
      "ceiling-gantry": {
        name: "Ceiling gantry bake",
        does: "Overhead FR10 loads and unloads the MBCO-4ME oven",
        kit: "FR10 · MBCO-4ME · Rack",
      },
      "spanner-oven-cobot": {
        name: "Spanner-oven cobot (MBCO-4ME)",
        does: "A robot moves a tray from oven to rack",
        kit: "3 robot models",
      },
      "two-arm-bake": {
        name: "Two-arm oven cell (MBCO-4ME)",
        does: "Two FR10 arms swap trays with an oven-mouth interlock",
        kit: "2× FR10 · MBCO-4ME",
      },
      "loose-tin": {
        name: "Loose-tin payload limits",
        does: "Eight free tins test sliding and tipping limits",
        kit: "FR10 · UR5e · CRX-10iA/L",
      },
      "appliance-rehearsals": {
        name: "Appliance rehearsals",
        does: "Practise doses and cup handling",
        kit: "Linea · Eagle One",
      },
      "financier-morning": {
        tag: "Shift",
        name: "Financier morning",
        does: "Batter to vitrine refill",
      },
      "active-production": {
        tag: "Loop",
        name: "Financier batches with robot",
        does: "Three batches with robot handoffs",
      },
      "cafe-shift": {
        tag: "Shift",
        name: "Café shift",
        does: "Financiers and espresso · 2 robots",
      },
      "shared-runs": {
        tag: "Saved",
        name: "Shared production runs",
        does: "Open or compare saved runs",
      },
    } satisfies Record<CatalogEntryId, EntryText> as Readonly<
      Record<CatalogEntryId, EntryText>
    >,
  },
  ja: {
    kinds: {
      drink: "ドリンク",
      bake: "焼き菓子",
      robot: "ロボット",
      shift: "シフト",
    },
    all: "すべて",
    search: "レシピを検索",
    noMatch: "この検索に合うレシピはありません。",
    showing: "表示中",
    workflowKinds: "ワークフローの種類",
    workflows: (count) => `${count}件のワークフロー`,
    entries: {
      "pour-over": {
        name: "ハンドドリップ",
        does: "ロボットがドリップコーヒーを淹れます",
        kit: "FR10 · ケトル",
      },
      espresso: {
        name: "エスプレッソ",
        does: "注文ごとにエスプレッソを抽出します",
        kit: "Linea Classic S",
      },
      latte: {
        tag: "予測",
        name: "カフェラテ",
        does: "ミルクをスチームしてラテを注ぎます",
        kit: "FR10 · スチームノズル",
      },
      "matcha-latte": {
        name: "抹茶ラテ",
        does: "抹茶を点ててスチームミルクを注ぎます",
        kit: "茶筅 · ケトル · スチームノズル",
      },
      "houjicha-latte": {
        name: "ほうじ茶ラテ",
        does: "ほうじ茶を溶いてスチームミルクを合わせます",
        kit: "茶筅 · ケトル · スチームノズル",
      },
      "black-sesame": {
        name: "黒ごまミルク",
        does: "挽いて混ぜ、12杯を提供します",
        kit: "WSG60 · Vitamix",
      },
      "ginger-tea": {
        name: "ジンジャーティーとミルクティー",
        does: "2つの鍋でジンジャーティーとミルクティーを作ります",
        kit: "FR10 · 鍋2つ",
      },
      "financier-batter": {
        tag: "予測",
        name: "フィナンシェ生地",
        does: "材料を計量して生地を混ぜます",
        kit: "IH コンロ · はかり · ミキサー",
      },
      "financier-bake": {
        tag: "予測",
        name: "フィナンシェの焼成",
        does: "型に生地を入れて天板1枚を焼きます",
        kit: "Matsunaga 8P",
      },
      "financier-pack": {
        tag: "予測",
        name: "フィナンシェの包装",
        does: "フィナンシェを冷まし、ギフトボックスに詰めます",
        kit: "冷却網",
      },
      "pastry-bench": {
        name: "パイ生地",
        does: "練りパイ生地に折りパイのふたをしたパイを作ります",
      },
      "apple-pastry": {
        name: "りんごのデニッシュ",
        does: "パイ生地にりんごとバニラをのせて焼き上げます",
        kit: "作業台 · MBCO-4ME",
      },
      "pear-pastry": {
        name: "洋梨のデニッシュ",
        does: "パイ生地に洋梨とアーモンドクリームをのせて焼きます",
        kit: "作業台 · KPL9000S · MBCO-4ME",
      },
      "nectarine-pastry": {
        name: "ネクタリンのデニッシュ",
        does: "パイ生地にネクタリンとあんずのナパージュをのせます",
        kit: "作業台 · KPL9000S · MBCO-4ME",
      },
      "rehearsal-production": {
        name: "ロボットの天板リハーサル",
        does: "ロボットが天板をラックからラックへ移します",
      },
      "ceiling-gantry": {
        name: "天井ガントリー焼成",
        does: "天井レールの FR10 が MBCO-4ME オーブンへ天板を出し入れします",
        kit: "FR10 · MBCO-4ME · ラック",
      },
      "spanner-oven-cobot": {
        name: "Spanner オーブンの協働ロボット (MBCO-4ME)",
        does: "ロボットが天板をオーブンからラックへ移します",
        kit: "ロボット3機種",
      },
      "two-arm-bake": {
        name: "2台連動オーブンセル (MBCO-4ME)",
        does: "2台の FR10 がインターロックで天板を入れ替えます",
        kit: "FR10 ×2 · MBCO-4ME",
      },
      "loose-tin": {
        name: "自由焼き型の搬送限界",
        does: "8個の自由焼き型で滑りと転倒の限界を検証します",
        kit: "FR10 · UR5e · CRX-10iA/L",
      },
      "appliance-rehearsals": {
        name: "機器のリハーサル",
        does: "抽出量とカップの扱いを練習します",
        kit: "Linea · Eagle One",
      },
      "financier-morning": {
        tag: "シフト",
        name: "フィナンシェの朝シフト",
        does: "生地づくりからショーケースの補充まで",
      },
      "active-production": {
        tag: "ループ",
        name: "ロボットとフィナンシェのバッチ",
        does: "ロボットの受け渡しがある3バッチ",
      },
      "cafe-shift": {
        tag: "シフト",
        name: "カフェのシフト",
        does: "フィナンシェとエスプレッソ · ロボット2台",
      },
      "shared-runs": {
        tag: "保存済み",
        name: "共有した製造の実行",
        does: "保存した実行を開くか比較します",
      },
    },
  },
});

/** The name of a workflow of the catalog, in a language. */
export function catalogName(id: CatalogEntryId, language: Language): string {
  return MESSAGES[language].entries[id].name;
}

/**
 * Each workflow of the catalog: its name, which the production workspace also
 * shows in its top bar, its picture and what it does. The view that a row
 * opens shows the rest of the equipment.
 */
const CATALOG: Readonly<Record<CatalogEntryId, CatalogEntry>> = {
  "pour-over": {
    kind: "drink",
    icon: Droplets,
    product: ["pour-over", "pour over", "drip"],
  },
  espresso: {
    kind: "drink",
    icon: Coffee,
    product: ["espresso"],
  },
  latte: {
    kind: "drink",
    icon: Milk,
    product: ["caffe latte", "latte"],
  },
  "matcha-latte": {
    kind: "drink",
    icon: Leaf,
    product: ["matcha latte"],
  },
  "houjicha-latte": {
    kind: "drink",
    icon: Leaf,
    product: ["houjicha latte"],
  },
  "black-sesame": {
    kind: "drink",
    icon: Blend,
    product: ["black sesame latte", "black sesame milk", "sesame latte"],
  },
  "ginger-tea": {
    kind: "drink",
    icon: Leaf,
    product: ["ginger tea", "ginger latte", "milk tea"],
  },
  "financier-batter": {
    kind: "bake",
    icon: CookingPot,
    product: ["hazelnut financier", "financier"],
  },
  "financier-bake": {
    kind: "bake",
    icon: Flame,
    product: ["hazelnut financier", "financier"],
  },
  "financier-pack": {
    kind: "bake",
    icon: Gift,
    product: ["hazelnut financier", "financier"],
  },
  "pastry-bench": {
    kind: "bake",
    icon: Croissant,
    product: ["pie"],
  },
  "apple-pastry": {
    kind: "bake",
    icon: Croissant,
    product: ["apple pastry"],
  },
  "pear-pastry": {
    kind: "bake",
    icon: Croissant,
    product: ["pear pastry"],
  },
  "nectarine-pastry": {
    kind: "bake",
    icon: Croissant,
    product: ["nectarine pastry"],
  },
  "rehearsal-production": {
    kind: "robot",
    icon: Bot,
  },
  "ceiling-gantry": {
    kind: "robot",
    icon: Bot,
  },
  "spanner-oven-cobot": {
    kind: "robot",
    icon: Wrench,
  },
  "two-arm-bake": {
    kind: "robot",
    icon: Bot,
  },
  "loose-tin": {
    kind: "robot",
    icon: Gauge,
  },
  "appliance-rehearsals": {
    kind: "robot",
    icon: Gauge,
  },
  "financier-morning": {
    kind: "shift",
    icon: Sunrise,
  },
  "active-production": {
    kind: "shift",
    icon: Repeat,
  },
  "cafe-shift": {
    kind: "shift",
    icon: Store,
  },
  "shared-runs": {
    kind: "shift",
    icon: FolderOpen,
  },
};

/** The recipe tasks of the catalog, in the order of the list. */
const RECIPE_TASKS = [
  "pour-over",
  "espresso",
  "latte",
  "matcha-latte",
  "houjicha-latte",
  "black-sesame",
  "ginger-tea",
  "financier-batter",
  "financier-bake",
  "financier-pack",
  "pastry-bench",
  "apple-pastry",
  "pear-pastry",
  "nectarine-pastry",
] as const satisfies readonly CatalogSection[];

/**
 * The top bar title of the production workspace: the name of the view that
 * its Workflow panel shows, or of the production when the panel shows the
 * batches or the catalog.
 */
export function workspaceTitle(
  section: CatalogSection | null,
  rehearsal: boolean,
): string {
  const language = portalLanguage();
  if (
    section === null ||
    section === "active-production" ||
    section === "rehearsal-production"
  )
    return catalogName(
      rehearsal ? "rehearsal-production" : "active-production",
      language,
    );
  return catalogName(section, language);
}

/** One row of the catalog: the workflow, a fact that the caller knows, and what the row opens. */
export type CatalogRow = Readonly<{
  id: CatalogEntryId;
  /** A fact from the loaded run, in place of what the workflow does. */
  fact?: string;
  open(): void;
}>;

/**
 * The rows of the Recipes list, in its order. The floor plan and the
 * production workspace show the same list: each says what a row opens, and a
 * page adds the facts that it knows.
 */
export function catalogRows(
  open: (id: CatalogEntryId) => void,
  options: Readonly<{
    workspace: boolean;
    facts?: Readonly<Partial<Record<CatalogEntryId, string>>>;
  }>,
): readonly CatalogRow[] {
  const ids: readonly CatalogEntryId[] = [
    "rehearsal-production",
    "ceiling-gantry",
    "spanner-oven-cobot",
    "two-arm-bake",
    "loose-tin",
    "appliance-rehearsals",
    ...RECIPE_TASKS,
    "financier-morning",
    "active-production",
    "cafe-shift",
    ...(options.workspace ? (["shared-runs"] as const) : []),
  ];
  return ids.map((id) => {
    const fact = options.facts?.[id];
    const row = { id, open: open.bind(null, id) };
    return fact === undefined ? row : { ...row, fact };
  });
}

/**
 * The Workflow catalog: a search field and a filter for each kind of workflow
 * with its count, which stay in view, then a group for each kind shown: its
 * name, then its rows. A row has a picture, the name and what the workflow
 * does, and a shift row has a tag. The row of the workflow on screen has the
 * "Showing" mark. The search reads the name, what the workflow does and its
 * main equipment. The Workflow panel of the floor plan and the production
 * workspace share it.
 */
export function WorkflowCatalog(
  props: Readonly<{
    rows: readonly CatalogRow[];
    /** The workflow that the page shows now. */
    current?: CatalogEntryId;
  }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const [kind, setKind] = React.useState<CatalogKind | "all">("all");
  const [query, setQuery] = React.useState("");
  const headingPrefix = React.useId();
  const found = matchingRows(props.rows, query, messages.entries);
  const groups = KINDS.filter((group) => kind === "all" || group === kind)
    .map((group) => ({ group, rows: rowsOfKind(found, group) }))
    .filter((entry) => entry.rows.length > 0);
  return (
    <div className="workflow-catalog">
      <div className="workflow-catalog-tools">
        <label className="workflow-catalog-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={query}
            placeholder={messages.search}
            aria-label={messages.search}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </label>
        <div
          className="workflow-catalog-filters"
          role="group"
          aria-label={messages.workflowKinds}
        >
          <CatalogFilter
            label={messages.all}
            count={found.length}
            pressed={kind === "all"}
            select={() => setKind("all")}
          />
          {KINDS.map((group) =>
            rowsOfKind(props.rows, group).length === 0 ? null : (
              <CatalogFilter
                key={group}
                label={messages.kinds[group]}
                count={rowsOfKind(found, group).length}
                pressed={kind === group}
                select={() => setKind(group)}
              />
            ),
          )}
        </div>
      </div>
      {groups.length === 0 ? (
        <p className="workflow-catalog-empty" role="status">
          {messages.noMatch}
        </p>
      ) : (
        groups.map(({ group, rows }) => {
          const headingId = `${headingPrefix}-${group}`;
          return (
            <section
              key={group}
              className="workflow-catalog-group"
              aria-labelledby={headingId}
            >
              <h4 id={headingId}>{messages.kinds[group]}</h4>
              <CatalogRows rows={rows} current={props.current} />
            </section>
          );
        })
      )}
    </div>
  );
}

function rowsOfKind(
  rows: readonly CatalogRow[],
  kind: CatalogKind,
): readonly CatalogRow[] {
  return rows.filter((row) => CATALOG[row.id].kind === kind);
}

/** The rows whose name, purpose or equipment holds each word of the search. */
function matchingRows(
  rows: readonly CatalogRow[],
  query: string,
  entries: Readonly<Record<CatalogEntryId, EntryText>>,
): readonly CatalogRow[] {
  const words = query.toLocaleLowerCase().split(/\s+/u).filter(Boolean);
  if (words.length === 0) return rows;
  return rows.filter((row) => {
    const text = entries[row.id];
    const haystack = [text.name, row.fact ?? text.does, text.kit, text.tag]
      .join(" ")
      .toLocaleLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

function CatalogFilter(
  props: Readonly<{
    label: string;
    count: number;
    pressed: boolean;
    select: () => void;
  }>,
): React.ReactNode {
  // A screen reader hears "Drinks 6 workflows", not "Drinks 6".
  const messages = useMessages(MESSAGES);
  return (
    <button type="button" aria-pressed={props.pressed} onClick={props.select}>
      {props.label}{" "}
      <span className="workflow-catalog-count" aria-hidden="true">
        {props.count}
      </span>
      <span className="visually-hidden">{messages.workflows(props.count)}</span>
    </button>
  );
}

function CatalogRows(
  props: Readonly<{ rows: readonly CatalogRow[]; current?: CatalogEntryId }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const entries: Readonly<Record<CatalogEntryId, EntryText>> = messages.entries;
  return (
    <ul className="workflow-catalog-rows">
      {props.rows.map((row) => {
        const entry = CATALOG[row.id];
        const text = entries[row.id];
        return (
          <li key={row.id}>
            <button
              type="button"
              className="workflow-catalog-row"
              aria-current={row.id === props.current ? "true" : undefined}
              onClick={row.open}
            >
              {/* The name comes first for a screen reader and for a journey
                  that finds the row by the start of its name. */}
              <span className="workflow-catalog-name">
                <strong>{text.name}</strong>
                <span>{row.fact ?? text.does}</span>
              </span>
              <CatalogPicture entry={entry} />
              {row.id === props.current ? (
                <span className="workflow-catalog-showing">
                  {messages.showing}
                </span>
              ) : text.tag !== undefined ? (
                <span className="workflow-catalog-tag">{text.tag}</span>
              ) : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The head of a workflow's page: its picture, its name and one line. The line
 * is the main equipment, or what the workflow does when it names none.
 */
export function CatalogHead(
  props: Readonly<{ id: CatalogEntryId }>,
): React.ReactNode {
  const entries: Readonly<Record<CatalogEntryId, EntryText>> =
    useMessages(MESSAGES).entries;
  const text = entries[props.id];
  return (
    <header className="workflow-catalog-head">
      <CatalogPicture entry={CATALOG[props.id]} />
      <div>
        <h3>{text.name}</h3>
        <p>{text.kit ?? text.does}</p>
      </div>
    </header>
  );
}

/**
 * The picture of a workflow: the photo of the shop product that the workflow
 * makes, or the icon of the workflow when the shop has no such photo or the
 * photo does not load.
 */
function CatalogPicture(
  props: Readonly<{ entry: CatalogEntry }>,
): React.ReactNode {
  const { entry } = props;
  const photos = usePagePhotos();
  const photo =
    entry.product === undefined
      ? null
      : photoByNameWords(photos, entry.product);
  const [failed, setFailed] = React.useState<string | null>(null);
  const Icon = entry.icon;
  const shown = photo !== null && failed !== photo ? photo : null;
  return (
    <span
      className="workflow-catalog-picture"
      data-kind={entry.kind}
      data-photo={shown === null ? undefined : ""}
      aria-hidden="true"
    >
      {shown === null ? (
        <Icon size={20} />
      ) : (
        <img
          src={shown}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(shown)}
        />
      )}
    </span>
  );
}
