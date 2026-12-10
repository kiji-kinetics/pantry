import React from "react";
import type { Settings } from "@kiji-kinetics/bakery-model/bakery";
import type { CompiledProcedure } from "@kiji-kinetics/bakery-model/bakery-procedure";
import type { OvenRunSource } from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { BakeryShiftAuthor } from "../production-run/bakery-shift-author";
import { BlackSesameCobotRecipeAuthor } from "../production-run/black-sesame/black-sesame-cobot-recipe-author";
import { BlackSesameRecipeAuthor } from "../production-run/black-sesame-recipe-author";
import { CafeShiftRecipeAuthor } from "../production-run/cafe-shift/cafe-shift-recipe-author";
import { ColdCellRouteAuthor } from "../production-run/cold-cell-route-author";
import { FinancierBakeRecipeAuthor } from "../production-run/financier-bake/financier-bake-recipe-author";
import { FinancierBatterRecipeAuthor } from "../production-run/financier-batter/financier-batter-recipe-author";
import { FinancierPackRecipeAuthor } from "../production-run/financier-pack/financier-pack-recipe-author";
import { GantryRecipeAuthor } from "../production-run/gantry/gantry-recipe-author";
import { LooseTinRecipeAuthor } from "../production-run/loose-tin/loose-tin-recipe-author";
import { TwoArmRecipeAuthor } from "../production-run/two-arm/two-arm-recipe-author";
import { GingerMilkTeaRecipeAuthor } from "../production-run/ginger-milk-tea-recipe-author";
import { GingerTeaCobotRecipeAuthor } from "../production-run/ginger-tea/ginger-tea-cobot-recipe-author";
import { LatteRecipeAuthor } from "../production-run/latte/latte-recipe-author";
import type { FactoryResult } from "../production-run/factory-comparison";
import { EspressoRecipeAuthor } from "../production-run/linea/espresso-recipe-author";
import { FruitPastryRecipeAuthor } from "../production-run/fruit-pastry-recipe-author";
import { PastryBenchRecipeAuthor } from "../production-run/pastry-bench/pastry-bench-recipe-author";
import { PourOverRecipeAuthor } from "../production-run/pour-over/pour-over-recipe-author";
import { TeaLatteRecipeAuthor } from "../production-run/tea-latte-recipe-author";
import { RecipeSetupForms } from "../production-run/shared/recipe-form";
import type { SpannerLaunchRequest } from "../production-run/spanner-oven-cobot";
import { SpannerOvenCobotAuthor } from "../production-run/spanner-oven-cobot-author";
import type { StationEquipmentPreview } from "./bakery-assets";
import type {
  SimulatorConnection,
  WorkspaceRunSaveStatus,
} from "./simulator-state";
import type { CatalogSection, PreparedRecipe } from "./recipe-views";
import {
  WorkspaceRunsPanel,
  type WorkspaceRunSaveChanged,
} from "./workspace-runs-panel";

const MESSAGES = defineMessages({
  en: {
    cafeRehearsals: "Café appliance rehearsals",
    lineaHeading: "Linea Classic S · two groups",
    lineaNote:
      "Rehearse doses, cup handling and recovery with the shared Rust/MuJoCo runner. Physical values remain uncalibrated.",
    openLinea: "Open Linea rehearsal",
    eagleRehearsal: "Eagle One appliance rehearsal",
    eagleHeading: "Eagle One · two groups",
    eagleNote:
      "Rehearse heating, extraction, guided portafilter handling and water-loss recovery. Save locally or to the current workspace.",
    openEagle: "Open Eagle One rehearsal",
    openFile: "Open recipe, oven route or saved production run",
    openFileHint: "Import a .json definition or recorded run file",
    scheduleAndPhysics: "Schedule & MuJoCo physics",
    workcellPhysics: "3D workcell · MuJoCo physics",
  },
  ja: {
    cafeRehearsals: "カフェ機器のリハーサル",
    lineaHeading: "Linea Classic S · 2グループ",
    lineaNote:
      "共有の Rust/MuJoCo ランナーで、粉量、カップの扱い、復旧をリハーサルします。物理値は未校正です。",
    openLinea: "Linea のリハーサルを開く",
    eagleRehearsal: "Eagle One のリハーサル",
    eagleHeading: "Eagle One · 2グループ",
    eagleNote:
      "加熱、抽出、ガイド付きのポルタフィルター操作、水の損失からの復旧をリハーサルします。この端末か現在のワークスペースに保存します。",
    openEagle: "Eagle One のリハーサルを開く",
    openFile: "レシピ、オーブンのルート、保存した製造の実行を開く",
    openFileHint: ".json の定義か、記録した実行のファイルを読み込みます",
    scheduleAndPhysics: "スケジュールと MuJoCo 物理",
    workcellPhysics: "3D ワークセル · MuJoCo 物理",
  },
});

