import { requireActiveOrganisationActor } from "@purin-labs/actor-runtime/actors/actor-router";
import {
  batchClearGoogleSheetRanges,
  batchReadGoogleSheetValues,
  batchUpdateGoogleSpreadsheet,
  batchWriteGoogleSheetValues,
  createGoogleSpreadsheet,
  extractGoogleSpreadsheetId,
  readGoogleSpreadsheetMetadata,
  type GoogleSheetsProtocolError,
  type GoogleSpreadsheetMetadata,
} from "@purin-labs/agent/provider-adapters/google-sheets";
import {
  readActiveGoogleDriveAccount,
  resolveOrganisationGoogleDriveAccess,
} from "@purin-labs/agent/provider-workflows/file-context-credential";
import type { CostsSheetCellChange } from "@purin-labs/costs-sheet-crdt";
import {
  COSTS_GOOGLE_SHEET_TABS,
  buildCostsGoogleSheetFormatRequests,
  buildCostsGoogleSheetWorkbook,
  diffCostsGoogleSheetIntoDraftChanges,
  type CostsGoogleSheetLink,
  type CostsGoogleSheetStatus,
  type CostsGoogleSheetTab,
  type CostsOverview,
} from "@purin-labs/kitchen-control-api";
import type { Env } from "@purin-labs/kernel/env";
import type { ControlSessionId, OrganisationId } from "@purin-labs/kernel/ids";
import { newRequestId } from "@purin-labs/kernel/ids";
import { traceWarn } from "@purin-labs/kernel/observability";
import type { Result } from "@purin-labs/kernel/result";
import { runtimeFetch } from "@purin-labs/kernel/runtime-fetch";
import type { OrganisationExecutionScope } from "@purin-labs/tenancy/organisation-execution-scope";
import type { UserId } from "@purin-labs/control-api/ids";
import type {
  CommerceAdminClient,
  CommerceEntityPlaneClient,
} from "@purin-labs/commerce-client";
import type { CostsGoogleSheetLinkRecord } from "./actors/costs-sheet-draft";
import type { KitchenOrganisationActor } from "./actors/organisation-kitchen-rpc";
import { readCostsOverview } from "./cost-commands";

const EDITABLE_PULL_TABS: readonly CostsGoogleSheetTab[] = [
  "Assumptions",
  "Menu",
  "Weekly",
  "Supplies",
  "Forecast_12w",
];

export type CostsGoogleSheetSyncError = Readonly<{
  code:
    | "google_drive_not_connected"
    | "google_sheets_invalid_spreadsheet"
    | "google_sheets_not_linked"
    | "google_sheets_api_failed"
    | "costs_sheet_unavailable";
  status: number;
  detail: string;
}>;

function toPublicLink(
  record: CostsGoogleSheetLinkRecord | null,
): CostsGoogleSheetLink | null {
  if (record === null) return null;
  return {
    spreadsheetId: record.spreadsheetId,
    spreadsheetUrl: record.spreadsheetUrl,
    title: record.title,
    autoPushOnSave: record.autoPushOnSave,
    lastPushedAt:
      record.lastPushedAt !== null
        ? new Date(record.lastPushedAt).toISOString()
        : null,
    lastPulledAt:
      record.lastPulledAt !== null
        ? new Date(record.lastPulledAt).toISOString()
        : null,
    lastSyncError: record.lastSyncError,
  };
}

function formatProtocolError(error: GoogleSheetsProtocolError): string {
  switch (error.code) {
    case "gsheets_transport_unavailable":
      return "Could not reach Google Sheets API. Try again.";
    case "gsheets_response_invalid":
      return "Google Sheets returned an unexpected response.";
    case "gsheets_http_rejected":
      if (error.status === 403) {
        return error.detail !== null
          ? `Google Sheets denied access (403): ${error.detail}`
          : "Google Sheets denied access. Confirm Google Sheets API is enabled and reconnect Google Drive if needed.";
      }
      if (error.status === 404) {
        return "Google Sheet not found or Pantry does not have drive.file access to it.";
      }
      return error.detail !== null
        ? `Google Sheets request failed (${error.status}): ${error.detail}`
        : `Google Sheets request failed (${error.status}).`;
  }
}

