import {
  KitchenScenarioRequestError,
  type KitchenFloorLayoutReadRequest,
  type KitchenProductWorkflowsReadRequest,
  type KitchenScenarioFromAnalyticsRequest,
  type KitchenScenarioSweepToolRequest,
  type KitchenToolContext,
} from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import { readMemberRecord } from "@kiji-kinetics/tool-handlers/agent-tools/member-record-read";
import { untrustedDeviceText } from "@kiji-kinetics/tool-handlers/agent-tools/session-support";
import { runAnalyticsScenario } from "../../scenarios/analytics-replay";
import { runCustomerScenarioSweep } from "../../scenarios/customer-scenarios";
import {
  listFloorLayouts,
  readFloorLayout,
} from "../../scenarios/floor-layouts";
import { readProductWorkflowBoard } from "../../scenarios/product-workflows";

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