/** The link of a production workspace to the floor that opened it. */
export type FloorRecipes = Readonly<{
  /** The results that a person keeps to compare, across recipe views. */
  comparisons: readonly FactoryResult[];
  captureComparison(result: FactoryResult): void;
  clearComparisons(): void;
  /** A row of the workspace's Recipes list that the floor opens. */
  open(
    id: "financier-morning" | "rehearsal-production" | "active-production",
  ): void;
}>;

type SetupProps = Readonly<{
  section: CatalogSection;
  connection: SimulatorConnection;
  /** The floor's settings and procedure, for the oven and cobot rehearsal. */
  settings: Settings;
  procedure: CompiledProcedure | null;
  persistentSaveStatus: WorkspaceRunSaveStatus;
  saveChanged: WorkspaceRunSaveChanged;
  prepared(recipe: PreparedRecipe): void;
  runSpanner(launch: SpannerLaunchRequest): void;
  openSharedRun(id: string): Promise<void>;
  previewEquipment?: (preview: StationEquipmentPreview) => void;
}>;

/**
 * The setup of one catalog entry: its forms, its links or its saved runs. The
 * Recipes panel of the floor and the Workflow panel of a production show the
 * same setup. A production itself has no setup here.
 */
export function RecipeSetup(props: SetupProps): React.ReactNode {
  return (
    <RecipeSetupForms>
      <SetupOfSection {...props} />
    </RecipeSetupForms>
  );
}

