import {
  parseCostsSheetWrite,
  parseLotCostWrite,
  parseSupplyCostWrite,
  type CostsSheetSaved,
} from "@kiji-kinetics/kitchen-control-api";
import {
  saveLotCost,
  saveSupplyCost,
  type CostsSaveRefusal,
} from "../../costs-sheet-save";
import {
  readCostsPage,
  runCostsGoogleSheetAction,
  saveCostsSheetAndPushGoogleSheet,
  type CostsGoogleSheetAction,
  type CostsGoogleSheetContext,
  type CostsGoogleSheetSyncError,
} from "../../costs-google-sheets/sync";
import { controlSessionCostsSheetSettlement } from "../../costs-sheet-settlement";
import type { Env } from "@kiji-kinetics/kernel/env";
import { createCommerceEntityPlaneClient } from "@kiji-kinetics/area-commerce-contract/server/client";
import { controlError, controlJson, readJsonRecord } from "@kiji-kinetics/control/worker/http";
import {
  finishInventoryOperation,
  resolveInventoryAccess,
  resolveInventoryMutation,
  type InventoryControlMutation,
} from "@kiji-kinetics/area-kitchen-contract/server/inventory-control";
import { recipeSheetChanged } from "../../actors/recipe-sheet-rooms";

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
    const page = await readCostsPage({
      env,
      scope: access.value.authorized.executionScope,
      overview: {
        adminClient: access.value.client,
        entityPlaneClient,
        organisationId: String(access.value.authorized.organisationId),
        merchantId: access.value.binding.merchantId,
        nowMs: Date.now(),
        db: regionalDb,
        marketIndicatorEnv: env,
        canEditPrices,
        commerceBaseUrl: env.COMMERCE_BASE_URL,
      },
    });
    return page.ok ? controlJson(page.value) : sheetsErrorResponse(page.error);
  }

  const body = await readJsonRecord(request);
  if (!body.ok) {
    return controlError("supply_cost_invalid", 422);
  }

  const sheetAction = parseGoogleSheetAction(body.value);
  if (sheetAction !== null) {
    const mutation = await resolveInventoryMutation(
      request,
      env,
      access.value,
      body.value,
      `costs.${sheetAction.kind}`,
    );
    if (!mutation.ok) {
      return mutation.response;
    }
    const session = mutation.value.authorized.authenticated.session;
    const nowMs = Date.now();
    const ran = await runCostsGoogleSheetAction(
      sheetContext(env, mutation.value, entityPlaneClient, canEditPrices),
      sheetAction.kind === "google_sheets_pull"
        ? {
            kind: "google_sheets_pull",
            origin: {
              kind: "control_session",
              controlSessionId: session.controlSessionId,
            },
            deadlineAt: nowMs + 30_000,
          }
        : sheetAction,
    );
    return ran.ok
      ? finishInventoryOperation(request, env, mutation.value, {
          ok: true,
          ...ran.value,
        })
      : sheetsErrorResponse(ran.error);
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
    const saved = await saveCostsSheetAndPushGoogleSheet(
      {
        ...saveContext(env, mutation.value, entityPlaneClient),
        sheet,
        canEditPrices,
      },
      sheetContext(env, mutation.value, entityPlaneClient, canEditPrices),
    );
    if (!saved.ok) {
      return refusalResponse(saved.error);
    }
    return finishInventoryOperation(request, env, mutation.value, saved.value);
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

/**
 * A Sheets action of the page, or null for another body. A pull gets its
 * origin from the person's session when it runs.
 */
function parseGoogleSheetAction(
  body: Readonly<Record<string, unknown>>,
):
  | Exclude<CostsGoogleSheetAction, { kind: "google_sheets_pull" }>
  | Readonly<{ kind: "google_sheets_pull" }>
  | null {
  switch (body.kind) {
    case "google_sheets_create":
      return {
        kind: body.kind,
        title:
          typeof body.title === "string" && body.title.trim().length > 0
            ? body.title.trim().slice(0, 200)
            : null,
      };
    case "google_sheets_link":
      return {
        kind: body.kind,
        spreadsheet:
          typeof body.spreadsheetIdOrUrl === "string"
            ? body.spreadsheetIdOrUrl
            : "",
        pushNow: body.pushNow !== false,
        autoPushOnSave: body.autoPushOnSave !== false,
      };
    case "google_sheets_push":
    case "google_sheets_pull":
      return { kind: body.kind };
    case "google_sheets_settings":
      return {
        kind: body.kind,
        autoPushOnSave:
          typeof body.autoPushOnSave === "boolean" ? body.autoPushOnSave : null,
        unlink: body.unlink === true,
      };
    default:
      return null;
  }
}

function sheetContext(
  env: Env,
  mutation: InventoryControlMutation,
  entityPlaneClient: NonNullable<
    ReturnType<typeof createCommerceEntityPlaneClient>
  >,
  canEditPrices: boolean,
): CostsGoogleSheetContext {
  const nowMs = Date.now();
  const scope = mutation.authorized.executionScope;
  return {
    env,
    scope,
    userId: mutation.identity.userId,
    nowMs,
    overview: {
      adminClient: mutation.client,
      entityPlaneClient,
      organisationId: String(scope.organisationId),
      merchantId: mutation.binding.merchantId,
      nowMs,
      db: scope.database,
      marketIndicatorEnv: env,
      canEditPrices,
      commerceBaseUrl: env.COMMERCE_BASE_URL,
    },
  };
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
    recipesChanged: (recipeIds: readonly string[]) =>
      recipeSheetChanged(
        env,
        mutation.authorized.executionScope,
        recipeIds,
        mutation.identity.userId,
      ),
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
      refusal.saved.inventoryItemIds.length > 0 ||
      (refusal.saved.recipeIds ?? []).length > 0)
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
    case "recipe_invalid":
    case "supply_cost_invalid":
    case "supply_cost_unit_mismatch":
      return 422;
  }
}
