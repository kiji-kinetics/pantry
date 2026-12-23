import type { BakeryWorkflowDocument } from "@kiji-kinetics/bakery-workflow";
import {
  draftSeed,
  stepExecutorKind,
  stepSeconds,
  stepWorkers,
} from "@kiji-kinetics/bakery-workflow/draft";
import { listOpenWorkflowProposals } from "@kiji-kinetics/area-organisation-contract/server/operator-drafts";
import {
  listAppliedWorkflows,
  readCurrentWorkflow,
  readWorkflowFindings,
} from "../../bakery/workflow-revisions";
import {
  RecipeWorkflowRequestError,
  type RecipeWorkflowReadRequest,
  type RecipeSaveRequest,
  type RecipeToolRead,
} from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import type { StaffPageToolReceipt } from "@kiji-kinetics/agent-tools/catalog/types";
import { requireSessionExecution } from "@kiji-kinetics/agent/actors/session-execution-admission";
import {
  recipeCollectionOf,
  saveRecipeDraft,
  type RecipeSaveResult,
} from "../../recipe-commands";
import { recipeRevisionsSaved } from "../../actors/recipe-sheet-rooms";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { assertNever } from "@kiji-kinetics/std";
import {
  stepDone,
  stepRefused,
  untrustedDeviceText,
  type ToolEffect,
} from "@kiji-kinetics/tool-handlers/agent-tools/session-support";
import type { KitchenToolContext } from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import { readMemberRecord } from "@kiji-kinetics/tool-handlers/agent-tools/member-record-read";

function stepFacts(document: BakeryWorkflowDocument) {
  const steps = [];
  const arrows = [];
  const seed = draftSeed(document);
  for (const node of seed.nodes) {
    steps.push({
      workflow: node.workflow,
      key: node.key,
      label: untrustedDeviceText(node.label),
      kind: stepExecutorKind(node.body),
      seconds: stepSeconds(node.body),
      workers: stepWorkers(node.body),
    });
  }
  for (const edge of seed.edges) {
    arrows.push({
      workflow: edge.workflow,
      from: edge.from,
      to: edge.to,
      outcome: edge.branch,
    });
  }
  return { steps, arrows };
}

/** Plan 84: the recipe as the Workflow page shows it, after the same boundary as a page read. */
export function readRecipeWorkflowForEmbeddedHarness(
  context: KitchenToolContext,
  request: RecipeWorkflowReadRequest,
): Promise<unknown> {
  const { env, execution } = context;
  const { scope } = execution;
  return readMemberRecord(context, {
    source: "recipe_workflow",
    recordId: "recipe_workflows",
    refusal: () =>
      new RecipeWorkflowRequestError(
        "Only a member of this workspace can read its recipes. Nothing was read. Tell the person.",
      ),
    read: async (member) => {
      const now = Date.now();
      let value: unknown;
      if (request.workflowId === null) {
        value = {
          recipes: (
            await listAppliedWorkflows(scope.database, scope.organisationId)
          ).map((entry) => ({
            ...entry,
            title: untrustedDeviceText(entry.title),
          })),
        };
      } else {
        const current = await readCurrentWorkflow(
          env,
          scope.database,
          scope.organisationId,
          request.workflowId,
        );
        if (current === null) {
          throw new RecipeWorkflowRequestError(
            "That recipe has no applied workflow. Nothing was read. Call this tool with null for the list.",
          );
        }
        const findings = await readWorkflowFindings(
          env,
          scope.organisationId,
          request.workflowId,
          current.receipt.digest,
        );
        const open = await listOpenWorkflowProposals(
          scope.database,
          scope.organisationId,
          request.workflowId,
          member.userId,
          now,
        );
        value = {
          workflowId: request.workflowId,
          title: untrustedDeviceText(current.document.title),
          revision: current.receipt.revision,
          digest: current.receipt.digest,
          ...stepFacts(current.document),
          lastRun:
            findings === null
              ? { kind: "not_run_yet" }
              : {
                  kind: "ran",
                  ranAt: findings.ranAt,
                  findings: findings.findings,
                },
          proposalsWaiting: open.length,
        };
      }
      return value;
    },
  });
}

const RECIPE_LIBRARY_SCOPE = "recipe-library:shop";