function SetupOfSection(props: SetupProps): React.ReactNode {
  const text = useMessages(MESSAGES);
  const { prepared } = props;
  const oven = (value: OvenRunSource): void =>
    prepared({ kind: "oven", value });
  switch (props.section) {
    case "active-production":
    case "rehearsal-production":
      return null;
    case "ceiling-gantry":
      return <GantryRecipeAuthor prepared={oven} />;
    case "spanner-oven-cobot":
      return (
        <SpannerOvenCobotAuthor
          settings={props.settings}
          procedure={props.procedure}
          runInViewer={props.runSpanner}
          preparedOven={oven}
        />
      );
    case "two-arm-bake":
      return <TwoArmRecipeAuthor prepared={oven} />;
    case "loose-tin":
      return <LooseTinRecipeAuthor prepared={oven} />;
    case "espresso":
      return (
        <EspressoRecipeAuthor
          prepared={oven}
          previewChanged={(preview) =>
            props.previewEquipment?.({ kind: "espresso-bar", ...preview })
          }
        />
      );
    case "latte":
      return (
        <LatteRecipeAuthor
          prepared={(value) => prepared({ kind: "latte", value })}
          previewChanged={(preview) =>
            props.previewEquipment?.({ kind: "espresso-bar", ...preview })
          }
        />
      );
    case "matcha-latte":
      return (
        <TeaLatteRecipeAuthor
          key="matcha-latte"
          variety="matcha"
          prepared={oven}
        />
      );
    case "houjicha-latte":
      return (
        <TeaLatteRecipeAuthor
          key="houjicha-latte"
          variety="houjicha"
          prepared={oven}
        />
      );
    case "black-sesame":
      return (
        <div className="production-subview-stack">
          <div className="recipe-setup-group">
            <p className="recipe-setup-group-label">
              {text.scheduleAndPhysics}
            </p>
            <BlackSesameRecipeAuthor prepared={oven} />
          </div>
          <div className="recipe-setup-group">
            <p className="recipe-setup-group-label">{text.workcellPhysics}</p>
            <BlackSesameCobotRecipeAuthor
              prepared={(value) => prepared({ kind: "blackSesame", value })}
              previewChanged={(preview) =>
                props.previewEquipment?.({ kind: "stage", ...preview })
              }
            />
          </div>
        </div>
      );
    case "ginger-tea":
      return (
        <div className="production-subview-stack">
          <div className="recipe-setup-group">
            <p className="recipe-setup-group-label">
              {text.scheduleAndPhysics}
            </p>
            <GingerMilkTeaRecipeAuthor prepared={oven} />
          </div>
          <div className="recipe-setup-group">
            <p className="recipe-setup-group-label">{text.workcellPhysics}</p>
            <GingerTeaCobotRecipeAuthor
              prepared={(value) => prepared({ kind: "gingerTea", value })}
              previewChanged={(preview) =>
                props.previewEquipment?.({ kind: "stage", ...preview })
              }
            />
          </div>
        </div>
      );
    case "financier-batter":
      return (
        <FinancierBatterRecipeAuthor
          prepared={(value) => prepared({ kind: "financierBatter", value })}
          previewChanged={(preview) =>
            props.previewEquipment?.({ kind: "stage", ...preview })
          }
        />
      );
    case "financier-bake":
      return (
        <FinancierBakeRecipeAuthor
          prepared={(value) => prepared({ kind: "financierBake", value })}
          previewChanged={(preview) =>
            props.previewEquipment?.({ kind: "bake", ...preview })
          }
        />
      );
    case "financier-pack":
      return (
        <FinancierPackRecipeAuthor
          prepared={(value) => prepared({ kind: "financierPack", value })}
          previewChanged={(preview) =>
            props.previewEquipment?.({ kind: "pack", ...preview })
          }
        />
      );
    case "pastry-bench":
      return (
        <PastryBenchRecipeAuthor
          prepared={(value) => prepared({ kind: "pastryBench", value })}
        />
      );
    case "apple-pastry":
      return (
        <FruitPastryRecipeAuthor
          key="apple-pastry"
          fruit="apple"
          prepared={oven}
        />
      );
    case "pear-pastry":
      return (
        <FruitPastryRecipeAuthor
          key="pear-pastry"
          fruit="pear"
          prepared={oven}
        />
      );
    case "nectarine-pastry":
      return (
        <FruitPastryRecipeAuthor
          key="nectarine-pastry"
          fruit="nectarine"
          prepared={oven}
        />
      );
    case "cafe-shift":
      return (
        <div className="production-subview-stack">
          <div className="recipe-setup-group">
            <p className="recipe-setup-group-label">
              {text.scheduleAndPhysics}
            </p>
            <BakeryShiftAuthor prepared={oven} />
            <ColdCellRouteAuthor prepared={oven} />
          </div>
          <div className="recipe-setup-group">
            <p className="recipe-setup-group-label">{text.workcellPhysics}</p>
            <CafeShiftRecipeAuthor
              prepared={(value) => prepared({ kind: "cafeShift", value })}
              previewChanged={(preview) =>
                props.previewEquipment?.({ kind: "espresso-bar", ...preview })
              }
            />
          </div>
        </div>
      );
    case "pour-over":
      return <PourOverRecipeAuthor prepared={oven} />;
    case "appliance-rehearsals": {
      const query =
        props.connection.kind === "workspace"
          ? `?organisation=${encodeURIComponent(props.connection.organisationId)}`
          : "";
      return (
        <div className="production-subview-stack">
          <section aria-label={text.cafeRehearsals}>
            <h3>{text.lineaHeading}</h3>
            <p>{text.lineaNote}</p>
            <a
              href={`/linea-rehearsal.html${query}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {text.openLinea}
            </a>
          </section>
          <section aria-label={text.eagleRehearsal}>
            <h3>{text.eagleHeading}</h3>
            <p>{text.eagleNote}</p>
            <a
              href={`/eagle-rehearsal.html${query}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {text.openEagle}
            </a>
          </section>
        </div>
      );
    }
    case "shared-runs":
      return props.connection.kind === "workspace" ? (
        <WorkspaceRunsPanel
          connection={props.connection}
          kind="persistent-production"
          source={null}
          proposal={null}
          saveStatus={props.persistentSaveStatus}
          saveChanged={props.saveChanged}
          open={props.openSharedRun}
        />
      ) : null;
  }
}

/** The file field of the catalog: a recipe, an oven route or a saved run. */
export function RecipeFilePicker(
  props: Readonly<{
    disabled: boolean;
    onChange(event: React.ChangeEvent<HTMLInputElement>): void;
  }>,
): React.ReactNode {
  const text = useMessages(MESSAGES);
  return (
    <label className="production-file-picker">
      <span className="production-file-picker-title">{text.openFile}</span>
      <span className="production-file-picker-hint">{text.openFileHint}</span>
      <input
        type="file"
        accept=".json,application/json"
        disabled={props.disabled}
        onChange={props.onChange}
      />
    </label>
  );
}
