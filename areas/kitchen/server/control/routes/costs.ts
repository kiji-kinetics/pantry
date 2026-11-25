import {
  parseCostsSheetWrite,
  parseLotCostWrite,
  parseSupplyCostWrite,
  type CostsSheetSaved,
} from "@purin-labs/kitchen-control-api";
import { readCostsOverview } from "../../cost-commands";
import {
  saveCostsSheet,
  saveLotCost,
  saveSupplyCost,
  type CostsSaveRefusal,
} from "../../costs-sheet-save";
import {
  autoPushCostsGoogleSheetOnSave,
  createCostsGoogleSheet,
  linkCostsGoogleSheet,
  pullCostsGoogleSheet,
  pushCostsGoogleSheet,
  readCostsGoogleSheetStatus,
  updateCostsGoogleSheetSettings,
  type CostsGoogleSheetSyncError,
} from "../../costs-google-sheets";
import { controlSessionCostsSheetSettlement } from "../../costs-sheet-settlement";
import type { Env } from "@purin-labs/kernel/env";
import { createCommerceEntityPlaneClient } from "@purin-labs/area-commerce-contract/server/client";
import { controlError, controlJson, readJsonRecord } from "@purin-labs/control/worker/http";
import {
  finishInventoryOperation,
  resolveInventoryAccess,
  resolveInventoryMutation,
  type InventoryControlMutation,
} from "@purin-labs/area-kitchen-contract/server/inventory-control";

export async function handleCosts(
  request: Request,
  env: Env,
  organisationId: string,
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "POST") {
    return controlError("method_not_allowed", 405);
  }
  const access = await resolveInventoryAccess(
    request,
    env,
    organisationId,
    request.method === "GET" ? "viewer" : "operator",
  );
  if (!access.ok) {
    return access.response;
  }

  const role = access.value.authorized.membership.role;
  const canEditPrices = role === "owner" || role === "admin";
  const regionalDb = access.value.authorized.executionScope.database;

  const entityPlaneClient = createCommerceEntityPlaneClient(env, undefined, {
    kind: "organisation",
    organisationId: String(access.value.authorized.organisationId),
    actor: String(access.value.authorized.membership.personId),
  });
  if (entityPlaneClient === null) {
    return controlError("commerce_unavailable", 503);
  }

  if (request.method === "GET") {
    const nowMs = Date.now();
    const [overview, googleSheet] = await Promise.all([
      readCostsOverview({
        adminClient: access.value.client,
        entityPlaneClient,
        organisationId: String(access.value.authorized.organisationId),
        merchantId: access.value.binding.merchantId,
        nowMs,
        db: regionalDb,
        canEditPrices,
        commerceBaseUrl: env.COMMERCE_BASE_URL,
      }),
      readCostsGoogleSheetStatus({
        env,
        scope: access.value.authorized.executionScope,
        nowMs,
      }),
    ]);
    if (!overview.ok) {
      return overview.error.code === "commerce_scope_mismatch"
        ? controlError("commerce_scope_mismatch", 502)
        : controlError("commerce_unavailable", 503);
    }
    return controlJson({ ...overview.value, googleSheet });
  }

  const body = await readJsonRecord(request);
  if (!body.ok) {
    return controlError("supply_cost_invalid", 422);
  }

  if (
    body.value.kind === "google_sheets_create" ||
    body.value.kind === "google_sheets_link" ||
    body.value.kind === "google_sheets_push" ||
    body.value.kind === "google_sheets_pull" ||
    body.value.kind === "google_sheets_settings"
  ) {
    return handleGoogleSheetsAction({
      request,
      env,
      access: access.value,
      entityPlaneClient,
      canEditPrices,
      body: body.value,
    });
  }

  if (body.value.kind === "save_sheet") {
    let sheet;
    try {
      sheet = parseCostsSheetWrite(body.value);
    } catch (error) {
      return invalidBody("cost_sheet_invalid", error, "The cost sheet changes are invalid.");
    }
    const mutation = await resolveInventoryMutation(
      request,
      env,
      access.value,
      body.value,
      "costs.sheet.save",
    );
    if (!mutation.ok) {
      return mutation.response;
    }
    const saved = await saveCostsSheet({
      ...saveContext(env, mutation.value, entityPlaneClient),
      sheet,
      canEditPrices,
    });
    if (!saved.ok) {
      return refusalResponse(saved.error);
    }
    const autoPush = await autoPushCostsGoogleSheetOnSave({
      env,
      scope: mutation.value.authorized.executionScope,
      adminClient: mutation.value.client,
      entityPlaneClient,
      merchantId: mutation.value.binding.merchantId,
      userId: mutation.value.identity.userId,
      canEditPrices,
      nowMs: Date.now(),
    });
    return finishInventoryOperation(request, env, mutation.value, {
      ...saved.value,
      ...(autoPush.pushed ? { googleSheetPushed: true } : {}),
      ...(autoPush.error !== null
        ? { googleSheetSyncError: autoPush.error }
        : {}),
    });
  }

  if (body.value.kind === "save_lot_cost") {
    let lotWrite;
    try {
      lotWrite = parseLotCostWrite(body.value);
    } catch (error) {
      return invalidBody("lot_cost_invalid", error, "The lot invoice cost payload is invalid.");
    }
    const mutation = await resolveInventoryMutation(
      request,
      env,
      access.value,
      body.value,
      "lot_cost.save",
    );
    if (!mutation.ok) {
      return mutation.response;
    }
    const saved = await saveLotCost({
      ...saveContext(env, mutation.value, entityPlaneClient),
      write: lotWrite,
    });
    if (!saved.ok) {
      return refusalResponse(saved.error);
    }
    return finishInventoryOperation(request, env, mutation.value, {
      ok: true,
      ...saved.value,
    });
  }

  let write;
  try {
    write = parseSupplyCostWrite(body.value);
  } catch {
    return controlError("supply_cost_invalid", 422);
  }
  const mutation = await resolveInventoryMutation(
    request,
    env,
    access.value,
    body.value,
    "supply_cost.save",
  );
  if (!mutation.ok) {
    return mutation.response;
  }
  const saved = await saveSupplyCost({
    ...saveContext(env, mutation.value, entityPlaneClient),
    write,
  });
  if (!saved.ok) {
    return refusalResponse(saved.error);
  }
  return finishInventoryOperation(request, env, mutation.value, {
    ok: true,
    ...saved.value,
  });
}

