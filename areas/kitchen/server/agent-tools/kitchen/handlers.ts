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
} from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import { untrustedDeviceText } from "@kiji-kinetics/tool-handlers/agent-tools/session-support";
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