export async function readCostsGoogleSheetStatus(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    nowMs: number;
  }>,
): Promise<CostsGoogleSheetStatus> {
  const driveAccount = await readActiveGoogleDriveAccount(
    input.scope.database,
    input.scope.organisationId,
  );
  let linkRecord: CostsGoogleSheetLinkRecord | null = null;
  try {
    const organisation = await requireActiveOrganisationActor<KitchenOrganisationActor>({
      env: input.env,
      organisationId: input.scope.organisationId,
      now: input.nowMs,
    });
    const read = await organisation.readCostsGoogleSheetLink({
      organisationId: input.scope.organisationId,
    });
    if (read.ok) {
      linkRecord = read.value;
    }
  } catch {
    // Non-fatal: surface drive connectivity even if actor is cold/unavailable.
  }
  return {
    driveConnected: driveAccount !== null,
    driveAccountEmail: driveAccount?.displayName ?? null,
    link: toPublicLink(linkRecord),
  };
}

export async function createCostsGoogleSheet(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    overview: CostsOverview;
    userId: UserId;
    title?: string;
    fetcher?: typeof fetch;
    nowMs: number;
  }>,
): Promise<
  Result<
    Readonly<{
      link: CostsGoogleSheetLink;
      counts: Readonly<{ products: number; supplies: number; bomLines: number }>;
    }>,
    CostsGoogleSheetSyncError
  >
> {
  const fetcher = input.fetcher ?? runtimeFetch;
  const auth = await resolveOrganisationGoogleDriveAccess({
    env: input.env,
    scope: input.scope,
    fetcher,
    now: input.nowMs,
  });
  if (!auth.ok) {
    return {
      ok: false,
      error: {
        code: "google_drive_not_connected",
        status: 409,
        detail:
          "Connect Google Drive in Settings › Integrations before syncing with Google Sheets.",
      },
    };
  }

  const workbook = buildCostsGoogleSheetWorkbook({
    overview: input.overview,
    ...(input.title !== undefined && input.title.trim().length > 0
      ? { title: input.title.trim() }
      : {}),
  });

  const created = await createGoogleSpreadsheet({
    accessToken: auth.value.accessToken,
    title: workbook.title,
    sheetTitles: COSTS_GOOGLE_SHEET_TABS,
    fetcher,
  });
  if (!created.ok) {
    return {
      ok: false,
      error: {
        code: "google_sheets_api_failed",
        status: 502,
        detail: formatProtocolError(created.error),
      },
    };
  }

  const populated = await writeAndFormatWorkbook({
    accessToken: auth.value.accessToken,
    metadata: created.value,
    workbook,
    clearExisting: false,
    fetcher,
  });
  if (!populated.ok) {
    return populated;
  }

  const saved = await persistLink(input.env, input.scope.organisationId, input.nowMs, {
    spreadsheetId: created.value.spreadsheetId,
    spreadsheetUrl: created.value.spreadsheetUrl,
    title: created.value.title,
    integrationAccountId: auth.value.integrationAccountId,
    autoPushOnSave: true,
    lastPushedAt: input.nowMs,
    lastPulledAt: null,
    lastSyncError: null,
    updatedByUserId: input.userId,
    updatedAt: input.nowMs,
  });
  if (!saved.ok) return saved;
  return {
    ok: true,
    value: {
      link: toPublicLink(saved.value)!,
      counts: workbook.counts,
    },
  };
}

