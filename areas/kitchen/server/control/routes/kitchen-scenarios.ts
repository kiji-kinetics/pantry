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
import { isRecord } from "@kiji-kinetics/std";
import { runAnalyticsScenario } from "../../scenarios/analytics-replay";
import {
  deleteCustomerScenario,
  importLegacyScenarioToKitchenScenario,
  listCustomerScenarioRevisions,
  listCustomerScenarios,
  projectCustomerScenarioToCosts,
  readCustomerScenario,
  restoreCustomerScenarioRevision,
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

/**
 * Plan 107 control routes (Phase 1B + Phase 2):
 * - GET/PUT/DELETE /v1/control/organisations/:id/kitchen/product-workflows
 * - POST           /v1/control/organisations/:id/kitchen/scenarios/from-analytics
 * - GET/POST/PUT   /v1/control/organisations/:id/kitchen/floor-layouts
 * - GET/DELETE     /v1/control/organisations/:id/kitchen/floor-layouts/:layoutId
 * - GET/POST/PUT   /v1/control/organisations/:id/kitchen/scenarios
 * - POST           /v1/control/organisations/:id/kitchen/scenarios/import-legacy
 * - GET/DELETE     /v1/control/organisations/:id/kitchen/scenarios/:scenarioId
 * - GET            /v1/control/organisations/:id/kitchen/scenarios/:scenarioId/revisions
 * - POST           /v1/control/organisations/:id/kitchen/scenarios/:scenarioId/revisions/:revision/restore
 * - POST           /v1/control/organisations/:id/kitchen/scenarios/:scenarioId/sweep
 * - GET/DELETE     /v1/control/organisations/:id/kitchen/scenarios/:scenarioId/costs-projection
 */
export type KitchenScenarioControlRoute = Readonly<{
  kind: "kitchenScenarios";
  organisationIdRaw: string;
  target:
    | Readonly<{ kind: "product_workflows" }>
    | Readonly<{ kind: "from_analytics" }>
    | Readonly<{ kind: "floor_layouts" }>
    | Readonly<{ kind: "floor_layout_one"; layoutId: string }>
    | Readonly<{ kind: "scenarios" }>
    | Readonly<{ kind: "import_legacy" }>
    | Readonly<{ kind: "scenario_one"; scenarioId: string }>
    | Readonly<{ kind: "scenario_revisions"; scenarioId: string }>
    | Readonly<{
        kind: "scenario_revision_restore";
        scenarioId: string;
        revision: number;
      }>
    | Readonly<{ kind: "scenario_sweep"; scenarioId: string }>
    | Readonly<{ kind: "scenario_costs"; scenarioId: string }>;
}>;

const BASE_PATTERN = /^\/v1\/control\/organisations\/([^/]+)\/kitchen\/(.+)$/u;

export function matchKitchenScenarioControlRoute(
  pathname: string,
): KitchenScenarioControlRoute | null {
  const match = BASE_PATTERN.exec(pathname);
  if (match === null) return null;
  const organisationIdRaw = match[1] ?? "";
  const rest = match[2] ?? "";
  if (rest === "product-workflows") {
    return {
      kind: "kitchenScenarios",
      organisationIdRaw,
      target: { kind: "product_workflows" },
    };
  }
  if (rest === "scenarios/from-analytics") {
    return {
      kind: "kitchenScenarios",
      organisationIdRaw,
      target: { kind: "from_analytics" },
    };
  }
  if (rest === "scenarios/import-legacy") {
    return {
      kind: "kitchenScenarios",
      organisationIdRaw,
      target: { kind: "import_legacy" },
    };
  }
  if (rest === "floor-layouts") {
    return {
      kind: "kitchenScenarios",
      organisationIdRaw,
      target: { kind: "floor_layouts" },
    };
  }
  if (rest === "scenarios") {
    return {
      kind: "kitchenScenarios",
      organisationIdRaw,
      target: { kind: "scenarios" },
    };
  }
  const layoutOne = /^floor-layouts\/([^/]+)$/u.exec(rest);
  if (layoutOne?.[1] !== undefined) {
    return {
      kind: "kitchenScenarios",
      organisationIdRaw,
      target: {
        kind: "floor_layout_one",
        layoutId: decodeURIComponent(layoutOne[1]),
      },
    };
  }
  const revisionsMatch = /^scenarios\/([^/]+)\/revisions$/u.exec(rest);
  if (revisionsMatch?.[1] !== undefined) {
    return {
      kind: "kitchenScenarios",
      organisationIdRaw,
      target: {
        kind: "scenario_revisions",
        scenarioId: decodeURIComponent(revisionsMatch[1]),
      },
    };
  }
  const restoreMatch = /^scenarios\/([^/]+)\/revisions\/(\d+)\/restore$/u.exec(
    rest,
  );
  if (restoreMatch?.[1] !== undefined && restoreMatch[2] !== undefined) {
    const revision = Number(restoreMatch[2]);
    if (Number.isSafeInteger(revision) && revision >= 1) {
      return {
        kind: "kitchenScenarios",
        organisationIdRaw,
        target: {
          kind: "scenario_revision_restore",
          scenarioId: decodeURIComponent(restoreMatch[1]),
          revision,
        },
      };
    }
  }
  const sweepMatch = /^scenarios\/([^/]+)\/sweep$/u.exec(rest);
  if (sweepMatch?.[1] !== undefined) {
    return {
      kind: "kitchenScenarios",
      organisationIdRaw,
      target: {
        kind: "scenario_sweep",
        scenarioId: decodeURIComponent(sweepMatch[1]),
      },
    };
  }
  const costsMatch = /^scenarios\/([^/]+)\/costs-projection$/u.exec(rest);
  if (costsMatch?.[1] !== undefined) {
    return {
      kind: "kitchenScenarios",
      organisationIdRaw,
      target: {
        kind: "scenario_costs",
        scenarioId: decodeURIComponent(costsMatch[1]),
      },
    };
  }
  const scenarioOne = /^scenarios\/([^/]+)$/u.exec(rest);
  if (scenarioOne?.[1] !== undefined) {
    return {
      kind: "kitchenScenarios",
      organisationIdRaw,
      target: {
        kind: "scenario_one",
        scenarioId: decodeURIComponent(scenarioOne[1]),
      },
    };
  }
  return null;
}

export async function handleKitchenScenarioControlRoute(
  request: Request,
  env: Env,
  route: KitchenScenarioControlRoute,
): Promise<Response> {
  switch (route.target.kind) {
    case "from_analytics":
      return handleFromAnalytics(request, env, route.organisationIdRaw);
    case "product_workflows":
      if (request.method === "GET")
        return handleReadProductWorkflows(
          request,
          env,
          route.organisationIdRaw,
        );
      if (request.method === "PUT")
        return handlePutProductWorkflow(request, env, route.organisationIdRaw);
      if (request.method === "DELETE")
        return handleDeleteProductWorkflow(
          request,
          env,
          route.organisationIdRaw,
        );
      return controlError("method_not_allowed", 405);
    case "floor_layouts":
      if (request.method === "GET")
        return handleListFloorLayouts(request, env, route.organisationIdRaw);
      if (request.method === "POST" || request.method === "PUT")
        return handleSaveFloorLayout(request, env, route.organisationIdRaw);
      return controlError("method_not_allowed", 405);
    case "floor_layout_one":
      if (request.method === "GET")
        return handleReadFloorLayout(
          request,
          env,
          route.organisationIdRaw,
          route.target.layoutId,
        );
      if (request.method === "DELETE")
        return handleDeleteFloorLayout(
          request,
          env,
          route.organisationIdRaw,
          route.target.layoutId,
        );
      return controlError("method_not_allowed", 405);
    case "scenarios":
      if (request.method === "GET")
        return handleListScenarios(request, env, route.organisationIdRaw);
      if (request.method === "POST" || request.method === "PUT")
        return handleSaveScenario(request, env, route.organisationIdRaw);
      return controlError("method_not_allowed", 405);
    case "import_legacy":
      if (request.method !== "POST")
        return controlError("method_not_allowed", 405);
      return handleImportLegacyScenario(request, env, route.organisationIdRaw);
    case "scenario_one":
      if (request.method === "GET")
        return handleReadScenario(
          request,
          env,
          route.organisationIdRaw,
          route.target.scenarioId,
        );
      if (request.method === "DELETE")
        return handleDeleteScenario(
          request,
          env,
          route.organisationIdRaw,
          route.target.scenarioId,
        );
      return controlError("method_not_allowed", 405);
    case "scenario_revisions":
      if (request.method !== "GET")
        return controlError("method_not_allowed", 405);
      return handleListScenarioRevisions(
        request,
        env,
        route.organisationIdRaw,
        route.target.scenarioId,
      );
    case "scenario_revision_restore":
      if (request.method !== "POST")
        return controlError("method_not_allowed", 405);
      return handleRestoreScenarioRevision(
        request,
        env,
        route.organisationIdRaw,
        route.target.scenarioId,
        route.target.revision,
      );
    case "scenario_sweep":
      if (request.method !== "POST")
        return controlError("method_not_allowed", 405);
      return handleScenarioSweep(
        request,
        env,
        route.organisationIdRaw,
        route.target.scenarioId,
      );
    case "scenario_costs":
      if (request.method !== "GET")
        return controlError("method_not_allowed", 405);
      return handleScenarioCosts(
        request,
        env,
        route.organisationIdRaw,
        route.target.scenarioId,
      );
  }
}

function queryLocationId(request: Request): string | null {
  const raw = new URL(request.url).searchParams.get("locationId");
  return raw !== null && raw.trim().length > 0 ? raw.trim() : null;
}

function expectedRevisionOf(
  body: Readonly<Record<string, unknown>>,
): number | null | "invalid" {
  const raw = body.expectedRevision;
  if (raw === undefined || raw === null) return null;
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 1) return raw;
  return "invalid";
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
  const board = await readProductWorkflowBoard({
    env,
    scope: authorized.executionScope,
    actor: authorized.authenticated.session.userId,
    locationId: queryLocationId(request),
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
  const input = body.ok
    ? parseSetKitchenProductWorkflowInput(body.value)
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

async function handleListFloorLayouts(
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
  const layouts = await listFloorLayouts(
    authorized.executionScope.database,
    authorized.organisationId,
    queryLocationId(request),
  );
  return controlJson({ ok: true, layouts });
}

async function handleReadFloorLayout(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  layoutId: string,
): Promise<Response> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "viewer",
    false,
  );
  if (!authorized.ok) return authorized.response;
  const found = await readFloorLayout(
    env,
    authorized.executionScope.database,
    authorized.organisationId,
    layoutId,
  );
  if (found === null) return controlError("floor_layout_not_found", 404);
  return controlJson({ ok: true, ...found });
}

/**
 * The answer of an admitted Kitchen mutation: the record with its receipt,
 * or the refusal with the status of its code.
 */
export async function respondSavedKitchenRecord<
  TValue extends Record<string, unknown>,
  TError extends Readonly<{ code: string; message: string }>,
>(
  authorized: Parameters<typeof recordSessionMutationReceipt>[0],
  admitted: Parameters<typeof recordSessionMutationReceipt>[1],
  saved: Readonly<{ ok: true; value: TValue } | { ok: false; error: TError }>,
  statusForError: (code: TError["code"]) => number,
): Promise<Response> {
  if (!saved.ok) {
    return controlJson(
      { ok: false, error: saved.error.code, message: saved.error.message },
      statusForError(saved.error.code),
    );
  }
  const responseBody = { ok: true, ...saved.value };
  await recordSessionMutationReceipt(
    authorized,
    admitted,
    { status: 200, body: responseBody },
    Date.now(),
  );
  return controlJson(responseBody);
}

async function handleSaveFloorLayout(
  request: Request,
  env: Env,
  organisationIdRaw: string,
): Promise<Response> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "operator",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const body = await readJsonRecord(request);
  if (!body.ok || !isRecord(body.value.document)) {
    return controlError("floor_layout_invalid", 422);
  }
  const expectedRevision = expectedRevisionOf(body.value);
  if (expectedRevision === "invalid") {
    return controlError("floor_layout_invalid", 422);
  }
  const admitted = await admitControlMutation({
    request,
    authorized,
    body: body.value,
    boundary: "unversioned",
    route: `/v1/control/organisations/${authorized.organisationId}/kitchen/floor-layouts`,
    operation: "kitchen.floor_layout.set",
  });
  if (admitted instanceof Response) return admitted;

  const saved = await saveFloorLayout(
    env,
    authorized.executionScope.database,
    authorized.organisationId,
    body.value.document,
    expectedRevision,
    authorized.authenticated.session.userId,
    Date.now(),
  );
  return respondSavedKitchenRecord(authorized, admitted, saved, (code) =>
    code === "floor_layout_stale" ? 409 : 422,
  );
}

