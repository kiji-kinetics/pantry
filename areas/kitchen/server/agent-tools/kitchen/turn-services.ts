import { collaborationAgentLabel } from "@kiji-kinetics/collaboration/worker/collaboration-agent";
import {
  beginProposalStaging,
  type StageConfigurationDraft,
} from "@kiji-kinetics/agent/actors/session/proposal-staging";
import type { ToolTurnContext } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import { requireSessionExecution } from "@kiji-kinetics/agent/actors/session-execution-admission";
import { prepareWorkflowProposal } from "../../bakery/workflow-proposals";
import { signalBakeryWorkflowApplied } from "../../bakery/workflow-revisions";
import { roleMayConfigure } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  announceSurfaceEffect,
  executeBakerySurfaceForHarness,
  readSavedBakeryRunForHarness,
} from "../bakery/handlers";
import { withToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import { executePageViewForHarness } from "../bakery/page-view-handler";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import { liveDeviceMember } from "@kiji-kinetics/tool-handlers/agent-tools/session-support";
import { verifyKitchenPhysicsForEmbeddedHarness } from "./physics-verify-handlers";
import {
  proposeBakeForEmbeddedHarness,
  readBakeRunForEmbeddedHarness,
  readBakesForEmbeddedHarness,
  readSellOutsForEmbeddedHarness,
} from "./bake-handlers";
import {
  embeddedHarnessCostsTools,
  type CostsCommerce,
} from "./costs-handlers";
import { readRecipeWorkflowForEmbeddedHarness } from "./handlers";
import { readSuppliersForEmbeddedHarness } from "./supplier-handlers";
import {
  readProductionPlanForEmbeddedHarness,
} from "./production-plan-handlers";
import type { KitchenToolServices } from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import {
  moveWorkflowCanvasForEmbeddedHarness,
  readWorkflowCanvasForEmbeddedHarness,
} from "./workflow-canvas-handlers";
import { runKitchenScheduleForEmbeddedHarness } from "./schedule-run-handlers";
import {
  readKitchenFloorLayoutForEmbeddedHarness,
  readKitchenProductWorkflowsForEmbeddedHarness,
  runKitchenScenarioFromAnalyticsForEmbeddedHarness,
  saveKitchenScenarioForEmbeddedHarness,
  setKitchenFloorLayoutForEmbeddedHarness,
  deleteKitchenFloorLayoutForEmbeddedHarness,
  setKitchenProductWorkflowForEmbeddedHarness,
  sweepKitchenScenarioForEmbeddedHarness,
} from "./scenario-handlers";

type RecipeWorkflowProposalRequest = Parameters<
  KitchenToolServices["proposeRecipeWorkflow"]
>[0];

/**
 * Runs the view commands of each page (Plan 87): Costs & margins, the Pastry
 * Bench and Café › Register.
 */
export function pageViewCommandExecutor(turn: ToolTurnContext) {
  return executePageViewForHarness.bind(null, {
    db: turn.execution.scope.database,
    accountAccess: turn.execution.scope.accountAccess,
    storage: turn.storage,
    organisationId: turn.organisationId,
    sessionId: turn.sessionId,
    requestId: turn.requestId,
    lease: turn.lease,
    browserContext: turn.browserContext,
    agentLabel: collaborationAgentLabel.bind(
      null,
      turn.execution.scope,
      turn.assignment,
    ),
    announceEffect: announceSurfaceEffect.bind(
      null,
      turn.execution.scope,
      turn.lease.requestAuthority,
    ),
  });
}

/** What Kitchen gives to one turn: the services of the Kitchen tools. */
export function kitchenToolServices(
  turn: ToolTurnContext,
  stageConfigurationDraft: StageConfigurationDraft,
  executePageViewCommand: ReturnType<typeof pageViewCommandExecutor>,
  costsCommerce: CostsCommerce,
): KitchenToolServices {
  const tool = withToolContext({ ...turn, commerce: costsCommerce });
  return {
    readProductionPlan: tool(readProductionPlanForEmbeddedHarness),
    readWorkflowCanvas: tool(readWorkflowCanvasForEmbeddedHarness),
    moveWorkflowCanvasObject: tool(moveWorkflowCanvasForEmbeddedHarness),
    readSavedBakeryRun: readSavedBakeryRunForHarness.bind(
      null,
      turn.requestId,
      turn.env,
      turn.storage,
      turn.execution,
      turn.lease,
      turn.browserContext,
    ),
    executeBakerySurface: executeBakerySurfaceForHarness.bind(null, {
      db: turn.execution.scope.database,
      accountAccess: turn.execution.scope.accountAccess,
      archive: turn.env.ARCHIVE,
      storage: turn.storage,
      organisationId: turn.organisationId,
      sessionId: turn.sessionId,
      requestId: turn.requestId,
      lease: turn.lease,
      browserContext: turn.browserContext,
      announceEffect: announceSurfaceEffect.bind(
        null,
        turn.execution.scope,
        turn.lease.requestAuthority,
      ),
      surfaceReadiness: { kind: "unprepared" },
    }),
    executePageViewCommand,
    ...embeddedHarnessCostsTools(
      turn.env,
      turn.storage,
      turn.execution,
      turn.lease,
      turn.assignment,
      costsCommerce,
    ),
    readSuppliers: tool(readSuppliersForEmbeddedHarness),
    readRecipeWorkflow: tool(readRecipeWorkflowForEmbeddedHarness),
    proposeRecipeWorkflow: proposeRecipeWorkflowForEmbeddedHarness.bind(
      null,
      turn,
      stageConfigurationDraft,
    ),
    readBakes: tool(readBakesForEmbeddedHarness),
    readSellOuts: tool(readSellOutsForEmbeddedHarness),
    proposeBake: tool(proposeBakeForEmbeddedHarness),
    readBakeRun: tool(readBakeRunForEmbeddedHarness),
    runKitchenSchedule: tool(runKitchenScheduleForEmbeddedHarness),
    readKitchenProductWorkflows: tool(
      readKitchenProductWorkflowsForEmbeddedHarness,
    ),
    setKitchenProductWorkflow: tool(
      setKitchenProductWorkflowForEmbeddedHarness,
    ),
    runKitchenScenarioFromAnalytics: tool(
      runKitchenScenarioFromAnalyticsForEmbeddedHarness,
    ),
    readKitchenFloorLayout: tool(readKitchenFloorLayoutForEmbeddedHarness),
    setKitchenFloorLayout: tool(setKitchenFloorLayoutForEmbeddedHarness),
    deleteKitchenFloorLayout: tool(deleteKitchenFloorLayoutForEmbeddedHarness),
    saveKitchenScenario: tool(saveKitchenScenarioForEmbeddedHarness),
    sweepKitchenScenario: tool(sweepKitchenScenarioForEmbeddedHarness),
    verifyKitchenPhysics: tool(verifyKitchenPhysicsForEmbeddedHarness),
  };
}

/**
 * Plan 84: stores a proposed change to a recipe, for the person who asked to approve.
 * The result must pass the engine's admission. The words come from this chat, which
 * is private, so nobody else reads the proposal until that person approves it.
 */
async function proposeRecipeWorkflowForEmbeddedHarness(
  turn: ToolTurnContext,
  stageConfigurationDraft: StageConfigurationDraft,
  request: RecipeWorkflowProposalRequest,
  operationId: string,
): Promise<unknown> {
  const { scope } = turn.execution;
  const { lease } = turn;
  const refuse = (message: string): ToolRequestError =>
    new ToolRequestError(`${message} Nothing was stored.`);
  if (lease.requestAuthority.kind !== "control")
    throw refuse("A person proposes a recipe change from the Portal chat.");
  const member = await liveDeviceMember(
    scope.database,
    scope.organisationId,
    lease,
  );
  if (member === null || !roleMayConfigure(member.role))
    throw refuse(
      "Only an owner or administrator approves a recipe change, and this person cannot. Tell the person to ask one of them.",
    );
  const staging = await beginProposalStaging(turn, "recipe workflow proposal", {
    portalChat: true,
  });
  const prepared = await prepareWorkflowProposal(turn.env, scope, {
    ...request,
    sessionId: String(lease.session.sessionId),
    turnId: String(lease.turn.turnId),
    operationId,
  });
  await requireSessionExecution(turn.execution, lease);
  if (prepared.kind === "refused") throw refuse(prepared.message);
  const staged = await stageConfigurationDraft(
    staging,
    { family: "workflow_change", change: prepared.command },
    {
      approval:
        "The words of this chat are private, so only the person who asked sees this proposal. They approve it on the card in this chat or on the recipe's Workflow page, which runs the comparison.",
    },
  );
  // An open page reads the proposal. A lost signal waits for the next read.
  await signalBakeryWorkflowApplied(
    turn.env,
    scope.organisationId,
    request.workflowId,
  );
  return staged;
}