export async function linkCostsGoogleSheet(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    overview: CostsOverview;
    userId: UserId;
    spreadsheetIdOrUrl: string;
    pushNow: boolean;
    autoPushOnSave: boolean;
    fetcher?: typeof fetch;
    nowMs: number;
  }>,
): Promise<Result<Readonly<{ link: CostsGoogleSheetLink }>, CostsGoogleSheetSyncError>> {
  const spreadsheetId = extractGoogleSpreadsheetId(input.spreadsheetIdOrUrl);
  if (spreadsheetId === null) {
    return {
      ok: false,
      error: {
        code: "google_sheets_invalid_spreadsheet",
        status: 422,
        detail: "Enter a valid Google Sheets URL or spreadsheet ID.",
      },
    };
  }
  const fetcher = input.fetcher ?? runtimeFetch;
  const auth = await resolveOrganisationGoogleDriveAccess({
    env: input.env,
    scope: input.scope,
    fetcher,
    now: input.nowMs,
  });
  if (!auth.ok) {
    return {
      ok: false,
      error: {
        code: "google_drive_not_connected",
        status: 409,
        detail:
          "Connect Google Drive in Settings › Integrations before linking a Google Sheet.",
      },
    };
  }

  const meta = await readGoogleSpreadsheetMetadata({
    accessToken: auth.value.accessToken,
    spreadsheetId,
    fetcher,
  });
  if (!meta.ok) {
    return {
      ok: false,
      error: {
        code: "google_sheets_api_failed",
        status: 502,
        detail: formatProtocolError(meta.error),
      },
    };
  }

  let lastPushedAt: number | null = null;
  if (input.pushNow) {
    const workbook = buildCostsGoogleSheetWorkbook({
      overview: input.overview,
      title: meta.value.title,
    });
    const pushed = await writeAndFormatWorkbook({
      accessToken: auth.value.accessToken,
      metadata: meta.value,
      workbook,
      clearExisting: true,
      fetcher,
    });
    if (!pushed.ok) return pushed;
    lastPushedAt = input.nowMs;
  }

  const saved = await persistLink(input.env, input.scope.organisationId, input.nowMs, {
    spreadsheetId: meta.value.spreadsheetId,
    spreadsheetUrl: meta.value.spreadsheetUrl,
    title: meta.value.title,
    integrationAccountId: auth.value.integrationAccountId,
    autoPushOnSave: input.autoPushOnSave,
    lastPushedAt,
    lastPulledAt: null,
    lastSyncError: null,
    updatedByUserId: input.userId,
    updatedAt: input.nowMs,
  });
  if (!saved.ok) return saved;
  return { ok: true, value: { link: toPublicLink(saved.value)! } };
}

async function resolveLinkedGoogleDriveAccess(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    userId: UserId;
    fetcher: typeof fetch;
    nowMs: number;
  }>,
): Promise<
  Result<
    Readonly<{
      existing: CostsGoogleSheetLinkRecord;
      accessToken: string;
      integrationAccountId: string;
    }>,
    CostsGoogleSheetSyncError
  >
> {
  const existing = await readLinkRecord(
    input.env,
    input.scope.organisationId,
    input.nowMs,
  );
  if (!existing.ok) return existing;
  if (existing.value === null) {
    return {
      ok: false,
      error: {
        code: "google_sheets_not_linked",
        status: 409,
        detail: "No Google Sheet is linked yet. Create or link a Sheet first.",
      },
    };
  }
  const auth = await resolveOrganisationGoogleDriveAccess({
    env: input.env,
    scope: input.scope,
    preferredIntegrationAccountId: existing.value.integrationAccountId,
    fetcher: input.fetcher,
    now: input.nowMs,
  });
  if (!auth.ok) {
    const detail =
      "Google Drive access expired or disconnected. Reconnect Google Drive in Settings › Integrations.";
    await recordLinkError(
      input.env,
      input.scope.organisationId,
      existing.value,
      detail,
      input.userId,
      input.nowMs,
    );
    return {
      ok: false,
      error: { code: "google_drive_not_connected", status: 409, detail },
    };
  }
  return {
    ok: true,
    value: {
      existing: existing.value,
      accessToken: auth.value.accessToken,
      integrationAccountId: auth.value.integrationAccountId,
    },
  };
}