async function handleDeleteFloorLayout(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  layoutId: string,
): Promise<Response> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "operator",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const body = await readJsonRecord(request);
  const expectedRevision = body.ok ? expectedRevisionOf(body.value) : "invalid";
  if (!body.ok || expectedRevision === "invalid" || expectedRevision === null) {
    return controlError("floor_layout_invalid", 422);
  }
  const admitted = await admitControlMutation({
    request,
    authorized,
    body: body.value,
    boundary: "unversioned",
    route: `/v1/control/organisations/${authorized.organisationId}/kitchen/floor-layouts/${encodeURIComponent(layoutId)}`,
    operation: "kitchen.floor_layout.delete",
  });
  if (admitted instanceof Response) return admitted;

  const deleted = await deleteFloorLayout(
    env,
    authorized.executionScope.database,
    authorized.organisationId,
    layoutId,
    expectedRevision,
  );
  return respondSavedKitchenRecord(authorized, admitted, deleted, (code) =>
    code === "floor_layout_not_found" ? 404 : 409,
  );
}

async function handleListScenarios(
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
  const scenarios = await listCustomerScenarios(
    authorized.executionScope.database,
    authorized.organisationId,
    queryLocationId(request),
  );
  return controlJson({ ok: true, scenarios });
}

async function handleReadScenario(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  scenarioId: string,
): Promise<Response> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "viewer",
    false,
  );
  if (!authorized.ok) return authorized.response;
  const found = await readCustomerScenario(
    env,
    authorized.executionScope.database,
    authorized.organisationId,
    scenarioId,
  );
  if (found === null) return controlError("customer_scenario_not_found", 404);
  return controlJson({ ok: true, ...found });
}

