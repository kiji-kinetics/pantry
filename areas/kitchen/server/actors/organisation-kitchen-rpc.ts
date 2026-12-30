import type { CostsSheetFailureCode } from "@kiji-kinetics/costs-sheet-crdt/protocol";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type {
  BakeBoardRecords,
  BakeRunRecord,
} from "@kiji-kinetics/kitchen-control-api";
import type { PlanFailureCode } from "@kiji-kinetics/production-plan-crdt/protocol";
import type {
  DraftChangeSet,
  DraftSnapshot,
} from "@kiji-kinetics/workflow-canvas-crdt/draft-shape";
import type { DraftProtocolFailureCode } from "@kiji-kinetics/workflow-canvas-crdt/draft-protocol";
import type { PlacedActorRpc } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import type {
  ControlSessionId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type {
  OrganisationCommandFailure,
  OrganisationPlacementConflict,
} from "@kiji-kinetics/tenancy/actors/organisation/types";
import type { BakeCommand, BakeCommandOutcome } from "../bakes/commands";
import type { BakeCommandError } from "../bakes/rules";
import type {
  CostsGoogleSheetLinkRecord,
  CostsSheetChange,
  CostsSheetChanged,
  CostsSheetDraftRead,
  CostsSheetEdit,
  CostsSheetSettleInput,
} from "./costs-sheet-draft";
import type {
  ProductionPlanChange,
  ProductionPlanChanged,
} from "./production-plan";

/** A change of a shared draft that its room refused. */
type RoomChangeFailure = Readonly<{
  code:
    | "organisation_placement_conflict"
    | "access_revoked"
    | "room_full"
    | "stored_access_ended";
}>;

/**
 * The RPC methods of the Organisation Actor that Kitchen calls: the bake
 * board and its commands, the shared costs sheet, the shared production plan
 * and the shared workflow draft. `OrganisationDO`, the class of the Worker,
 * implements this interface, and Kitchen names it, not the class. The class
 * gives the comment of each method.
 */
export interface OrganisationKitchenRpc {
  readBakeBoard(
    input: Readonly<{ organisationId: OrganisationId }>,
  ): Promise<Result<BakeBoardRecords, OrganisationPlacementConflict>>;
  readBakeRun(
    input: Readonly<{ organisationId: OrganisationId; proposalId: string }>,
  ): Promise<Result<BakeRunRecord | null, OrganisationPlacementConflict>>;
  runBakeCommand(
    input: Readonly<{ organisationId: OrganisationId; command: BakeCommand }>,
  ): Promise<
    Result<BakeCommandOutcome, OrganisationPlacementConflict | BakeCommandError>
  >;
  readCostsSheetDraft(
    input: Readonly<{ organisationId: OrganisationId }>,
  ): Promise<
    Result<
      CostsSheetDraftRead,
      OrganisationCommandFailure | Readonly<{ code: CostsSheetFailureCode }>
    >
  >;
  editCostsSheetDraft(
    input: CostsSheetEdit,
  ): Promise<
    Result<
      CostsSheetDraftRead,
      | OrganisationCommandFailure
      | Readonly<{ code: CostsSheetFailureCode }>
      | RoomChangeFailure
    >
  >;
  changeCostsSheetDraft(
    input: CostsSheetChange & Readonly<{ organisationId: OrganisationId }>,
  ): Promise<
    Result<
      CostsSheetChanged,
      OrganisationCommandFailure | Readonly<{ code: string }>
    >
  >;
  readCostsGoogleSheetLink(
    input: Readonly<{ organisationId: OrganisationId }>,
  ): Promise<
    Result<CostsGoogleSheetLinkRecord | null, OrganisationCommandFailure>
  >;
  writeCostsGoogleSheetLink(
    input: Readonly<{
      organisationId: OrganisationId;
      record: CostsGoogleSheetLinkRecord | null;
    }>,
  ): Promise<Result<null, OrganisationCommandFailure>>;
  settleCostsSheetDraft(
    input: CostsSheetSettleInput,
  ): Promise<
    Result<
      null,
      | OrganisationCommandFailure
      | Readonly<{ code: CostsSheetFailureCode }>
      | RoomChangeFailure
    >
  >;
  costsSheetChanged(
    input: Readonly<{ organisationId: OrganisationId }>,
  ): Promise<Result<null, never>>;
  readProductionPlan(
    input: Readonly<{ organisationId: OrganisationId; locationId: string }>,
  ): Promise<
    Result<
      Readonly<{
        locationId: string;
        revision: number;
        lines: readonly Readonly<{ requestId: string; quantity: string }>[];
      }>,
      OrganisationCommandFailure | Readonly<{ code: string }>
    >
  >;
  changeProductionPlan(
    input: ProductionPlanChange & Readonly<{ organisationId: OrganisationId }>,
  ): Promise<
    Result<
      ProductionPlanChanged,
      OrganisationCommandFailure | Readonly<{ code: string }>
    >
  >;
  clearProductionPlanLines(
    input: Readonly<{
      organisationId: OrganisationId;
      locationId: string;
      requestIds: readonly string[];
      userId: UserId;
      controlSessionId: ControlSessionId;
    }>,
  ): Promise<
    Result<
      null,
      | OrganisationCommandFailure
      | RoomChangeFailure
      | Readonly<{ code: PlanFailureCode }>
    >
  >;
  bakeryWorkflowApplied(workflowId: string): void;
  bakeryWorkflowDraftSnapshot(
    input: Readonly<{ organisationId: OrganisationId; workflowId: string }>,
  ): DraftSnapshot | null;
  bakeryWorkflowMergeProposal(
    input: Readonly<{
      organisationId: OrganisationId;
      workflowId: string;
      change: DraftChangeSet;
      userId: UserId;
      controlSessionId: ControlSessionId;
    }>,
  ): Promise<
    Result<
      null,
      | OrganisationCommandFailure
      | RoomChangeFailure
      | Readonly<{ code: DraftProtocolFailureCode }>
    >
  >;
}

/** The Organisation Actor as Kitchen sees it: its placement and its RPC. */
export type KitchenOrganisationActor = PlacedActorRpc & OrganisationKitchenRpc;
