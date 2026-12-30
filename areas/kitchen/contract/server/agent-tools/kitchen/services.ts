import type { WorkflowChange } from "@kiji-kinetics/bakery-workflow/changes";
import type { BakeryBrowserContext } from "@kiji-kinetics/bakery-model/bakery-context";
import type {
  BakeryFileAction,
  BakeryFloorPlanResetAction,
  BakeryPlaybackAction,
  BakeryProductionControl,
  BakeryProductionEdit,
  BakeryProductionPanel,
  BakeryRecordingAcceptanceReference,
  BakeryRehearsalEdit,
  BakeryStoreInteriorAction,
  BakerySurfaceDraftReference,
  BakerySurfaceEditOperation,
  BakerySurfaceReceiptV1,
  BakerySurfaceSelectionTarget,
  BakeryWorkcellPreparation,
  BakeryWorkspaceViewAction,
} from "@kiji-kinetics/bakery-model/bakery-surface";
import type { PageViewCommand } from "@kiji-kinetics/control-api";
import type {
  AnalyticsScenarioRunRequest,
  KitchenSimulationJobTarget,
  SellOutWindowDays,
} from "@kiji-kinetics/kitchen-control-api";
import type {
  AgentRunSaveVerification,
  AgentScenarioSaveResult,
  SavedBakeryRunQuery,
  SavedBakeryRunResult,
} from "../../saved-bakery-runs";
import type {
  WorkflowCanvasMoveTool,
  WorkflowCanvasReadTool,
} from "../../workflow-canvas";
import { defineToolFamily } from "@kiji-kinetics/agent-tools/define-tool";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import type { MarketIndicatorsSearchTool } from "../../costs-tools";
import type { PreparedEffect } from "@kiji-kinetics/agent-tools/tool-effect";
import type { CommerceToolReads } from "@kiji-kinetics/area-commerce-contract/server/tool-reads";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";

export type { HandBakeDraft } from "@kiji-kinetics/kitchen-control-api";

export type HarnessBakerySurfaceToolRequest =
  | Readonly<{ kind: "file_action"; action: BakeryFileAction }>
  | Readonly<{ kind: "inspect_scenario_save" }>
  | Readonly<{ kind: "inspect_run_save"; runKind: "rehearsal" | "production" }>
  | Readonly<{
      kind: "control_workspace_view";
      action: BakeryWorkspaceViewAction;
    }>
  | Readonly<{ kind: "stop_simulation" }>
  | Readonly<{ kind: "discard_candidate" }>
  | Readonly<{
      kind: "prepare_workcell";
      preparation: BakeryWorkcellPreparation;
    }>
  | Readonly<{ kind: "show_production_panel"; panel: BakeryProductionPanel }>
  | Readonly<{ kind: "control_baseline"; action: "pin" | "clear" }>
  | Readonly<{ kind: "control_playback"; action: BakeryPlaybackAction }>
  | Readonly<{
      kind: "prepare_layout";
      baseModelHash: string;
      xMm: number;
      yMm: number;
    }>
  | Readonly<{
      kind: "prepare_production_control";
      control: BakeryProductionControl;
    }>
  | Readonly<{ kind: "inspect_surface" }>
  | Readonly<{ kind: "read_draft" }>
  | Readonly<{
      kind: "query_tasks";
      text: string;
      limit: number;
    }>
  | Readonly<{
      kind: "set_view";
      selection: BakerySurfaceSelectionTarget;
      cursorSeconds: number;
    }>
  | Readonly<{
      kind: "prepare_edit" | "run_shift";
      baseDraft: BakerySurfaceDraftReference;
      edits: readonly BakerySurfaceEditOperation[];
    }>
  | Readonly<{
      kind: "select_item";
      selection: Exclude<BakerySurfaceSelectionTarget, { kind: "operation" }>;
    }>
  | Readonly<{ kind: "rotate_equipment"; applianceId: string }>
  | Readonly<{
      kind: "set_equipment_angle";
      applianceId: string;
      yawDegrees: number;
    }>
  | Readonly<{
      kind: "move_equipment";
      applianceId: string;
      xMm: number;
      zMm: number;
    }>
  | Readonly<{
      kind: "toggle_opening";
      openingId: string;
      open: boolean;
    }>
  | Readonly<{
      kind: "select_floor_plan";
      floorPlan: string;
    }>
  | Readonly<{
      kind: "configure_interior";
      action: BakeryStoreInteriorAction;
    }>
  | Readonly<{
      kind: "reset_floor_plan";
      action: BakeryFloorPlanResetAction;
    }>
  | Readonly<{ kind: "compare_shift"; mode: "normal" | "outage" }>
  | Readonly<{ kind: "start_production"; preset: "procedure" | "one-batch" }>
  | Readonly<{
      kind: "list_saved_runs";
      runKind: "rehearsal" | "production";
      cursor: string | null;
    }>
  | Readonly<{ kind: "prepare_run_save"; name: string }>
  | Readonly<{
      kind: "prepare_run_open";
      runKind: "rehearsal" | "production";
      id: string;
    }>
  | Readonly<{ kind: "prepare_scenario_save"; name: string; note: string }>
  | Readonly<{
      kind: "simulate_workcell";
      mode: "transfer" | "oven-cycle" | "rack-cycle";
    }>
  | Readonly<{
      kind: "accept_candidate";
      candidate: BakeryRecordingAcceptanceReference;
    }>
  | Readonly<{ kind: "edit_rehearsal"; edit: BakeryRehearsalEdit }>
  | Readonly<{ kind: "edit_production"; edit: BakeryProductionEdit }>
  | Readonly<{ kind: "preview_production" }>
  | Readonly<{ kind: "apply_production" }>;