async function handleSaveScenario(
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
  if (!body.ok || !isRecord(body.value.document)) {
    return controlError("customer_scenario_invalid", 422);
  }
  const expectedRevision = expectedRevisionOf(body.value);
  if (expectedRevision === "invalid") {
    return controlError("customer_scenario_invalid", 422);
  }
  const admitted = await admitControlMutation({
    request,
    authorized,
    body: body.value,
    boundary: "unversioned",
    route: `/v1/control/organisations/${authorized.organisationId}/kitchen/scenarios`,
    operation: "kitchen.scenario.save",
  });
  if (admitted instanceof Response) return admitted;

  const saved = await saveCustomerScenario(
    env,
    authorized.executionScope.database,
    authorized.organisationId,
    body.value.document,
    expectedRevision,
    authorized.authenticated.session.userId,
    Date.now(),
  );
  return respondSavedKitchenRecord(authorized, admitted, saved, (code) =>
    code === "customer_scenario_stale"
      ? 409
      : code === "floor_layout_not_found"
        ? 404
        : 422,
  );
}

async function admitScenarioRevisionMutation(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  routeSuffix: string,
  operation: string,
): Promise<
  | Response
  | Readonly<{
      authorized: Parameters<typeof recordSessionMutationReceipt>[0];
      admitted: Parameters<typeof recordSessionMutationReceipt>[1];
      expectedRevision: number;
    }>
> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "admin",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const body = await readJsonRecord(request);
  const expectedRevision = body.ok ? expectedRevisionOf(body.value) : "invalid";
  if (!body.ok || expectedRevision === "invalid" || expectedRevision === null) {
    return controlError("customer_scenario_invalid", 422);
  }
  const admitted = await admitControlMutation({
    request,
    authorized,
    body: body.value,
    boundary: "unversioned",
    route: `/v1/control/organisations/${authorized.organisationId}/kitchen/${routeSuffix}`,
    operation,
  });
  if (admitted instanceof Response) return admitted;
  return { authorized, admitted, expectedRevision };
}

async function handleDeleteScenario(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  scenarioId: string,
): Promise<Response> {
  const gate = await admitScenarioRevisionMutation(
    request,
    env,
    organisationIdRaw,
    `scenarios/${encodeURIComponent(scenarioId)}`,
    "kitchen.scenario.delete",
  );
  if (gate instanceof Response) return gate;

  const deleted = await deleteCustomerScenario(
    env,
    gate.authorized.executionScope.database,
    gate.authorized.organisationId,
    scenarioId,
    gate.expectedRevision,
  );
  return respondSavedKitchenRecord(
    gate.authorized,
    gate.admitted,
    deleted,
    (code) => (code === "customer_scenario_not_found" ? 404 : 409),
  );
}

