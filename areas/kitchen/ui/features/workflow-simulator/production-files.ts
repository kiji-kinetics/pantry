import type { Settings } from "@kiji-kinetics/bakery-model/bakery";
import {
  exportPhysicsRequest,
  parsePhysicsRequest,
} from "@kiji-kinetics/bakery-model/bakery-physics";
import type { CompiledProcedure } from "@kiji-kinetics/bakery-model/bakery-procedure";
import { isRecord } from "@kiji-kinetics/std";
import type { ProductionSession } from "./production-session.ts";
import type { ResultReview } from "./production-review.ts";
import {
  acceptProductionRecording,
  editRehearsalWorkcells,
  exportProductionWorkcells,
  exportRehearsalWorkcells,
  parseProductionWorkcells,
  successorSkills,
  type RehearsalTray,
} from "@kiji-kinetics/production-simulation/recipes/bakery/production-workcells";
import { prepareWorkspaceRunReview } from "./workspace-run-review.ts";
import { productionDraftSource } from "./production-draft.ts";
import { openRehearsalDocument } from "@kiji-kinetics/production-simulation/simulator/rehearsal-conversion";
import { rehearsalSettings } from "@kiji-kinetics/production-simulation/simulator/rehearsal-presets";
import { parseNativeContinuation } from "@kiji-kinetics/production-simulation/recipes/bakery/native-continuation";
import { compileWorkcellInput } from "@kiji-kinetics/production-simulation/recipes/bakery/workcell-input";
import { parseRehearsalFile } from "@kiji-kinetics/production-simulation/simulator/rehearsal-file";
import { MAX_EXPERIMENT_BYTES } from "@kiji-kinetics/production-simulation/recipes/bakery/workcell-experiment";
import { verifyProductionSource } from "./workspace-runs-api.ts";
import type { ProductionScenarioRead } from "./production-scenario-api.ts";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { PRODUCTION_TEXT } from "./production-messages";

type ProductionFileWorkspace =
  | Readonly<{ kind: "local" }>
  | Readonly<{
      kind: "connected";
      organisationId: string;
      readDefinition(
        organisationId: string,
        id: string,
      ): Promise<ProductionScenarioRead>;
    }>;

export async function prepareProductionFile(
  session: ProductionSession,
  settings: Settings,
  text: string,
  workspace: ProductionFileWorkspace,
  rackCase: "nominal" | "slip",
): Promise<ResultReview> {
  if (session.data.kind !== "ready") throw new Error(fileText().prepareFirst);
  if (new TextEncoder().encode(text).length > MAX_EXPERIMENT_BYTES)
    throw new Error(PRODUCTION_TEXT[portalLanguage()].fileTooLarge);
  const raw: unknown = JSON.parse(text);
  const kind = isRecord(raw) ? (raw.kind ?? null) : null;
  const from = session.data;
  const plan = from.plan;
  const rehearsal = session.procedure === "rehearsal";
  if (
    (kind === "bakery-rehearsal-run" && !rehearsal) ||
    (kind === "bakery-production-workcells" && rehearsal)
  )
    throw new Error(
      rehearsal ? fileText().productionRuns : fileText().rehearsalRuns,
    );
  let imported;
  let procedure: CompiledProcedure | null = null;
  let notes: readonly string[] = [];
  let readOnly: readonly string[] = [];
  if (
    rehearsal &&
    (kind === "bakery-rehearsal-run" ||
      kind === "bakery-orchestration-run" ||
      kind === "bakery-workcell-experiment")
  ) {
    const opened = await openRehearsalDocument(
      text,
      rehearsalSettings(settings),
    );
    if (opened.kind === "rejected") throw new Error(opened.message);
    imported = opened.conversion.plan;
    notes = opened.conversion.notes;
    readOnly = opened.conversion.readOnly;
  } else if (kind === "bakery-production-workcells") {
    const opened = await parseProductionWorkcells(text);
    if (opened.kind === "rejected") throw new Error(opened.message);
    imported = opened.plan;
    if (imported.source.kind === "shared") {
      if (workspace.kind !== "connected")
        throw new Error(fileText().sharedFile);
      procedure = await verifyProductionSource(
        imported,
        workspace.organisationId,
        workspace.readDefinition,
      );
    }
  } else if (rehearsal && kind === null) {
    if (session.readOnly.length > 0)
      throw new Error(fileText().conversionRequest);
    const request = parsePhysicsRequest(text);
    if (request.kind === "rejected") throw new Error(request.message);
    const input = compileWorkcellInput(request.request, "0", "cold-cell-1");
    if (input.kind === "invalid") throw new Error(input.message);
    const successors = successorSkills(input.input).map(
      plannedSkill.bind(null, rackCase),
    );
    const edited = await editRehearsalWorkcells(plan, {
      kind: "add",
      workerId: "human-1",
      input: input.input,
      successors,
    });
    if (edited.kind === "rejected") throw new Error(edited.message);
    imported = edited.plan;
  } else {
    if (session.operationId === null)
      throw new Error(fileText().chooseOperation);
    const handoff =
      rehearsal &&
      (kind === "bakery-physics-handoff" ||
        kind === "bakery-native-rack-handoff")
        ? parseNativeContinuation(text)
        : null;
    const parsed =
      handoff === null
        ? parseRehearsalFile(text)
        : { kind: "recording" as const, recording: handoff.predecessor };
    if (parsed.kind !== "recording")
      throw new Error(
        parsed.kind === "rejected"
          ? parsed.message
          : fileText().chooseRecording,
      );
    const match = acceptProductionRecording(
      plan,
      plan.fingerprint,
      session.operationId,
      parsed.recording,
      handoff,
    );
    if (match.kind === "rejected") throw new Error(match.message);
    return {
      kind: "recording",
      operationId: session.operationId,
      fingerprint: plan.fingerprint,
      recording: parsed.recording,
      handoff,
    };
  }
  return {
    kind: "run",
    review: prepareWorkspaceRunReview({
      from,
      draft: productionDraftSource(session),
      preview: session.preview,
      name: session.draftName,
      note: session.draftNote,
      presentation: session.presentation,
      plan: imported,
      procedure,
      notes,
      readOnly,
      savedRun: null,
    }),
  };
}