export async function readRecipesForEmbeddedHarness(
  context: KitchenToolContext,
): Promise<RecipeToolRead> {
  const { env, storage, execution, lease, assignment } = context;
  const work = await context.commerce.prepareStaffPageWork(
    env,
    execution,
    lease,
    assignment,
    "recipe_revision",
    "recipe",
  );
  await requireSessionExecution(execution, lease);
  const snapshot = await work.context.client.readStockSnapshot(
    work.context.merchantId,
  );
  await requireSessionExecution(execution, lease);
  if (!snapshot.ok) {
    throw new Error("recipes unavailable");
  }
  const collection = recipeCollectionOf(snapshot.value);
  const value: RecipeToolRead = {
    recipes: collection.recipes.map((recipe) => ({
      recipeId: recipe.recipeId,
      revision: recipe.revision,
      name: recipe.name,
      inputs: recipe.inputs,
      output: recipe.output,
      method: recipe.method ?? [],
      flavour: recipe.flavour ?? null,
      state: recipe.lifecycle.state,
    })),
    items: collection.items,
  };
  await context.commerce.admitCommerceReadObservation(
    storage,
    lease,
    work.prepared,
    value,
    collection.merchantRevision,
    "recipe",
  );
  return value;
}

export async function saveRecipeForEmbeddedHarness(
  context: KitchenToolContext,
  request: RecipeSaveRequest,
  operationId: string,
): Promise<ToolEffect<StaffPageToolReceipt>> {
  const { env, execution, lease, assignment } = context;
  const work = await context.commerce.prepareStaffPageWork(
    env,
    execution,
    lease,
    assignment,
    "recipe_revision",
    "recipe",
  );
  const sink = {
    kind: "tool_effect" as const,
    destinationAuthority: lease.requestAuthority,
    capabilityId: CAPABILITY_KEYS.commerceRecipeSave,
    integrationAccountId: "platform",
    resourceScope: RECIPE_LIBRARY_SCOPE,
    approvalSatisfied: false,
  };
  return {
    kind: "staff_page",
    work,
    unavailable: "recipe information-flow authority unavailable",
    effect: {
      sink,
      route: `/v1/control/organisations/${execution.scope.organisationId}/commerce/recipes`,
      operation: request.recipeId === null ? "recipe.create" : "recipe.edit",
      body: request,
      operationId,
      result: ({ recipeId, revision }) =>
        `The recipe${recipeId === undefined ? "" : ` ${String(recipeId)}`} is saved${revision === undefined ? "" : ` at revision ${String(revision)}`}. Earlier production keeps its revision. Call recipe_read to see it.`,
      run: async (key) => {
        const saved = await saveRecipeDraft(
          work.context,
          // A new recipe's id comes from the call, so a repeat finds it.
          { ...request, recipeId: request.recipeId ?? `recipe_${key}` },
          key,
        );
        // The open Recipes and Costs pages hear of the revision.
        if (!saved.ok) return stepRefused(recipeSaveRefusal(saved));
        const { recipeId, revision } = saved;
        await recipeRevisionsSaved(
          env,
          execution.scope,
          [recipeId],
          work.member.userId,
        );
        return stepDone({ recipeId, revision });
      },
      settled: context.commerce.queueCommerceFeedRead.bind(
        null,
        env,
        execution,
        work,
      ),
    },
    content: {
      member: work.member,
      edit: {
        draft: "Recipe",
        capabilityId: CAPABILITY_KEYS.commerceRecipeSave,
        integrationAccountId: "platform",
        resourceScope: RECIPE_LIBRARY_SCOPE,
      },
    },
  };
}

function recipeSaveRefusal(
  saved: Extract<RecipeSaveResult, { ok: false }>,
): string {
  switch (saved.code) {
    case "commerce_unavailable":
      throw new Error("recipes unavailable");
    case "recipe_changed":
      return "That recipe changed after you read it, so this save would lose the other change. Nothing changed. Call recipe_read, and tell the person what you see before you save again.";
    case "recipe_invalid":
      return `${saved.detail} Nothing changed. Correct the recipe, or ask the person.`;
    case "recipe_refused":
      return `The shop refused this recipe (${saved.detail}${saved.field === null ? "" : `: ${saved.field}`}). Each item must be an active stock item from recipe_read, and each quantity must use that item's base unit. Nothing changed. Correct the recipe, or tell the person.`;
    case "recipe_busy":
      return "The shop is too busy to take this save now. Try again in a moment.";
    default:
      return assertNever(saved);
  }
}
