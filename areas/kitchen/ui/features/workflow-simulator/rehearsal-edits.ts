import type {
  BakeryRehearsalChange,
  BakeryRehearsalReview,
} from "@kiji-kinetics/bakery-model/bakery-surface";
import { rehearsalPreset, presetName } from "@kiji-kinetics/production-simulation/simulator/rehearsal-presets";
import {
  parsePhysicsRequest,
  workcellModelHash,
} from "@kiji-kinetics/bakery-model/bakery-physics";
import { readBundledExample } from "./bundled-example.ts";
import {
  editRehearsalWorkcells,
  type ProductionWorkcells,
  type RehearsalEdit,
} from "@kiji-kinetics/production-simulation/recipes/bakery/production-workcells";
import type { ReadExample } from "@kiji-kinetics/production-simulation/simulator/rehearsal-presets";
import { compileWorkcellInput } from "@kiji-kinetics/production-simulation/recipes/bakery/workcell-input";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { PRODUCTION_TEXT } from "./production-messages";

// Tray edits of a multi-tray rehearsal. Edit trays and chat both prepare an
// edit here from the plan in view; the workspace's rehearsalEdited action then
// commits it only while that plan is still current.

export type PreparedRehearsalEdit = Readonly<{
  from: ProductionWorkcells;
  plan: ProductionWorkcells;
  notice: string;
}>;

type RehearsalEditResult =
  | Readonly<{ kind: "ready"; edit: PreparedRehearsalEdit }>
  | Readonly<{ kind: "rejected"; message: string }>;

const EDIT_TEXT = defineMessages({
  en: {
    unchanged: "Ingredient load unchanged. Accepted results are kept.",
    add: "Loading, retrieval and racking are planned. Run in browser executes each step and carries its state forward.",
    humanTransfer:
      "Human transfer added: cell 1 rack → one-slot buffer → cell 2 source. Timing and placement are assumed; native evidence remains local to each cell.",
    ingredients: (tray: string) =>
      `Tray ${tray} ingredient load changed. Its results were cleared; run the tray again.`,
    cell: (tray: string, cell: string) =>
      `Tray ${tray} assigned to ${cell}. Its results were cleared; run the tray again.`,
    worker: (tray: string) =>
      `Tray ${tray} baker changed. Accepted results are kept.`,
    start: "Start constraint changed. Accepted results are kept.",
    prerequisites: (tray: string) =>
      `Tray ${tray} prerequisites changed. Accepted results are kept.`,
    reset: (tray: string) =>
      `Tray ${tray} results cleared. Run in browser executes it again.`,
    remove: (tray: string) => `Tray ${tray} removed with its results.`,
    faults: "Fault assumptions changed.",
    layout: (tray: string) =>
      `Rack placement applied to tray ${tray}. Its results were cleared; run it in the browser to simulate the new placement.`,
  },
  ja: {
    unchanged: "材料の積載は変わりません。受け入れた結果は残ります。",
    add: "積み込み、取り出し、ラックへの移動を予定しました。「ブラウザーで実行」は各ステップを実行し、その状態を次に引き継ぎます。",
    humanTransfer:
      "人による搬送を追加しました: セル1のラック → 1段のバッファー → セル2の元の台。時間と配置は想定です。ネイティブ結果は各セルに残ります。",
    ingredients: (tray) =>
      `天板${tray}の材料の積載を変えました。結果を消去しました。天板をもう一度実行してください。`,
    cell: (tray, cell) =>
      `天板${tray}を${cell}に割り当てました。結果を消去しました。天板をもう一度実行してください。`,
    worker: (tray) =>
      `天板${tray}の作業者を変えました。受け入れた結果は残ります。`,
    start: "開始の条件を変えました。受け入れた結果は残ります。",
    prerequisites: (tray) =>
      `天板${tray}の前提作業を変えました。受け入れた結果は残ります。`,
    reset: (tray) =>
      `天板${tray}の結果を消去しました。「ブラウザーで実行」でもう一度実行します。`,
    remove: (tray) => `天板${tray}を結果とともに削除しました。`,
    faults: "失敗の想定を変えました。",
    layout: (tray) =>
      `天板${tray}にラックの配置を適用しました。結果を消去しました。新しい配置をシミュレーションするには、ブラウザーで実行します。`,
  },
});

export async function prepareRehearsalEdit(
  from: ProductionWorkcells,
  edit: RehearsalEdit,
  notice: string = trayEditNotice(edit),
): Promise<RehearsalEditResult> {
  const result = await editRehearsalWorkcells(from, edit);
  if (result.kind === "rejected") return result;
  return {
    kind: "ready",
    edit: {
      from,
      plan: result.plan,
      notice:
        result.plan === from ? EDIT_TEXT[portalLanguage()].unchanged : notice,
    },
  };
}

