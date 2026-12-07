import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { roleMayConfigure } from "@kiji-kinetics/tenancy/data/control-plane";
import { requireSessionExecution } from "@kiji-kinetics/agent/actors/session-execution-admission";
import {
  KitchenScenarioRequestError,
  type KitchenFloorLayoutDeleteRequest,
  type KitchenFloorLayoutReadRequest,
  type KitchenFloorLayoutSetRequest,
  type KitchenProductWorkflowsReadRequest,
  type KitchenProductWorkflowsSetRequest,
  type KitchenScenarioFromAnalyticsRequest,
  type KitchenScenarioSaveRequest,
  type KitchenScenarioSweepToolRequest,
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
  runCustomerScenarioSweep,
  saveCustomerScenario,
} from "../../scenarios/customer-scenarios";
import {
  deleteFloorLayout,
  listFloorLayouts,
  readFloorLayout,
  saveFloorLayout,
} from "../../scenarios/floor-layouts";
import {
  deleteKitchenProductWorkflow,
  readProductWorkflowBoard,
  setKitchenProductWorkflow,
} from "../../scenarios/product-workflows";

const PRODUCT_WORKFLOW_SCOPE = "kitchen-product-workflows:shop";
const FLOOR_LAYOUT_SCOPE = "kitchen-floor-layouts:shop";
const CUSTOMER_SCENARIO_SCOPE = "kitchen-scenarios:shop";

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
    unavailable:
      "Kitchen product workflow information-flow context unavailable",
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
      return {
        ok: true,
        kind: written.value.kind,
        binding: written.value.binding,
      };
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

export function readKitchenFloorLayoutForEmbeddedHarness(
  context: KitchenToolContext,
  request: KitchenFloorLayoutReadRequest,
): Promise<unknown> {
  const { env, execution } = context;
  const { scope } = execution;
  return readMemberRecord(context, {
    source: "kitchen_floor_layout",
    recordId: request.layoutId ?? "kitchen_floor_layouts",
    refusal: () =>
      new KitchenScenarioRequestError(
        "Only a member of this workspace can read Kitchen floor layouts.",
      ),
    read: async () => {
      if (request.layoutId !== null) {
        const found = await readFloorLayout(
          env,
          scope.database,
          scope.organisationId,
          request.layoutId,
        );
        if (found === null) {
          throw new KitchenScenarioRequestError(
            `Floor layout ${request.layoutId} was not found.`,
          );
        }
        return {
          ok: true,
          summary: {
            ...found.summary,
            title: untrustedDeviceText(found.summary.title),
          },
          document: {
            ...found.document,
            title: untrustedDeviceText(found.document.title),
          },
        };
      }
      const layouts = await listFloorLayouts(
        scope.database,
        scope.organisationId,
        request.locationId,
      );
      return {
        ok: true,
        layouts: layouts.map((layout) => ({
          ...layout,
          title: untrustedDeviceText(layout.title),
        })),
      };
    },
  });
}

async function prepareSharedKitchenDocumentDraft<
  TSummary,
  TError extends Readonly<{ message: string }>,
>(
  context: KitchenToolContext,
  options: Readonly<{
    mayEdit: (role: string) => boolean;
    refusal: string;
    unavailable: string;
    draftName: string;
    resourceScope: string;
    save: (
      actor: string,
      now: number,
    ) => Promise<
      Readonly<
        | { ok: true; value: Readonly<{ summary: TSummary }> }
        | { ok: false; error: TError }
      >
    >;
  }>,
): Promise<ToolEffect<unknown>> {
  const { execution, lease } = context;
  await requireSessionExecution(execution, lease);
  const { scope } = execution;
  const member = await liveDeviceMember(
    scope.database,
    scope.organisationId,
    lease,
  );
  if (member === null || !options.mayEdit(member.role)) {
    throw new KitchenScenarioRequestError(options.refusal);
  }
  return {
    kind: "shared_draft",
    member,
    unavailable: options.unavailable,
    draft: {
      shared: "every_member",
      edit: {
        draft: options.draftName,
        capabilityId: CAPABILITY_KEYS.kitchenScenarioEdit,
        integrationAccountId: "platform",
        resourceScope: options.resourceScope,
      },
    },
    run: async () => {
      const saved = await options.save(member.userId, Date.now());
      if (!saved.ok) {
        throw new KitchenScenarioRequestError(saved.error.message);
      }
      return { ok: true, summary: saved.value.summary };
    },
  };
}