async function failLinkedProtocolError(
  env: Env,
  organisationId: OrganisationId,
  existing: CostsGoogleSheetLinkRecord,
  error: GoogleSheetsProtocolError,
  userId: UserId,
  nowMs: number,
): Promise<Result<never, CostsGoogleSheetSyncError>> {
  const detail = formatProtocolError(error);
  await recordLinkError(env, organisationId, existing, detail, userId, nowMs);
  return {
    ok: false,
    error: { code: "google_sheets_api_failed", status: 502, detail },
  };
}

export async function pushCostsGoogleSheet(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    overview: CostsOverview;
    userId: UserId;
    fetcher?: typeof fetch;
    nowMs: number;
  }>,
): Promise<
  Result<
    Readonly<{
      link: CostsGoogleSheetLink;
      counts: Readonly<{ products: number; supplies: number; bomLines: number }>;
    }>,
    CostsGoogleSheetSyncError
  >
> {
  const fetcher = input.fetcher ?? runtimeFetch;
  const resolved = await resolveLinkedGoogleDriveAccess({ ...input, fetcher });
  if (!resolved.ok) return resolved;
  const { existing, accessToken, integrationAccountId } = resolved.value;

  const meta = await readGoogleSpreadsheetMetadata({
    accessToken,
    spreadsheetId: existing.spreadsheetId,
    fetcher,
  });
  if (!meta.ok) {
    return failLinkedProtocolError(
      input.env,
      input.scope.organisationId,
      existing,
      meta.error,
      input.userId,
      input.nowMs,
    );
  }

  const workbook = buildCostsGoogleSheetWorkbook({
    overview: input.overview,
    title: meta.value.title,
  });
  const pushed = await writeAndFormatWorkbook({
    accessToken,
    metadata: meta.value,
    workbook,
    clearExisting: true,
    fetcher,
  });
  if (!pushed.ok) {
    await recordLinkError(
      input.env,
      input.scope.organisationId,
      existing,
      pushed.error.detail,
      input.userId,
      input.nowMs,
    );
    return pushed;
  }

  const saved = await persistLink(input.env, input.scope.organisationId, input.nowMs, {
    ...existing,
    spreadsheetUrl: meta.value.spreadsheetUrl,
    title: meta.value.title,
    integrationAccountId,
    lastPushedAt: input.nowMs,
    lastSyncError: null,
    updatedByUserId: input.userId,
    updatedAt: input.nowMs,
  });
  if (!saved.ok) return saved;
  return {
    ok: true,
    value: {
      link: toPublicLink(saved.value)!,
      counts: workbook.counts,
    },
  };
}

export async function pullCostsGoogleSheet(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    overview: CostsOverview;
    userId: UserId;
    controlSessionId: ControlSessionId;
    fetcher?: typeof fetch;
    nowMs: number;
  }>,
): Promise<
  Result<
    Readonly<{
      link: CostsGoogleSheetLink;
      changedCount: number;
      changes: readonly CostsSheetCellChange[];
      skipped: readonly string[];
    }>,
    CostsGoogleSheetSyncError
  >