export type HarnessBakerySurfaceToolResult = Readonly<{
  receiptId: string;
  receipt: BakerySurfaceReceiptV1;
  saveVerification: AgentRunSaveVerification;
  scenarioSaveResult: AgentScenarioSaveResult;
}>;

export class BakeryContextRequestError extends ToolRequestError {}

type HarnessBakerySurfaceExecute = (
  request: HarnessBakerySurfaceToolRequest,
  callId: string,
) => Promise<HarnessBakerySurfaceToolResult>;

export type SupplierToolRead = Readonly<{
  suppliers: readonly Readonly<{
    supplierId: string;
    name: string;
    leadTimeDays: number | null;
    contactName: string | null;
    email: string | null;
    phone: string | null;
    minimumOrderQuantity: string | null;
    minimumOrderUnit: string | null;
    purchasingNotes: string | null;
    invoiceRegistrationNumber: string | null;
  }>[];
  more: boolean;
}>;

type SupplierReadTool = () => Promise<SupplierToolRead>;

export type RecipeWorkflowReadRequest = Readonly<{ workflowId: string | null }>;

type RecipeWorkflowReadTool = (
  request: RecipeWorkflowReadRequest,
) => Promise<unknown>;

export type RecipeWorkflowProposeRequest = Readonly<{
  workflowId: string;
  baseDigest: string;
  changes: readonly WorkflowChange[];
  reason: string;
  findingIds: readonly string[];
}>;

type RecipeWorkflowProposeTool = (
  request: RecipeWorkflowProposeRequest,
  operationId: string,
) => Promise<unknown>;

export class RecipeWorkflowRequestError extends ToolRequestError {}

export type HarnessProductionPlanRead = Readonly<{
  readonly locationId: string;
}>;

export type HarnessProductionPlan = Readonly<{
  readonly locationId: string;
  readonly requests: readonly Readonly<{
    readonly requestId: string;
    readonly inventoryItemId: string;
    readonly itemName: string | null;
    readonly recipeId: string;
    readonly requestedQuantity: string;
    readonly unit: string;
    readonly neededBy: string;
    readonly plannedQuantity: string | null;
  }>[];
  readonly truncated: boolean;
}>;

type ProductionPlanReadTool = (
  request: HarnessProductionPlanRead,
) => Promise<HarnessProductionPlan>;

export type PageViewExecute = (
  command: PageViewCommand,
  callId: string,
) => Promise<unknown>;

export type BakeProposeRequest = Readonly<{
  inventoryItemId: string;
  pieces: number | null;
}>;

type BakeReadTool = () => Promise<unknown>;
export type SellOutReadRequest = Readonly<{
  days: SellOutWindowDays;
  timeZone: string;
}>;
type SellOutReadTool = (request: SellOutReadRequest) => Promise<unknown>;
type BakeProposeTool = (request: BakeProposeRequest) => Promise<unknown>;