export function setKitchenFloorLayoutForEmbeddedHarness(
  context: KitchenToolContext,
  request: KitchenFloorLayoutSetRequest,
): Promise<ToolEffect<unknown>> {
  const { env, execution } = context;
  const { scope } = execution;
  return prepareSharedKitchenDocumentDraft(context, {
    mayEdit: (role) => role !== "viewer",
    refusal:
      "Only an operator, administrator or owner can edit Kitchen floor layouts.",
    unavailable: "Kitchen floor layout information-flow context unavailable",
    draftName: "Kitchen floor layout",
    resourceScope: FLOOR_LAYOUT_SCOPE,
    save: (actor, now) =>
      saveFloorLayout(
        env,
        scope.database,
        scope.organisationId,
        request.document,
        request.expectedRevision,
        actor,
        now,
      ),
  });
}

export function deleteKitchenFloorLayoutForEmbeddedHarness(
  context: KitchenToolContext,
  request: KitchenFloorLayoutDeleteRequest,
): Promise<ToolEffect<unknown>> {
  const { env, execution } = context;
  const { scope } = execution;
  return prepareSharedKitchenDocumentDraft(context, {
    mayEdit: (role) => role !== "viewer",
    refusal:
      "Only an operator, administrator or owner can delete Kitchen floor layouts.",
    unavailable: "Kitchen floor layout information-flow context unavailable",
    draftName: "Kitchen floor layout",
    resourceScope: FLOOR_LAYOUT_SCOPE,
    save: () =>
      deleteFloorLayout(
        env,
        scope.database,
        scope.organisationId,
        request.layoutId,
        request.expectedRevision,
      ),
  });
}

export function saveKitchenScenarioForEmbeddedHarness(
  context: KitchenToolContext,
  request: KitchenScenarioSaveRequest,
): Promise<ToolEffect<unknown>> {
  const { env, execution } = context;
  const { scope } = execution;
  return prepareSharedKitchenDocumentDraft(context, {
    mayEdit: (role) =>
      roleMayConfigure(role as Parameters<typeof roleMayConfigure>[0]),
    refusal: "Only an owner or administrator can save Kitchen scenarios.",
    unavailable: "Kitchen scenario information-flow context unavailable",
    draftName: "Kitchen scenario",
    resourceScope: CUSTOMER_SCENARIO_SCOPE,
    save: (actor, now) =>
      saveCustomerScenario(
        env,
        scope.database,
        scope.organisationId,
        request.document,
        request.expectedRevision,
        actor,
        now,
      ),
  });
}

export function sweepKitchenScenarioForEmbeddedHarness(
  context: KitchenToolContext,
  request: KitchenScenarioSweepToolRequest,
): Promise<unknown> {
  const { env, execution } = context;
  const { scope } = execution;
  return readMemberRecord(context, {
    source: "kitchen_scenario",
    recordId: request.scenarioId,
    mayRead: (member) => member.role !== "viewer",
    refusal: () =>
      new KitchenScenarioRequestError(
        "Only an operator, administrator or owner can sweep Kitchen scenarios.",
      ),
    read: async (member) => {
      const swept = await runCustomerScenarioSweep({
        env,
        scope,
        actor: member.userId,
        scenarioId: request.scenarioId,
        rawRequest: { variants: request.variants },
      });
      if (!swept.ok) {
        throw new KitchenScenarioRequestError(swept.error.message);
      }
      return {
        ...swept.value,
        scenarioTitle: untrustedDeviceText(swept.value.scenarioTitle),
        variants: swept.value.variants.map((variant) => ({
          ...variant,
          label: untrustedDeviceText(variant.label),
        })),
      };
    },
  });
}