> {
  const fetcher = input.fetcher ?? runtimeFetch;
  const resolved = await resolveLinkedGoogleDriveAccess({ ...input, fetcher });
  if (!resolved.ok) return resolved;
  const { existing, accessToken, integrationAccountId } = resolved.value;

  const read = await batchReadGoogleSheetValues({
    accessToken,
    spreadsheetId: existing.spreadsheetId,
    ranges: EDITABLE_PULL_TABS.map((tab) => `${tab}!A1:S500`),
    fetcher,
  });
  if (!read.ok) {
    return failLinkedProtocolError(
      input.env,
      input.scope.organisationId,
      existing,
      read.error,
      input.userId,
      input.nowMs,
    );
  }

  const diff = diffCostsGoogleSheetIntoDraftChanges({
    overview: input.overview,
    sheets: read.value,
  });

  if (diff.changes.length > 0) {
    try {
      const organisation = await requireActiveOrganisationActor<KitchenOrganisationActor>({
        env: input.env,
        organisationId: input.scope.organisationId,
        now: input.nowMs,
      });
      const applied = await organisation.applyCostsSheetPullChanges({
        organisationId: input.scope.organisationId,
        changes: diff.changes,
        userId: input.userId,
        controlSessionId: input.controlSessionId,
        deadlineAt: input.nowMs + 30_000,
      });
      if (!applied.ok) {
        return {
          ok: false,
          error: {
            code: "costs_sheet_unavailable",
            status: 409,
            detail: `Could not apply pulled changes to draft (${applied.error.code}).`,
          },
        };
      }
    } catch {
      return {
        ok: false,
        error: {
          code: "costs_sheet_unavailable",
          status: 503,
          detail: "Costs draft room is unavailable. Try again.",
        },
      };
    }
  }

  const saved = await persistLink(input.env, input.scope.organisationId, input.nowMs, {
    ...existing,
    integrationAccountId,
    lastPulledAt: input.nowMs,
    lastSyncError: null,
    updatedByUserId: input.userId,
    updatedAt: input.nowMs,
  });
  if (!saved.ok) return saved;
  return {
    ok: true,
    value: {
      link: toPublicLink(saved.value)!,
      changedCount: diff.changes.length,
      changes: diff.changes,
      skipped: diff.skipped,
    },
  };
}

export async function updateCostsGoogleSheetSettings(
  input: Readonly<{
    env: Env;
    organisationId: OrganisationId;
    userId: UserId;
    autoPushOnSave?: boolean;
    unlink?: boolean;
    nowMs: number;
  }>,
): Promise<Result<Readonly<{ link: CostsGoogleSheetLink | null }>, CostsGoogleSheetSyncError>> {
  try {
    const organisation = await requireActiveOrganisationActor<KitchenOrganisationActor>({
      env: input.env,
      organisationId: input.organisationId,
      now: input.nowMs,
    });
    if (input.unlink === true) {
      await organisation.clearCostsGoogleSheetLink({
        organisationId: input.organisationId,
      });
      return { ok: true, value: { link: null } };
    }
    const existing = await organisation.readCostsGoogleSheetLink({
      organisationId: input.organisationId,
    });
    if (!existing.ok || existing.value === null) {
      return {
        ok: false,
        error: {
          code: "google_sheets_not_linked",
          status: 409,
          detail: "No Google Sheet is linked.",
        },
      };
    }
    const saved = await organisation.saveCostsGoogleSheetLink({
      organisationId: input.organisationId,
      record: {
        ...existing.value,
        autoPushOnSave:
          input.autoPushOnSave !== undefined
            ? input.autoPushOnSave
            : existing.value.autoPushOnSave,
        updatedByUserId: input.userId,
        updatedAt: input.nowMs,
      },
    });
    if (!saved.ok) {
      return {
        ok: false,
        error: {
          code: "costs_sheet_unavailable",
          status: 503,
          detail: "Could not save Google Sheets settings.",
        },
      };
    }
    return { ok: true, value: { link: toPublicLink(saved.value) } };
  } catch {
    return {
      ok: false,
      error: {
        code: "costs_sheet_unavailable",
        status: 503,
        detail: "Costs sheet service is unavailable.",
      },
    };
  }
}

/**
 * Best-effort automatic push triggered immediately after Save changes commits
 * in Pantry when a Google Sheet is linked with `autoPushOnSave === true`.
 * Never throws or fails the committed Pantry save.
 */