function plannedSkill(
  rackCase: "nominal" | "slip",
  kind: ReturnType<typeof successorSkills>[number],
): RehearsalTray["successors"][number] {
  return {
    skill: kind === "rack" ? { kind: "rack", rackCase } : { kind: "unload" },
    earliestStartSeconds: 0,
  };
}

export type BakeryExportKind = "run" | "request" | "recording" | "handoff";
const FILE_TEXT = defineMessages({
  en: {
    prepareFirst: "Prepare a run before importing a file.",
    productionRuns: "Open production runs from Multi-batch + robot.",
    rehearsalRuns: "Open rehearsal runs from Multi-tray rehearsal.",
    sharedFile:
      "Open this shared production file in its workspace to verify its scenario.",
    conversionRequest:
      "Start a new rehearsal from this conversion before adding a request.",
    chooseOperation: "Choose a native operation first.",
    chooseRecording: "Choose a native recording for this operation.",
    prepareExport: "Prepare a run before exporting.",
    conversionSave:
      "Start a new rehearsal from this conversion before saving it in the current format.",
    noFile: "The selected operation has no accepted file of that kind.",
  },
  ja: {
    prepareFirst: "ファイルを読み込む前に、実行を準備してください。",
    productionRuns: "製造の実行は「複数バッチ + ロボット」から開きます。",
    rehearsalRuns: "リハーサルの実行は「複数天板のリハーサル」から開きます。",
    sharedFile:
      "シナリオを確かめるには、この共有の製造ファイルをそのワークスペースで開いてください。",
    conversionRequest:
      "リクエストを追加する前に、この変換から新しいリハーサルを始めてください。",
    chooseOperation: "まずネイティブ操作を選んでください。",
    chooseRecording: "この操作のネイティブの記録を選んでください。",
    prepareExport: "書き出す前に、実行を準備してください。",
    conversionSave:
      "現在の形式で保存する前に、この変換から新しいリハーサルを始めてください。",
    noFile: "選んだ操作には、その種類の受け入れたファイルがありません。",
  },
});

function fileText(): (typeof FILE_TEXT)["en"] {
  return FILE_TEXT[portalLanguage()];
}

export type BakeryExportFile = Readonly<{ name: string; text: string }>;

export function exportProductionFile(
  session: ProductionSession,
  kind: BakeryExportKind,
): BakeryExportFile {
  if (session.data.kind !== "ready") throw new Error(fileText().prepareExport);
  const plan = session.data.plan;
  if (kind === "run") {
    if (session.readOnly.length > 0) throw new Error(fileText().conversionSave);
    return plan.procedure === "rehearsal"
      ? {
          name: "bakery-rehearsal-run.json",
          text: exportRehearsalWorkcells(plan),
        }
      : {
          name: "bakery-production-workcells.json",
          text: exportProductionWorkcells(plan),
        };
  }
  const operation = plan.operations.find(
    operationWithId.bind(null, session.operationId),
  );
  if (operation === undefined) throw new Error(fileText().chooseOperation);
  const prefix = operation.id.replaceAll(":", "-");
  if (kind === "request")
    return {
      name: `${prefix}-request.json`,
      text: exportPhysicsRequest(operation.attempt.input.request),
    };
  if (kind === "handoff" && operation.start.kind === "continuation")
    return {
      name: `${prefix}-handoff.json`,
      text: operation.start.handoff.file,
    };
  if (
    kind === "recording" &&
    (operation.attempt.kind === "completed" ||
      operation.attempt.kind === "recovery-required")
  )
    return {
      name: `${prefix}-recording.json`,
      text: JSON.stringify(operation.attempt.recording, null, 2),
    };
  throw new Error(fileText().noFile);
}

function operationWithId(
  id: string | null,
  operation: { id: string },
): boolean {
  return operation.id === id;
}