function sheetsErrorResponse(error: CostsGoogleSheetSyncError): Response {
  return controlJson(
    {
      ok: false,
      error: error.code,
      detail: error.detail,
    },
    error.status,
  );
}

async function handleGoogleSheetsAction(
  input: Readonly<{
    request: Request;
    env: Env;
    access: Extract<
      Awaited<ReturnType<typeof resolveInventoryAccess>>,
      { ok: true }
    >["value"];
    entityPlaneClient: NonNullable<
      ReturnType<typeof createCommerceEntityPlaneClient>
    >;
    canEditPrices: boolean;
    body: Readonly<Record<string, unknown>>;
  }>,
): Promise<Response> {
  const { request, env, access, entityPlaneClient, canEditPrices, body } = input;
  const kind = String(body.kind);
  const nowMs = Date.now();
  const mutation = await resolveInventoryMutation(
    request,
    env,
    access,
    body,
    `costs.${kind}`,
  );
  if (!mutation.ok) {
    return mutation.response;
  }
  const scope = mutation.value.authorized.executionScope;
  const userId = mutation.value.identity.userId;

  if (kind === "google_sheets_settings") {
    const updated = await updateCostsGoogleSheetSettings({
      env,
      organisationId: scope.organisationId,
      userId,
      ...(typeof body.autoPushOnSave === "boolean"
        ? { autoPushOnSave: body.autoPushOnSave }
        : {}),
      ...(body.unlink === true ? { unlink: true } : {}),
      nowMs,
    });
    if (!updated.ok) return sheetsErrorResponse(updated.error);
    return finishInventoryOperation(request, env, mutation.value, {
      ok: true,
      ...updated.value,
    });
  }

  const overview = await readCostsOverview({
    adminClient: mutation.value.client,
    entityPlaneClient,
    organisationId: String(scope.organisationId),
    merchantId: mutation.value.binding.merchantId,
    nowMs,
    db: scope.database,
    canEditPrices,
    commerceBaseUrl: env.COMMERCE_BASE_URL,
  });
  if (!overview.ok) {
    return overview.error.code === "commerce_scope_mismatch"
      ? controlError("commerce_scope_mismatch", 502)
      : controlError("commerce_unavailable", 503);
  }

  if (kind === "google_sheets_create") {
    const created = await createCostsGoogleSheet({
      env,
      scope,
      overview: overview.value,
      userId,
      ...(typeof body.title === "string" ? { title: body.title } : {}),
      nowMs,
    });
    if (!created.ok) return sheetsErrorResponse(created.error);
    return finishInventoryOperation(request, env, mutation.value, {
      ok: true,
      ...created.value,
    });
  }

  if (kind === "google_sheets_link") {
    const rawTarget =
      typeof body.spreadsheetIdOrUrl === "string"
        ? body.spreadsheetIdOrUrl
        : "";
    const linked = await linkCostsGoogleSheet({
      env,
      scope,
      overview: overview.value,
      userId,
      spreadsheetIdOrUrl: rawTarget,
      pushNow: body.pushNow !== false,
      autoPushOnSave: body.autoPushOnSave !== false,
      nowMs,
    });
    if (!linked.ok) return sheetsErrorResponse(linked.error);
    return finishInventoryOperation(request, env, mutation.value, {
      ok: true,
      ...linked.value,
    });
  }

  if (kind === "google_sheets_push") {
    const pushed = await pushCostsGoogleSheet({
      env,
      scope,
      overview: overview.value,
      userId,
      nowMs,
    });
    if (!pushed.ok) return sheetsErrorResponse(pushed.error);
    return finishInventoryOperation(request, env, mutation.value, {
      ok: true,
      ...pushed.value,
    });
  }

  const pulled = await pullCostsGoogleSheet({
    env,
    scope,
    overview: overview.value,
    userId,
    controlSessionId: mutation.value.authorized.authenticated.session.controlSessionId,
    nowMs,
  });
  if (!pulled.ok) return sheetsErrorResponse(pulled.error);
  return finishInventoryOperation(request, env, mutation.value, {
    ok: true,
    ...pulled.value,
  });
}

