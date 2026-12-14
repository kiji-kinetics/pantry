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
import type { BakeStockLevelInput } from "@kiji-kinetics/kitchen-control-api";
import { verifyKitchenPhysicsForEmbeddedHarness } from "./physics-verify-handlers";
import {
  pauseBakeRunForEmbeddedHarness,
  proposeBakeForEmbeddedHarness,
  readBakeRunForEmbeddedHarness,
  readBakesForEmbeddedHarness,
  readShopDayForEmbeddedHarness,
  readSellOutsForEmbeddedHarness,
  readBakePlanForEmbeddedHarness,
} from "./bake-handlers";
import {
  embeddedHarnessCostsTools,
  type CostsCommerce,
} from "./costs-handlers";
import {
  readRecipeWorkflowForEmbeddedHarness,
  readRecipesForEmbeddedHarness,
  saveRecipeForEmbeddedHarness,
} from "./handlers";
import {
  createSupplierForEmbeddedHarness,
  readSuppliersForEmbeddedHarness,
  setSupplierInvoiceRegistrationForEmbeddedHarness,
} from "./supplier-handlers";
import {
  editProductionPlanForEmbeddedHarness,
  readProductionPlanForEmbeddedHarness,
} from "./production-plan-handlers";
import type {
  HandBakeProposeRequest,
  KitchenToolServices,
  ShopDayCloseProposeRequest,
} from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import type { ShopDayCloseDraft } from "@kiji-kinetics/area-kitchen-contract/server/shop-day-close";
import type { OrganisationMember } from "@kiji-kinetics/tenancy/data/control-plane";
import { readBakeStockLevel } from "../../bakes/records";
import { readShopDayView } from "../../bakes/shop-day";
import { mayDecideBakes, type BakeMemberRole } from "../../bakes/rules";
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
    editProductionPlan: tool(editProductionPlanForEmbeddedHarness),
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
    readRecipes: tool(readRecipesForEmbeddedHarness),
    saveRecipe: tool(saveRecipeForEmbeddedHarness),
    ...embeddedHarnessCostsTools(
      turn.env,
      turn.storage,
      turn.execution,
      turn.lease,
      turn.assignment,
      costsCommerce,
    ),
    readSuppliers: tool(readSuppliersForEmbeddedHarness),
    createSupplier: tool(createSupplierForEmbeddedHarness),
    setSupplierInvoiceRegistration: tool(
      setSupplierInvoiceRegistrationForEmbeddedHarness,
    ),
    readRecipeWorkflow: tool(readRecipeWorkflowForEmbeddedHarness),
    proposeRecipeWorkflow: proposeRecipeWorkflowForEmbeddedHarness.bind(
      null,
      turn,
      stageConfigurationDraft,
    ),
    readBakes: tool(readBakesForEmbeddedHarness),
    readSellOuts: tool(readSellOutsForEmbeddedHarness),
    readBakePlan: tool(readBakePlanForEmbeddedHarness),
    proposeBake: tool(proposeBakeForEmbeddedHarness),
    proposeBakeStockLevel: proposeBakeStockLevelForEmbeddedHarness.bind(
      null,
      turn,
      stageConfigurationDraft,
    ),
    proposeHandBake: proposeHandBakeForEmbeddedHarness.bind(
      null,
      turn,
      stageConfigurationDraft,
    ),
    readShopDay: tool(readShopDayForEmbeddedHarness),
    proposeShopDayClose: proposeShopDayCloseForEmbeddedHarness.bind(
      null,
      turn,
      stageConfigurationDraft,
    ),
    readBakeRun: tool(readBakeRunForEmbeddedHarness),
    pauseBakeRun: tool(pauseBakeRunForEmbeddedHarness),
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
 * Plan 24: stages a bake card for the person who asked to confirm: a stock
 * level, a hand bake or the close of the day. Only a person whose role may
 * make the change on the Bakes page may ask for it. The confirmation checks
 * the role again.
 */
async function stageBakeCard(
  turn: ToolTurnContext,
  stageConfigurationDraft: StageConfigurationDraft,
  card: Readonly<{
    label: string;
    may: (role: BakeMemberRole) => boolean;
    refusal: string;
    command: (
      member: OrganisationMember,
    ) => Promise<Readonly<Record<string, unknown>>>;
  }>,
): Promise<unknown> {
  const { scope } = turn.execution;
  const member = await liveDeviceMember(
    scope.database,
    scope.organisationId,
    turn.lease,
  );
  if (member === null || !card.may(member.role))
    throw new ToolRequestError(card.refusal);
  const staging = await beginProposalStaging(turn, card.label, {
    portalChat: true,
  });
  return stageConfigurationDraft(staging, await card.command(member), {});
}