async function handleListScenarioRevisions(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  scenarioId: string,
): Promise<Response> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "viewer",
    false,
  );
  if (!authorized.ok) return authorized.response;
  const found = await listCustomerScenarioRevisions(
    env,
    authorized.executionScope.database,
    authorized.organisationId,
    scenarioId,
  );
  if (found === null) return controlError("customer_scenario_not_found", 404);
  return controlJson({ ok: true, ...found });
}

async function handleRestoreScenarioRevision(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  scenarioId: string,
  targetRevision: number,
): Promise<Response> {
  const gate = await admitScenarioRevisionMutation(
    request,
    env,
    organisationIdRaw,
    `scenarios/${encodeURIComponent(scenarioId)}/revisions/${targetRevision}/restore`,
    "kitchen.scenario.restore",
  );
  if (gate instanceof Response) return gate;

  const restored = await restoreCustomerScenarioRevision(
    env,
    gate.authorized.executionScope.database,
    gate.authorized.organisationId,
    scenarioId,
    targetRevision,
    gate.expectedRevision,
    gate.authorized.authenticated.session.userId,
    Date.now(),
  );
  return respondSavedKitchenRecord(
    gate.authorized,
    gate.admitted,
    restored,
    (code) =>
      code === "customer_scenario_stale"
        ? 409
        : code === "customer_scenario_not_found" ||
            code === "floor_layout_not_found"
          ? 404
          : 422,
  );
}

async function handleImportLegacyScenario(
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
  if (
    !body.ok ||
    typeof body.value.locationId !== "string" ||
    body.value.locationId.trim().length === 0 ||
    !isRecord(body.value.legacyCopy)
  ) {
    return controlError("customer_scenario_invalid", 422);
  }
  const admitted = await admitControlMutation({
    request,
    authorized,
    body: body.value,
    boundary: "unversioned",
    route: `/v1/control/organisations/${authorized.organisationId}/kitchen/scenarios/import-legacy`,
    operation: "kitchen.scenario.import_legacy",
  });
  if (admitted instanceof Response) return admitted;

  const imported = await importLegacyScenarioToKitchenScenario({
    env,
    db: authorized.executionScope.database,
    organisationId: authorized.organisationId,
    locationId: body.value.locationId.trim(),
    legacyCopy: body.value.legacyCopy,
    actor: authorized.authenticated.session.userId,
    now: Date.now(),
  });
  if (!imported.ok) {
    const status =
      imported.error.code === "customer_scenario_stale" ? 409 : 422;
    return controlJson(
      {
        ok: false,
        error: imported.error.code,
        message: imported.error.message,
      },
      status,
    );
  }
  const responseBody = { ok: true, ...imported.value };
  await recordSessionMutationReceipt(
    authorized,
    admitted,
    { status: 200, body: responseBody },
    Date.now(),
  );
  return controlJson(responseBody);
}

async function handleScenarioSweep(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  scenarioId: string,
): Promise<Response> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "operator",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const body = await readJsonRecord(request);
  if (!body.ok) return controlError("customer_scenario_invalid", 422);
  const swept = await runCustomerScenarioSweep({
    env,
    scope: authorized.executionScope,
    actor: authorized.authenticated.session.userId,
    scenarioId,
    rawRequest: body.value,
  });
  if (!swept.ok) {
    const status =
      swept.error.code === "customer_scenario_not_found" ||
      swept.error.code === "floor_layout_not_found"
        ? 404
        : 422;
    return controlJson(
      { ok: false, error: swept.error.code, message: swept.error.message },
      status,
    );
  }
  return controlJson(swept.value);
}

async function handleScenarioCosts(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  scenarioId: string,
): Promise<Response> {
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    "viewer",
    false,
  );
  if (!authorized.ok) return authorized.response;
  const projected = await projectCustomerScenarioToCosts({
    env,
    scope: authorized.executionScope,
    actor: authorized.authenticated.session.userId,
    scenarioId,
  });
  if (!projected.ok) {
    const status =
      projected.error.code === "customer_scenario_not_found" ||
      projected.error.code === "floor_layout_not_found"
        ? 404
        : 422;
    return controlJson(
      {
        ok: false,
        error: projected.error.code,
        message: projected.error.message,
      },
      status,
    );
  }
  return controlJson({ ok: true, projection: projected.value.projection });
}