function saveContext(
  env: Env,
  mutation: InventoryControlMutation,
  entityPlaneClient: NonNullable<
    ReturnType<typeof createCommerceEntityPlaneClient>
  >,
) {
  return {
    adminClient: mutation.client,
    entityPlaneClient,
    db: mutation.authorized.executionScope.database,
    organisationId: String(mutation.authorized.organisationId),
    merchantId: mutation.binding.merchantId,
    userId: mutation.identity.userId,
    idempotencyKey: mutation.boundary.idempotencyKey,
    nowMs: Date.now(),
    settle: controlSessionCostsSheetSettlement(env, mutation.authorized),
  };
}

function invalidBody(code: string, error: unknown, fallback: string): Response {
  return controlJson(
    {
      ok: false,
      error: code,
      detail: error instanceof Error ? error.message : fallback,
    },
    422,
  );
}

/** A refused save; a sheet refusal names the records that saved before it. */
function refusalResponse(
  refusal: CostsSaveRefusal & Partial<Readonly<{ saved: CostsSheetSaved }>>,
): Response {
  const saved =
    refusal.saved !== undefined &&
    (refusal.saved.offerIds.length > 0 ||
      refusal.saved.inventoryItemIds.length > 0)
      ? { saved: refusal.saved }
      : {};
  return controlJson(
    {
      ok: false,
      error: refusal.code,
      ...("detail" in refusal ? { detail: refusal.detail } : {}),
      ...saved,
    },
    refusalStatus(refusal.code),
  );
}

function refusalStatus(code: CostsSaveRefusal["code"]): number {
  switch (code) {
    case "insufficient_role":
      return 403;
    case "stale_resource_revision":
      return 409;
    case "commerce_scope_mismatch":
      return 502;
    case "commerce_unavailable":
    case "supply_cost_busy":
    case "cost_sheet_write_failed":
      return 503;
    case "cost_plan_invalid":
    case "lot_cost_invalid":
    case "lot_cost_unit_mismatch":
    case "offer_price_invalid":
    case "supply_cost_invalid":
    case "supply_cost_unit_mismatch":
      return 422;
  }
}