export type BakeRunRequest = Readonly<{ proposalId: string }>;
type BakeRunReadTool = (request: BakeRunRequest) => Promise<unknown>;

export class BakeRequestError extends ToolRequestError {}

export type KitchenSchedulePreset =
  "financier" | "pie" | "ginger-milk-tea" | "latte" | "bakery-shift";

export type KitchenScheduleRunRequest = Readonly<{
  workflowId: string | null;
  preset: KitchenSchedulePreset | null;
  pieces: number | null;
  deadlineSeconds: number | null;
  horizonSeconds: number | null;
  includeNativeCell: boolean | null;
}>;

type KitchenScheduleRunTool = (
  request: KitchenScheduleRunRequest,
) => Promise<unknown>;

export class KitchenScheduleRequestError extends ToolRequestError {}

export type KitchenProductWorkflowsReadRequest = Readonly<{
  locationId: string | null;
}>;

export type KitchenScenarioFromAnalyticsRequest = AnalyticsScenarioRunRequest;

export type KitchenFloorLayoutReadRequest = Readonly<{
  locationId: string | null;
  layoutId: string | null;
}>;

export type KitchenScenarioSweepToolRequest = Readonly<{
  scenarioId: string;
  variants: readonly Readonly<Record<string, unknown>>[];
}>;

export type KitchenPhysicsVerifyRequest =
  | Readonly<{ action: "submit"; target: KitchenSimulationJobTarget }>
  | Readonly<{ action: "status"; jobId: string }>
  | Readonly<{ action: "cancel"; jobId: string }>;

type KitchenPhysicsVerifyTool = (
  request: KitchenPhysicsVerifyRequest,
) => Promise<PreparedEffect>;

export class KitchenPhysicsRequestError extends ToolRequestError {}

type KitchenProductWorkflowsReadTool = (
  request: KitchenProductWorkflowsReadRequest,
) => Promise<unknown>;

type KitchenScenarioFromAnalyticsTool = (
  request: KitchenScenarioFromAnalyticsRequest,
) => Promise<unknown>;

type KitchenFloorLayoutReadTool = (
  request: KitchenFloorLayoutReadRequest,
) => Promise<unknown>;

type KitchenScenarioSweepTool = (
  request: KitchenScenarioSweepToolRequest,
) => Promise<unknown>;

export class KitchenScenarioRequestError extends ToolRequestError {}

export type KitchenToolServices = {
  readonly readSavedBakeryRun: (
    query: SavedBakeryRunQuery,
  ) => Promise<SavedBakeryRunResult>;
  readonly executeBakerySurface: HarnessBakerySurfaceExecute;
  readonly executePageViewCommand?: PageViewExecute;
  readonly searchMarketIndicators?: MarketIndicatorsSearchTool;
  readonly readSuppliers: SupplierReadTool;
  readonly readRecipeWorkflow: RecipeWorkflowReadTool;
  readonly proposeRecipeWorkflow: RecipeWorkflowProposeTool;
  readonly readProductionPlan?: ProductionPlanReadTool;
  readonly readWorkflowCanvas: WorkflowCanvasReadTool;
  readonly moveWorkflowCanvasObject: WorkflowCanvasMoveTool;
  readonly readBakes: BakeReadTool;
  readonly readSellOuts: SellOutReadTool;
  readonly proposeBake: BakeProposeTool;
  readonly readBakeRun: BakeRunReadTool;
  readonly runKitchenSchedule?: KitchenScheduleRunTool;
  readonly readKitchenProductWorkflows?: KitchenProductWorkflowsReadTool;
  readonly runKitchenScenarioFromAnalytics?: KitchenScenarioFromAnalyticsTool;
  readonly readKitchenFloorLayout?: KitchenFloorLayoutReadTool;
  readonly sweepKitchenScenario?: KitchenScenarioSweepTool;
  readonly verifyKitchenPhysics?: KitchenPhysicsVerifyTool;
};

export const defineKitchenTool =
  defineToolFamily<KitchenToolServices>()("kitchen");

export interface KitchenToolContext extends SessionToolContext {
  readonly commerce: CommerceToolReads;
  readonly browserContext: BakeryBrowserContext;
}
