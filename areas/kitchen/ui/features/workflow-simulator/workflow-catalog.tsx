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
import "./workflow-catalog.css";

/** A view that the Workflow catalog opens in the production workspace. */
export type CatalogSection =
  | "active-production"
  | "rehearsal-production"
  | "ceiling-gantry"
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

/** The kinds in the order of the catalog: the name of each filter and group. */
const KINDS: readonly Readonly<{ kind: CatalogKind; label: string }>[] = [
  { kind: "drink", label: "Drinks" },
  { kind: "bake", label: "Bakes" },
  { kind: "robot", label: "Robots" },
  { kind: "shift", label: "Shifts" },
];

type CatalogEntry = Readonly<{
  kind: CatalogKind;
  /** The picture of the row. A screen reader does not hear it. */
  icon: LucideIcon;
  /**
   * Words of the shop product that the workflow makes, best first. The row
   * shows the photo of the first product whose name holds one, or the icon.
   */
  product?: readonly string[];
  name: string;
  /** One line under the name: what the workflow does. */
  does: string;
  /** A short note at the end of the row: the main equipment. */
  kit?: string;
  /** The tag of a shift row, which tells a loop, a shift and the saved runs apart. */
  tag?: "Loop" | "Shift" | "Saved";
}>;

type CatalogEntryId = CatalogSection | "financier-morning";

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
    name: "Siphon coffee",
    does: "Brew a siphon coffee",
    kit: "Hario ECA-3-B",
  },
  "pour-over": {
    kind: "drink",
    icon: Droplets,
    product: ["pour-over", "pour over", "drip"],
    name: "Pour-over",
    does: "A robot pours a filter coffee",
    kit: "FR10 · kettle",
  },
  espresso: {
    kind: "drink",
    icon: Coffee,
    product: ["espresso"],
    name: "Espresso",
    does: "Pull an espresso for each order",
    kit: "Linea Classic S",
  },
  latte: {
    kind: "drink",
    icon: Milk,
    product: ["caffe latte", "latte"],
    name: "Caffe latte",
    does: "Steam the milk and pour a latte",
    kit: "FR10 · steam wand",
  },
  "black-sesame": {
    kind: "drink",
    icon: Blend,
    product: ["black sesame latte", "black sesame milk", "sesame latte"],
    name: "Black sesame milk",
    does: "Grind, blend and serve twelve drinks",
    kit: "WSG60 · Vitamix",
  },
  "ginger-tea": {
    kind: "drink",
    icon: Leaf,
    product: ["ginger tea", "ginger latte", "milk tea"],
    name: "Ginger tea and milk tea",
    does: "Make ginger tea and milk tea in two pans",
    kit: "FR10 · two pans",
  },
  "financier-batter": {
    kind: "bake",
    icon: CookingPot,
    product: ["hazelnut financier", "financier"],
    name: "Financier batter",
    does: "Weigh and mix the batter",
    kit: "Hob · scale · mixer",
  },
  "financier-bake": {
    kind: "bake",
    icon: Flame,
    product: ["hazelnut financier", "financier"],
    name: "Financier bake",
    does: "Fill the moulds and bake a tray",
    kit: "Matsunaga 8P",
  },
  "financier-pack": {
    kind: "bake",
    icon: Gift,
    product: ["hazelnut financier", "financier"],
    name: "Financier pack",
    does: "Cool the financiers and pack a gift box",
    kit: "Wire grid",
  },
  "pastry-bench": {
    kind: "bake",
    icon: Croissant,
    product: ["pie"],
    name: "Pie pastry",
    does: "Make shortcrust pies with a puff lid",
  },
  "rehearsal-production": {
    kind: "robot",
    icon: Bot,
    name: "Robot tray rehearsal",
    does: "A robot moves a tray from rack to rack",
  },
  "ceiling-gantry": {
    kind: "robot",
    icon: Bot,
    name: "Ceiling gantry bake",
    does: "Overhead rail cobot loads oven and cooling rack",
    kit: "FR10 · Option A1 / A2",
  },
  "spanner-oven-cobot": {
    kind: "robot",
    icon: Wrench,
    name: "Spanner-oven cobot (MBCO-4ME)",
    does: "A robot moves a tray from oven to rack",
    kit: "3 robot models",
  },
  "appliance-rehearsals": {
    kind: "robot",
    icon: Gauge,
    name: "Appliance rehearsals",
    does: "Practise doses and cup handling",
    kit: "Linea · Eagle One",
  },
  "financier-morning": {
    kind: "shift",
    icon: Sunrise,
    tag: "Shift",
    name: "Financier morning",
    does: "Batter to vitrine refill",
  },
  "active-production": {
    kind: "shift",
    icon: Repeat,
    tag: "Loop",
    name: "Financier batches with robot",
    does: "Three batches with robot handoffs",
  },
  "cafe-shift": {
    kind: "shift",
    icon: Store,
    tag: "Shift",
    name: "Café shift",
    does: "Financiers and espresso · 2 robots",
  },
  "shared-runs": {
    kind: "shift",
    icon: FolderOpen,
    tag: "Saved",
    name: "Shared production runs",
    does: "Open or compare saved runs",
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
  if (
    section === null ||
    section === "active-production" ||
    section === "rehearsal-production"
  )
    return CATALOG[rehearsal ? "rehearsal-production" : "active-production"]
      .name;
  return CATALOG[section].name;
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
  const [kind, setKind] = React.useState<CatalogKind | "all">("all");
  const headingPrefix = React.useId();
  return (
    <div className="workflow-catalog">
      <div
        className="workflow-catalog-filters"
        role="group"
        aria-label="Workflow kinds"
      >
        <CatalogFilter
          label="All"
          count={props.rows.length}
          pressed={kind === "all"}
          select={() => setKind("all")}
        />
        {KINDS.map((group) => {
          const count = rowsOfKind(props.rows, group.kind).length;
          return count === 0 ? null : (
            <CatalogFilter
              key={group.kind}
              label={group.label}
              count={count}
              pressed={kind === group.kind}
              select={() => setKind(group.kind)}
            />
          );
        })}
      </div>
      {KINDS.filter((group) => kind === "all" || group.kind === kind).map(
        (group) => {
          const rows = rowsOfKind(props.rows, group.kind);
          if (rows.length === 0) return null;
          const headingId = `${headingPrefix}-${group.kind}`;
          return (
            <section
              key={group.kind}
              className="workflow-catalog-group"
              aria-labelledby={headingId}
            >
              <h4 id={headingId}>{group.label}</h4>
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
  return (
    <button type="button" aria-pressed={props.pressed} onClick={props.select}>
      {props.label}{" "}
      <span className="workflow-catalog-count" aria-hidden="true">
        {props.count}
      </span>
      <span className="visually-hidden">
        {props.count === 1 ? "1 workflow" : `${props.count} workflows`}
      </span>
    </button>
  );
}

function CatalogRows(
  props: Readonly<{ rows: readonly CatalogRow[] }>,
): React.ReactNode {
  return (
    <ul className="workflow-catalog-rows">
      {props.rows.map((row) => {
        const entry = CATALOG[row.id];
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
                <strong>{entry.name}</strong>
                <span>{row.fact ?? entry.does}</span>
              </span>
              <CatalogPicture entry={entry} />
              {entry.tag !== undefined ? (
                <span className="workflow-catalog-tag">{entry.tag}</span>
              ) : entry.kit !== undefined ? (
                <span className="workflow-catalog-kit">{entry.kit}</span>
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