/** Plan 24 S1: a stock level that an admin or the owner confirms. */
function proposeBakeStockLevelForEmbeddedHarness(
  turn: ToolTurnContext,
  stageConfigurationDraft: StageConfigurationDraft,
  request: BakeStockLevelInput,
): Promise<unknown> {
  return stageBakeCard(turn, stageConfigurationDraft, {
    label: "bake stock level proposal",
    may: roleMayConfigure,
    refusal:
      "Only an admin or the owner sets a stock level, and the person who asked cannot. Nothing changed. Tell the person to ask an admin.",
    command: () =>
      Promise.resolve({ family: "bake_stock_level", level: request }),
  });
}

/**
 * Plan 24: the record of a hand bake that the person who asked confirms. The
 * card names the product of the stock level, not a name from the model.
 */
function proposeHandBakeForEmbeddedHarness(
  turn: ToolTurnContext,
  stageConfigurationDraft: StageConfigurationDraft,
  request: HandBakeProposeRequest,
): Promise<unknown> {
  return stageBakeCard(turn, stageConfigurationDraft, {
    label: "hand bake proposal",
    may: mayDecideBakes,
    refusal:
      "Only an operator, an admin or the owner records a bake, and the person who asked cannot. Nothing changed. Tell the person.",
    command: async () => {
      const { scope } = turn.execution;
      const level = await readBakeStockLevel(
        scope.database,
        scope.organisationId,
        request.inventoryItemId,
        Date.now(),
      );
      if (level === null)
        throw new ToolRequestError(
          "That product has no stock level. Use an inventoryItemId from bake_read levels. Nothing changed.",
        );
      return {
        family: "hand_bake",
        bake: { ...request, productName: level.productName },
      };
    },
  });
}

/**
 * Plan 110 phase 2: the close of the shop's day that the person who asked
 * confirms. The card keeps the open day that this read finds: its date, its
 * currency and the cash that the drawer should hold. A sale or a refund
 * before the confirmation refuses the card, and nothing closes.
 */
function proposeShopDayCloseForEmbeddedHarness(
  turn: ToolTurnContext,
  stageConfigurationDraft: StageConfigurationDraft,
  request: ShopDayCloseProposeRequest,
): Promise<unknown> {
  const refuse = (message: string): ToolRequestError =>
    new ToolRequestError(`${message} Nothing was staged.`);
  return stageBakeCard(turn, stageConfigurationDraft, {
    label: "shop day close proposal",
    may: mayDecideBakes,
    refusal:
      "Only an operator, an admin or the owner closes the day, and the person who asked cannot. Nothing changed. Tell the person.",
    command: async (member) => {
      const view = await readShopDayView({
        env: turn.env,
        scope: turn.execution.scope,
        actor: member.userId,
      });
      if (!view.ok) throw refuse(view.error.message);
      const day = view.value;
      if (day.state === "closed")
        throw refuse(
          "The shop closed this day already. Read it with shop_day_read and tell the person.",
        );
      if (day.state === "shop_hours_not_set")
        throw refuse(
          "The shop has no opening hours, so its day has no date. Tell the person to set the hours on the Hours & roster page first.",
        );
      if (day.state === "not_connected")
        throw refuse(
          "The shop has no commerce connection, so it has no sales to close. Tell the person to connect the shop first.",
        );
      if (day.firstClose && request.openingFloatMinor === null)
        throw refuse(
          "This is the shop's first close: ask the person for the float that the drawer started with, and give it as openingFloatMinor.",
        );
      if (!day.firstClose && request.openingFloatMinor !== null)
        throw refuse(
          "The day opens with the float that the last close left: give openingFloatMinor null.",
        );
      const close: ShopDayCloseDraft = {
        countedCashMinor: request.countedCashMinor,
        cashPaidOutMinor: request.cashPaidOutMinor,
        nextFloatMinor: request.nextFloatMinor,
        ...(request.openingFloatMinor === null
          ? {}
          : { openingFloatMinor: request.openingFloatMinor }),
        expectedBeforePaidOutMinor: day.expectedBeforePaidOutMinor,
        businessDate: day.summary.businessDate,
        currency: day.summary.currency,
      };
      return { family: "shop_day_close", close };
    },
  });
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
