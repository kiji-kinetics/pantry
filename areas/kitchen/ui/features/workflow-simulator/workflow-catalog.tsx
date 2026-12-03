import React from "react";
import {
  Blend,
  Bot,
  ChevronRight,
  Coffee,
  CookingPot,
  Croissant,
  Droplets,
  FlaskConical,
  Flame,
  FolderOpen,
  Gauge,
  Gift,
  Leaf,
  Milk,
  Repeat,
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
import "./workflow-catalog.css";

/** A view that the Workflow catalog opens in the production workspace. */
export type CatalogSection =
  | "active-production"
  | "rehearsal-production"
  | "spanner-oven-cobot"
  | "cafe-shift"
  | "siphon"
  | "espresso"
  | "latte"
  | "black-sesame"
  | "ginger-tea"
  | "financier-batter"
  | "financier-bake"
  | "financier-pack"
  | "pastry-bench"
  | "pour-over"
  | "appliance-rehearsals"
  | "shared-runs";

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
  /** A short note at the end of the row: the main equipment. */
  kit?: string;
  /** The tag of a shift row, which tells a loop, a shift and the saved runs apart. */
  tag?: string;
}>;

type CatalogEntryId = CatalogSection | "financier-morning";

const MESSAGES = defineMessages({
  en: {
    kinds: {
      drink: "Drinks",
      bake: "Bakes",
      robot: "Robots",
      shift: "Shifts",
    } satisfies Record<CatalogKind, string>,
    all: "All",
    workflowKinds: "Workflow kinds",
    workflows: (count: number) =>
      count === 1 ? "1 workflow" : `${count} workflows`,
    entries: {
      siphon: {
        name: "Siphon coffee",
        does: "Brew a siphon coffee",
        kit: "Hario ECA-3-B",
      },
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
        name: "Caffe latte",
        does: "Steam the milk and pour a latte",
        kit: "FR10 · steam wand",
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
        name: "Financier batter",
        does: "Weigh and mix the batter",
        kit: "Hob · scale · mixer",
      },
      "financier-bake": {
        name: "Financier bake",
        does: "Fill the moulds and bake a tray",
        kit: "Matsunaga 8P",
      },
      "financier-pack": {
        name: "Financier pack",
        does: "Cool the financiers and pack a gift box",
        kit: "Wire grid",
      },
      "pastry-bench": {
        name: "Pie pastry",
        does: "Make shortcrust pies with a puff lid",
      },
      "rehearsal-production": {
        name: "Robot tray rehearsal",
        does: "A robot moves a tray from rack to rack",
      },
      "spanner-oven-cobot": {
        name: "Spanner-oven cobot (MBCO-4ME)",
        does: "A robot moves a tray from oven to rack",
        kit: "3 robot models",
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
    workflowKinds: "ワークフローの種類",
    workflows: (count) => `${count}件のワークフロー`,
    entries: {
      siphon: {
        name: "サイフォンコーヒー",
        does: "サイフォンでコーヒーを淹れます",
        kit: "Hario ECA-3-B",
      },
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
        name: "カフェラテ",
        does: "ミルクをスチームしてラテを注ぎます",
        kit: "FR10 · スチームノズル",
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
        name: "フィナンシェ生地",
        does: "材料を計量して生地を混ぜます",
        kit: "IH コンロ · はかり · ミキサー",
      },
      "financier-bake": {
        name: "フィナンシェの焼成",
        does: "型に生地を入れて天板1枚を焼きます",
        kit: "Matsunaga 8P",
      },
      "financier-pack": {
        name: "フィナンシェの包装",
        does: "フィナンシェを冷まし、ギフトボックスに詰めます",
        kit: "冷却網",
      },
      "pastry-bench": {
        name: "パイ生地",
        does: "練りパイ生地に折りパイのふたをしたパイを作ります",
      },
      "rehearsal-production": {
        name: "ロボットの天板リハーサル",
        does: "ロボットが天板をラックからラックへ移します",
      },
      "spanner-oven-cobot": {
        name: "Spanner オーブンの協働ロボット (MBCO-4ME)",
        does: "ロボットが天板をオーブンからラックへ移します",
        kit: "ロボット3機種",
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
  siphon: {
    kind: "drink",
    icon: FlaskConical,
    product: ["siphon"],
  },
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
  "rehearsal-production": {
    kind: "robot",
    icon: Bot,
  },
  "spanner-oven-cobot": {
    kind: "robot",
    icon: Wrench,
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
export const RECIPE_TASKS = [
  "siphon",
  "pour-over",
  "espresso",
  "latte",
  "black-sesame",
  "ginger-tea",
  "financier-batter",
  "financier-bake",
  "financier-pack",
  "pastry-bench",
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
 * The Workflow catalog: a filter for each kind of workflow with its count, on
 * one row, then a group for each kind shown: its name, then a framed list of
 * rows. A row has a picture, the name, what the workflow does, and at its end
 * the main equipment or, for a shift, a tag. All shows every group. The
 * Workflow panel of the floor plan and the production workspace share it.
 */
export function WorkflowCatalog(
  props: Readonly<{ rows: readonly CatalogRow[] }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const [kind, setKind] = React.useState<CatalogKind | "all">("all");
  const headingPrefix = React.useId();
  return (
    <div className="workflow-catalog">
      <div
        className="workflow-catalog-filters"
        role="group"
        aria-label={messages.workflowKinds}
      >
        <CatalogFilter
          label={messages.all}
          count={props.rows.length}
          pressed={kind === "all"}
          select={() => setKind("all")}
        />
        {KINDS.map((group) => {
          const count = rowsOfKind(props.rows, group).length;
          return count === 0 ? null : (
            <CatalogFilter
              key={group}
              label={messages.kinds[group]}
              count={count}
              pressed={kind === group}
              select={() => setKind(group)}
            />
          );
        })}
      </div>
      {KINDS.filter((group) => kind === "all" || group === kind).map(
        (group) => {
          const rows = rowsOfKind(props.rows, group);
          if (rows.length === 0) return null;
          const headingId = `${headingPrefix}-${group}`;
          return (
            <section
              key={group}
              className="workflow-catalog-group"
              aria-labelledby={headingId}
            >
              <h4 id={headingId}>{messages.kinds[group]}</h4>
              <CatalogRows rows={rows} />
            </section>
          );
        },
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
  props: Readonly<{ rows: readonly CatalogRow[] }>,
): React.ReactNode {
  const entries = useMessages(MESSAGES).entries;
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
              onClick={row.open}
            >
              {/* The name comes first for a screen reader and for a journey
                  that finds the row by the start of its name. */}
              <span className="workflow-catalog-name">
                <strong>{text.name}</strong>
                <span>{row.fact ?? text.does}</span>
              </span>
              <CatalogPicture entry={entry} />
              {text.tag !== undefined ? (
                <span className="workflow-catalog-tag">{text.tag}</span>
              ) : text.kit !== undefined ? (
                <span className="workflow-catalog-kit">{text.kit}</span>
              ) : null}
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The picture of a row: the photo of the shop product that the workflow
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
        <Icon size={18} />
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