export async function autoPushCostsGoogleSheetOnSave(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    adminClient: CommerceAdminClient;
    entityPlaneClient: CommerceEntityPlaneClient;
    merchantId: string;
    userId: UserId;
    canEditPrices: boolean;
    fetcher?: typeof fetch;
    nowMs: number;
  }>,
): Promise<Readonly<{ pushed: boolean; error: string | null }>> {
  const existing = await readLinkRecord(
    input.env,
    input.scope.organisationId,
    input.nowMs,
  );
  if (!existing.ok || existing.value === null || !existing.value.autoPushOnSave) {
    return { pushed: false, error: null };
  }
  try {
    const freshOverview = await readCostsOverview({
      adminClient: input.adminClient,
      entityPlaneClient: input.entityPlaneClient,
      organisationId: String(input.scope.organisationId),
      merchantId: input.merchantId,
      nowMs: input.nowMs,
      db: input.scope.database,
      canEditPrices: input.canEditPrices,
      commerceBaseUrl: input.env.COMMERCE_BASE_URL,
    });
    if (!freshOverview.ok) {
      return { pushed: false, error: "Could not reload saved overview for Google Sheets sync." };
    }
    const pushed = await pushCostsGoogleSheet({
      env: input.env,
      scope: input.scope,
      overview: freshOverview.value,
      userId: input.userId,
      ...(input.fetcher !== undefined ? { fetcher: input.fetcher } : {}),
      nowMs: input.nowMs,
    });
    if (!pushed.ok) {
      return { pushed: false, error: pushed.error.detail };
    }
    return { pushed: true, error: null };
  } catch (error) {
    const detail =
      error instanceof Error ? error.message : "Google Sheets sync failed.";
    traceWarn("commerce.costs_google_sheets_autopush_failed", {
      requestId: newRequestId(),
      organisationId: input.scope.organisationId,
      detail,
    });
    return { pushed: false, error: detail };
  }
}

async function writeAndFormatWorkbook(
  input: Readonly<{
    accessToken: string;
    metadata: GoogleSpreadsheetMetadata;
    workbook: ReturnType<typeof buildCostsGoogleSheetWorkbook>;
    clearExisting: boolean;
    fetcher: typeof fetch;
  }>,
): Promise<Result<void, CostsGoogleSheetSyncError>> {
  const sheetIds: Record<string, number> = { ...input.metadata.sheetIdsByTitle };
  const missingTabs = COSTS_GOOGLE_SHEET_TABS.filter(
    (tab) => sheetIds[tab] === undefined,
  );
  if (missingTabs.length > 0) {
    const added = await batchUpdateGoogleSpreadsheet({
      accessToken: input.accessToken,
      spreadsheetId: input.metadata.spreadsheetId,
      requests: missingTabs.map((title) => ({
        addSheet: { properties: { title } },
      })),
      fetcher: input.fetcher,
    });
    if (!added.ok) {
      return {
        ok: false,
        error: {
          code: "google_sheets_api_failed",
          status: 502,
          detail: formatProtocolError(added.error),
        },
      };
    }
    const refreshed = await readGoogleSpreadsheetMetadata({
      accessToken: input.accessToken,
      spreadsheetId: input.metadata.spreadsheetId,
      fetcher: input.fetcher,
    });
    if (!refreshed.ok) {
      return {
        ok: false,
        error: {
          code: "google_sheets_api_failed",
          status: 502,
          detail: formatProtocolError(refreshed.error),
        },
      };
    }
    Object.assign(sheetIds, refreshed.value.sheetIdsByTitle);
  }

  if (input.clearExisting) {
    const cleared = await batchClearGoogleSheetRanges({
      accessToken: input.accessToken,
      spreadsheetId: input.metadata.spreadsheetId,
      ranges: COSTS_GOOGLE_SHEET_TABS.map((tab) => `${tab}!A1:Z1000`),
      fetcher: input.fetcher,
    });
    if (!cleared.ok) {
      return {
        ok: false,
        error: {
          code: "google_sheets_api_failed",
          status: 502,
          detail: formatProtocolError(cleared.error),
        },
      };
    }
  }

  const written = await batchWriteGoogleSheetValues({
    accessToken: input.accessToken,
    spreadsheetId: input.metadata.spreadsheetId,
    data: input.workbook.tabs.map((tab) => ({
      range: `${tab.title}!A1`,
      values: tab.rows,
    })),
    fetcher: input.fetcher,
  });
  if (!written.ok) {
    return {
      ok: false,
      error: {
        code: "google_sheets_api_failed",
        status: 502,
        detail: formatProtocolError(written.error),
      },
    };
  }

  const sheetIdMap = Object.fromEntries(
    COSTS_GOOGLE_SHEET_TABS.map((tab) => [tab, sheetIds[tab] ?? 0]),
  ) as Record<CostsGoogleSheetTab, number>;

  const formatted = await batchUpdateGoogleSpreadsheet({
    accessToken: input.accessToken,
    spreadsheetId: input.metadata.spreadsheetId,
    requests: buildCostsGoogleSheetFormatRequests(input.workbook, sheetIdMap),
    fetcher: input.fetcher,
  });
  if (!formatted.ok) {
    // Values are already written; log format failure without aborting sync.
    traceWarn("commerce.costs_google_sheets_format_failed", {
      requestId: newRequestId(),
      spreadsheetId: input.metadata.spreadsheetId,
      detail: formatProtocolError(formatted.error),
    });
  }
  return { ok: true, value: undefined };
}

