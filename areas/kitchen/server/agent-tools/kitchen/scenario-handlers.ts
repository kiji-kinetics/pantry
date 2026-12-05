import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { roleMayConfigure } from "@kiji-kinetics/tenancy/data/control-plane";
import { requireSessionExecution } from "@kiji-kinetics/agent/actors/session-execution-admission";
import {
  KitchenScenarioRequestError,
  type KitchenProductWorkflowsReadRequest,
  type KitchenProductWorkflowsSetRequest,
  type KitchenScenarioFromAnalyticsRequest,
  type KitchenToolContext,
} from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import { readMemberRecord } from "@kiji-kinetics/tool-handlers/agent-tools/member-record-read";
import {
  liveDeviceMember,
  untrustedDeviceText,
  type ToolEffect,
} from "@kiji-kinetics/tool-handlers/agent-tools/session-support";
import { runAnalyticsScenario } from "../../scenarios/analytics-replay";
import {
  deleteKitchenProductWorkflow,
  readProductWorkflowBoard,
  setKitchenProductWorkflow,
} from "../../scenarios/product-workflows";

const PRODUCT_WORKFLOW_SCOPE = "kitchen-product-workflows:shop";

export function readKitchenProductWorkflowsForEmbeddedHarness(
  context: KitchenToolContext,
  request: KitchenProductWorkflowsReadRequest,
): Promise<unknown> {
  const { env, execution } = context;
  const { scope } = execution;
  return readMemberRecord(context, {
    source: "kitchen_scenario",
    recordId: "kitchen_product_workflows",
    refusal: () =>
      new KitchenScenarioRequestError(
        "Only a member of this workspace can read Kitchen product workflow bindings.",
      ),
    read: async (member) => {
      const board = await readProductWorkflowBoard({
        env,
        scope,
        actor: member.userId,
        locationId: request.locationId,
      });
      return {
        ...board,
        locations: board.locations.map((loc) => ({
          ...loc,
          name: untrustedDeviceText(loc.name),
        })),
        appliedWorkflows: board.appliedWorkflows.map((wf) => ({
          ...wf,
          title: untrustedDeviceText(wf.title),
        })),
        catalogProducts: board.catalogProducts.map((product) => ({
          ...product,
          productName: untrustedDeviceText(product.productName),
        })),
      };
    },
  });
}

export async function setKitchenProductWorkflowForEmbeddedHarness(
  context: KitchenToolContext,
  request: KitchenProductWorkflowsSetRequest,
): Promise<ToolEffect<unknown>> {
  const { execution, lease } = context;
  await requireSessionExecution(execution, lease);
  const { scope } = execution;
  const member = await liveDeviceMember(
    scope.database,
    scope.organisationId,
    lease,
  );
  if (member === null || !roleMayConfigure(member.role)) {
    throw new KitchenScenarioRequestError(
      "Only an owner or administrator can edit Kitchen product workflow bindings.",
    );
  }
  return {
    kind: "shared_draft",
    member,
    unavailable: "Kitchen product workflow information-flow context unavailable",
    draft: {
      shared: "every_member",
      edit: {
        draft: "Kitchen product workflow",
        capabilityId: CAPABILITY_KEYS.kitchenProductWorkflowEdit,
        integrationAccountId: "platform",
        resourceScope: PRODUCT_WORKFLOW_SCOPE,
      },
    },
    run: async () => {
      if (request.action === "delete") {
        const deleted = await deleteKitchenProductWorkflow(
          scope.database,
          scope.organisationId,
          {
            locationId: request.locationId,
            inventoryItemId: request.inventoryItemId,
            expectedRevision: request.expectedRevision,
          },
        );
        if (!deleted.ok) {
          throw new KitchenScenarioRequestError(deleted.error.message);
        }
        return { ok: true, deleted: true };
      }
      const written = await setKitchenProductWorkflow(
        scope.database,
        scope.organisationId,
        request.binding,
        member.userId,
        Date.now(),
      );
      if (!written.ok) {
        throw new KitchenScenarioRequestError(written.error.message);
      }
      return { ok: true, kind: written.value.kind, binding: written.value.binding };
    },
  };
}

export function runKitchenScenarioFromAnalyticsForEmbeddedHarness(
  context: KitchenToolContext,
  request: KitchenScenarioFromAnalyticsRequest,
): Promise<unknown> {
  const { env, execution } = context;
  const { scope } = execution;
  return readMemberRecord(context, {
    source: "kitchen_scenario",
    recordId: "kitchen_scenario_from_analytics",
    mayRead: (member) => member.role !== "viewer",
    refusal: () =>
      new KitchenScenarioRequestError(
        "Only an operator, administrator or owner can run an analytics-informed Kitchen scenario.",
      ),
    read: async (member) => {
      const ran = await runAnalyticsScenario({
        env,
        scope,
        actor: member.userId,
        request,
      });
      if (!ran.ok) {
        throw new KitchenScenarioRequestError(ran.error.message);
      }
      return {
        ...ran.value,
        linkedRuns: ran.value.linkedRuns.map((row) => ({
          ...row,
          productName: untrustedDeviceText(row.productName),
        })),
        unmodelledSkus: ran.value.unmodelledSkus.map((sku) => ({
          ...sku,
          title: untrustedDeviceText(sku.title),
        })),
      };
    },
  });
}
