import {
  parseAnalyticsScenarioRunRequest,
  parseDeleteKitchenProductWorkflowInput,
  parseSetKitchenProductWorkflowInput,
} from "@kiji-kinetics/kitchen-control-api";
import {
  admitControlMutation,
  recordSessionMutationReceipt,
} from "@kiji-kinetics/control/worker/admission/control-mutation";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import type { Env } from "@kiji-kinetics/kernel/env";
import { runAnalyticsScenario } from "../../scenarios/analytics-replay";
import {
  deleteKitchenProductWorkflow,
  readProductWorkflowBoard,
  setKitchenProductWorkflow,
} from "../../scenarios/product-workflows";

/**
 * Plan 107 control routes (Phase 1B):
 * - GET    /v1/control/organisations/:id/kitchen/product-workflows (viewer+)
 * - PUT    /v1/control/organisations/:id/kitchen/product-workflows (admin+)
 * - DELETE /v1/control/organisations/:id/kitchen/product-workflows (admin+)
 * - POST   /v1/control/organisations/:id/kitchen/scenarios/from-analytics (operator+)
 */
export type KitchenScenarioControlRoute = Readonly<{
  kind: "kitchenScenarios";
  organisationIdRaw: string;
  target:
    | Readonly<{ kind: "product_workflows" }>
    | Readonly<{ kind: "from_analytics" }>;
}>;

const ROUTE_PATTERN =
  /^\/v1\/control\/organisations\/([^/]+)\/kitchen\/(product-workflows|scenarios\/from-analytics)$/u;

export function matchKitchenScenarioControlRoute(
  pathname: string,
): KitchenScenarioControlRoute | null {
  const match = ROUTE_PATTERN.exec(pathname);
  if (match === null) return null;
  const organisationIdRaw = match[1] ?? "";
  return {
    kind: "kitchenScenarios",
    organisationIdRaw,
    target:
      match[2] === "product-workflows"
        ? { kind: "product_workflows" }
        : { kind: "from_analytics" },
  };
}

export async function handleKitchenScenarioControlRoute(
  request: Request,
  env: Env,
  route: KitchenScenarioControlRoute,
): Promise<Response> {
  if (route.target.kind === "from_analytics") {
    return handleFromAnalytics(request, env, route.organisationIdRaw);
  }
  switch (request.method) {
    case "GET":
      return handleReadProductWorkflows(request, env, route.organisationIdRaw);
    case "PUT":
      return handlePutProductWorkflow(request, env, route.organisationIdRaw);
    case "DELETE":
      return handleDeleteProductWorkflow(request, env, route.organisationIdRaw);
    default:
      return controlError("method_not_allowed", 405);
  }
}

async function handleReadProductWorkflows(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "viewer",
    false,
  );
  if (!authorized.ok) return authorized.response;
  const url = new URL(request.url);
  const rawLocationId = url.searchParams.get("locationId");
  const locationId =
    rawLocationId !== null && rawLocationId.trim().length > 0
      ? rawLocationId.trim()
      : null;
  const board = await readProductWorkflowBoard({
    env,
    scope: authorized.executionScope,
    actor: authorized.authenticated.session.userId,
    locationId,
  });
  return controlJson(board);
}

async function handlePutProductWorkflow(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "admin",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const body = await readJsonRecord(request);
  const input = body.ok ? parseSetKitchenProductWorkflowInput(body.value) : null;
  if (!body.ok || input === null) {
    return controlError("product_workflow_invalid", 422);
  }
  const admitted = await admitControlMutation({
    request,
    authorized,
    body: body.value,
    boundary: "unversioned",
    route: `/v1/control/organisations/${authorized.organisationId}/kitchen/product-workflows`,
    operation: "kitchen.product_workflow.set",
  });
  if (admitted instanceof Response) return admitted;

  const set = await setKitchenProductWorkflow(
    authorized.executionScope.database,
    authorized.organisationId,
    input,
    authorized.authenticated.session.userId,
    Date.now(),
  );
  if (!set.ok) {
    const status = set.error.code === "product_workflow_stale" ? 409 : 422;
    return controlJson(
      { ok: false, error: set.error.code, message: set.error.message },
      status,
    );
  }
  const responseBody = { ok: true, binding: set.value.binding };
  await recordSessionMutationReceipt(
    authorized,
    admitted,
    { status: 200, body: responseBody },
    Date.now(),
  );
  return controlJson(responseBody);
}

async function handleDeleteProductWorkflow(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "admin",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const body = await readJsonRecord(request);
  const input = body.ok
    ? parseDeleteKitchenProductWorkflowInput(body.value)
    : null;
  if (!body.ok || input === null) {
    return controlError("product_workflow_invalid", 422);
  }
  const admitted = await admitControlMutation({
    request,
    authorized,
    body: body.value,
    boundary: "unversioned",
    route: `/v1/control/organisations/${authorized.organisationId}/kitchen/product-workflows`,
    operation: "kitchen.product_workflow.delete",
  });
  if (admitted instanceof Response) return admitted;

  const deleted = await deleteKitchenProductWorkflow(
    authorized.executionScope.database,
    authorized.organisationId,
    input,
  );
  if (!deleted.ok) {
    const status =
      deleted.error.code === "product_workflow_not_found"
        ? 404
        : deleted.error.code === "product_workflow_stale"
          ? 409
          : 422;
    return controlJson(
      { ok: false, error: deleted.error.code, message: deleted.error.message },
      status,
    );
  }
  const responseBody = { ok: true, deleted: true };
  await recordSessionMutationReceipt(
    authorized,
    admitted,
    { status: 200, body: responseBody },
    Date.now(),
  );
  return controlJson(responseBody);
}

async function handleFromAnalytics(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "operator",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const body = await readJsonRecord(request);
  const input = body.ok ? parseAnalyticsScenarioRunRequest(body.value) : null;
  if (!body.ok || input === null) {
    return controlError("analytics_scenario_invalid", 422);
  }
  const ran = await runAnalyticsScenario({
    env,
    scope: authorized.executionScope,
    actor: authorized.authenticated.session.userId,
    request: input,
  });
  if (!ran.ok) {
    const status =
      ran.error.code === "analytics_scenario_invalid"
        ? 422
        : ran.error.code === "commerce_not_connected"
          ? 409
          : 503;
    return controlJson(
      { ok: false, error: ran.error.code, message: ran.error.message },
      status,
    );
  }
  return controlJson(ran.value);
}