async function readLinkRecord(
  env: Env,
  organisationId: OrganisationId,
  nowMs: number,
): Promise<Result<CostsGoogleSheetLinkRecord | null, CostsGoogleSheetSyncError>> {
  try {
    const organisation = await requireActiveOrganisationActor<KitchenOrganisationActor>({
      env,
      organisationId,
      now: nowMs,
    });
    const read = await organisation.readCostsGoogleSheetLink({ organisationId });
    if (!read.ok) {
      return {
        ok: false,
        error: {
          code: "costs_sheet_unavailable",
          status: 503,
          detail: "Costs sheet actor is unavailable.",
        },
      };
    }
    return { ok: true, value: read.value };
  } catch {
    return {
      ok: false,
      error: {
        code: "costs_sheet_unavailable",
        status: 503,
        detail: "Costs sheet actor is unavailable.",
      },
    };
  }
}

async function persistLink(
  env: Env,
  organisationId: OrganisationId,
  nowMs: number,
  record: CostsGoogleSheetLinkRecord,
): Promise<Result<CostsGoogleSheetLinkRecord, CostsGoogleSheetSyncError>> {
  try {
    const organisation = await requireActiveOrganisationActor<KitchenOrganisationActor>({
      env,
      organisationId,
      now: nowMs,
    });
    const saved = await organisation.saveCostsGoogleSheetLink({
      organisationId,
      record,
    });
    if (!saved.ok) {
      return {
        ok: false,
        error: {
          code: "costs_sheet_unavailable",
          status: 503,
          detail: "Could not save Google Sheet link.",
        },
      };
    }
    return { ok: true, value: saved.value };
  } catch {
    return {
      ok: false,
      error: {
        code: "costs_sheet_unavailable",
        status: 503,
        detail: "Could not save Google Sheet link.",
      },
    };
  }
}

async function recordLinkError(
  env: Env,
  organisationId: OrganisationId,
  existing: CostsGoogleSheetLinkRecord,
  detail: string,
  userId: UserId,
  nowMs: number,
): Promise<void> {
  await persistLink(env, organisationId, nowMs, {
    ...existing,
    lastSyncError: detail.slice(0, 300),
    updatedByUserId: userId,
    updatedAt: nowMs,
  });
}