function trayEditNotice(edit: RehearsalEdit): string {
  const text = EDIT_TEXT[portalLanguage()];
  switch (edit.kind) {
    case "add":
      return text.add;
    case "human-transfer":
      return text.humanTransfer;
    case "ingredients":
      return text.ingredients(edit.batchId);
    case "cell":
      return text.cell(edit.batchId, edit.cellId);
    case "worker":
      return text.worker(edit.batchId);
    case "start":
      return text.start;
    case "prerequisites":
      return text.prerequisites(edit.batchId);
    case "reset":
      return text.reset(edit.batchId);
    case "remove":
      return text.remove(edit.batchId);
    case "faults":
      return text.faults;
    case "layout":
      return text.layout(edit.batchId);
  }
}

/** A browser tray chain: loading, retrieval and racking in the combined cell. */
export async function trayChainEdit(
  rackCase: "nominal" | "slip",
  read: ReadExample = readBundledExample,
): Promise<RehearsalEdit> {
  const template = await read("rack-cycle");
  if (template.kind !== "bakery-physics-rack-sequence")
    throw new Error("The combined cell template is unavailable.");
  const identity = crypto.randomUUID();
  const request = parsePhysicsRequest(
    JSON.stringify({
      ...template.loading.request,
      runId: `rehearsal-${identity}`,
      attemptId: `attempt-${identity}`,
      // A recording keeps the model it ran on. A new request names the pinned one.
      modelHash: await workcellModelHash(
        template.loading.request.robot,
        "combined",
      ),
    }),
  );
  if (request.kind === "rejected") throw new Error(request.message);
  const input = compileWorkcellInput(request.request, "0", "cold-cell-1");
  if (input.kind === "invalid") throw new Error(input.message);
  return {
    kind: "add",
    workerId: "human-1",
    input: input.input,
    successors: [
      { skill: { kind: "unload" }, earliestStartSeconds: 0 },
      { skill: { kind: "rack", rackCase }, earliestStartSeconds: 0 },
    ],
  };
}

export type PreparedRehearsalReview = Readonly<{
  edit: PreparedRehearsalEdit;
  summary: BakeryRehearsalReview;
}>;

export async function prepareRehearsalReview(
  from: ProductionWorkcells,
  change: BakeryRehearsalChange,
): Promise<
  | Readonly<{ kind: "ready"; review: PreparedRehearsalReview }>
  | Readonly<{ kind: "rejected"; message: string }>
> {
  let prepared: RehearsalEditResult;
  switch (change.kind) {
    case "replace_preset": {
      const result = await rehearsalPreset(
        change.preset,
        from.settings,
        readBundledExample,
      );
      if (result.kind === "rejected") return result;
      prepared = {
        kind: "ready",
        edit: {
          from,
          plan: result.plan,
          notice:
            change.preset === "two-trays"
              ? PRODUCTION_TEXT[portalLanguage()].rehearsalPrepared
              : PRODUCTION_TEXT[portalLanguage()].presetOpened(
                  presetName(change.preset),
                ),
        },
      };
      break;
    }
    case "add_human_transfer":
      prepared = await prepareRehearsalEdit(from, {
        kind: "human-transfer",
        batchId: change.batchId,
      });
      break;
    case "set_ingredients":
      prepared = await prepareRehearsalEdit(from, {
        kind: "ingredients",
        batchId: change.batchId,
        ingredients: change.ingredients,
      });
      break;
    case "set_cell":
      prepared = await prepareRehearsalEdit(from, {
        kind: "cell",
        batchId: change.batchId,
        cellId: change.cellId,
      });
      break;
    case "clear_results":
      prepared = await prepareRehearsalEdit(from, {
        kind: "reset",
        batchId: change.batchId,
      });
      break;
    case "remove_tray":
      prepared = await prepareRehearsalEdit(from, {
        kind: "remove",
        batchId: change.batchId,
      });
      break;
  }
  if (prepared.kind === "rejected") return prepared;
  return {
    kind: "ready",
    review: {
      edit: prepared.edit,
      summary: {
        change,
        sourceFingerprint: from.fingerprint,
        proposedFingerprint: prepared.edit.plan.fingerprint,
        currentResults: from.operations.filter(hasAcceptedResult).length,
        proposedResults:
          prepared.edit.plan.operations.filter(hasAcceptedResult).length,
      },
    },
  };
}

function hasAcceptedResult(
  operation: ProductionWorkcells["operations"][number],
): boolean {
  return operation.attempt.kind !== "awaiting-evidence";
}
