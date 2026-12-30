import { requireActiveOrganisationActorAtPlacement } from "@kiji-kinetics/actor-runtime/actors/actor-router";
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
} from "@kiji-kinetics/agent/provider-adapters/google-sheets";
import {
  readActiveGoogleDriveAccount,
  resolveOrganisationGoogleDriveAccess,
} from "@kiji-kinetics/agent/provider-workflows/file-context-credential";
import type {
  CostsGoogleSheetLink,
  CostsOverview,
} from "@kiji-kinetics/kitchen-control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { Result } from "@kiji-kinetics/kernel/result";
import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { CostsSheetCellChange } from "@kiji-kinetics/costs-sheet-crdt";
import type {
  CostsGoogleSheetLinkRecord,
  CostsSheetChanged,
} from "../actors/costs-sheet-draft";
import type { KitchenOrganisationActor } from "../actors/organisation-kitchen-rpc";
import { readCostsOverview } from "../cost-commands";
import { saveCostsSheet } from "../costs-sheet-save";
import { buildCostsGoogleSheetFormatRequests } from "./format";
import {
  COSTS_GOOGLE_SHEET_TABS,
  buildCostsGoogleSheetWorkbook,
  diffCostsGoogleSheetIntoDraftChanges,
  type CostsGoogleSheetTab,
  type CostsGoogleSheetWorkbook,
} from "./workbook";

/**
 * Write tabs in dependency order so wider data tabs (Menu has 30 columns,
 * A..AD) expand past Google Sheets' 26-column default before summary tabs
 * parse formulas referencing Menu!AA..AD.
 */
const TAB_WRITE_ORDER: readonly CostsGoogleSheetTab[] = [
  "Supplies",
  "Weekly",
  "BOM",
  "Menu",
  "Forecast_12w",
  "Assumptions",
  "Income_Statement",
];

/**
 * The tabs that a pull reads. Income_Statement and BOM are read-only outputs
 * computed from the five editable tabs.
 */
const EDITABLE_PULL_TABS: readonly CostsGoogleSheetTab[] = [
  "Assumptions",
  "Menu",
  "Weekly",
  "Supplies",
  "Forecast_12w",
];

const SYNC_ERROR_LENGTH = 300;

export type CostsGoogleSheetSyncError = Readonly<{
  code:
    | "google_drive_not_connected"
    | "google_sheets_invalid_spreadsheet"
    | "google_sheets_not_linked"
    | "google_sheets_api_failed"
    | "commerce_unavailable"
    | "commerce_scope_mismatch"
    | "costs_sheet_access_ended"
    | "costs_sheet_unavailable";
  status: number;
  detail: string;
  /** Set when Google answered that the Sheet is not there or not open to Pantry. */
  noAccess?: true;
}>;

/**
 * Writes the pulled cells into the shared draft as one change. `ended`: the
 * person may no longer change the draft. `unavailable`: the room refused
 * before a write.
 */
export type CostsSheetPullWrite = (
  changes: readonly CostsSheetCellChange[],
) => Promise<Result<CostsSheetChanged, "ended" | "unavailable">>;

/** The reads of the saved Costs & margins model, as `readCostsOverview` takes them. */
export type CostsOverviewSource = Parameters<typeof readCostsOverview>[0];

/** One person's sync: the Organisation, the person and the saved model's reads. */
export type CostsGoogleSheetContext = Readonly<{
  env: Env;
  scope: OrganisationExecutionScope;
  userId: UserId;
  overview: CostsOverviewSource;
  nowMs: number;
  fetcher?: typeof fetch;
}>;

/** A Sheets action of the Costs & margins page or of the chat agent. */
export type CostsGoogleSheetAction =
  | Readonly<{ kind: "google_sheets_create"; title: string | null }>
  | Readonly<{
      kind: "google_sheets_link";
      spreadsheet: string;
      pushNow: boolean;
      autoPushOnSave: boolean;
    }>
  | Readonly<{ kind: "google_sheets_push" }>
  | Readonly<{
      kind: "google_sheets_pull";
      write: CostsSheetPullWrite;
    }>
  | Readonly<{
      kind: "google_sheets_settings";
      autoPushOnSave: boolean | null;
      unlink: boolean;
    }>;

export type CostsGoogleSheetActionResult = Readonly<{
  link: CostsGoogleSheetLink | null;
  counts?: CostsGoogleSheetWorkbook["counts"];
  changedCount?: number;
  skippedCount?: number;
  /** The change of the draft that a pull made: its undo takes it. */
  draft?: CostsSheetChanged;
}>;

type SyncResult<T> = Result<T, CostsGoogleSheetSyncError>;

type LinkedAccess = Readonly<{
  existing: CostsGoogleSheetLinkRecord;
  accessToken: string;
  integrationAccountId: string;
}>;

/**
 * The Costs & margins page: the saved model and the state of its Google
 * Sheet link. The link is null when the Organisation Actor does not answer:
 * the page still shows the model. The read writes nothing.
 */
export async function readCostsPage(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    overview: CostsOverviewSource;
  }>,
): Promise<SyncResult<CostsOverview>> {
  const [overview, driveAccount, link] = await Promise.all([
    loadOverview(input.overview),
    readActiveGoogleDriveAccount(
      input.scope.database,
      input.scope.organisationId,
    ),
    readLink(input.env, input.scope, input.overview.nowMs),
  ]);
  if (!overview.ok) return overview;
  return {
    ok: true,
    value: {
      ...overview.value,
      googleSheet: {
        driveConnected: driveAccount !== null,
        driveAccountEmail: driveAccount?.displayName ?? null,
        link: link.ok ? publicLink(link.value) : null,
      },
    },
  };
}

/** Runs one Sheets action for the person of the context. */
export async function runCostsGoogleSheetAction(
  context: CostsGoogleSheetContext,
  action: CostsGoogleSheetAction,
): Promise<SyncResult<CostsGoogleSheetActionResult>> {
  switch (action.kind) {
    case "google_sheets_create":
      return createSheet(context, action.title);
    case "google_sheets_link":
      return linkSheet(context, action);
    case "google_sheets_push":
      return pushSheet(context);
    case "google_sheets_pull":
      return pullSheet(context, action.write);
    case "google_sheets_settings":
      return changeSettings(context, action.autoPushOnSave, action.unlink);
  }
}

/**
 * Save changes of the page. After the save commits, a linked Sheet with
 * auto-push gets the saved model. A failed push does not undo the save: the
 * result names the failure, and the link keeps it for the Sheets popover.
 */
export async function saveCostsSheetAndPushGoogleSheet(
  save: Parameters<typeof saveCostsSheet>[0],
  context: CostsGoogleSheetContext,
): ReturnType<typeof saveCostsSheet> {
  const saved = await saveCostsSheet(save);
  if (!saved.ok) return saved;
  const link = await readLink(context.env, context.scope, context.nowMs);
  if (!link.ok || link.value === null || !link.value.autoPushOnSave) {
    return saved;
  }
  const pushed = await pushSheet(context).catch(
    (error: unknown): SyncResult<never> => {
      const detail =
        error instanceof Error ? error.message : "Google Sheets sync failed.";
      traceWarn("commerce.costs_google_sheets_autopush_failed", {
        requestId: newRequestId(),
        organisationId: context.scope.organisationId,
        detail,
      });
      return {
        ok: false,
        error: { code: "google_sheets_api_failed", status: 502, detail },
      };
    },
  );
  return {
    ok: true,
    value: pushed.ok
      ? { ...saved.value, googleSheetPushed: true }
      : { ...saved.value, googleSheetSyncError: pushed.error.detail },
  };
}

async function createSheet(
  context: CostsGoogleSheetContext,
  title: string | null,
): Promise<SyncResult<CostsGoogleSheetActionResult>> {
  const fetcher = context.fetcher ?? runtimeFetch;
  const access = await driveAccess(context, null);
  if (!access.ok) return access;
  const overview = await loadOverview(context.overview);
  if (!overview.ok) return overview;
  const workbook = buildCostsGoogleSheetWorkbook({
    overview: overview.value,
    ...(title !== null ? { title } : {}),
  });
  const created = await createGoogleSpreadsheet({
    accessToken: access.value.accessToken,
    title: workbook.title,
    sheetTitles: COSTS_GOOGLE_SHEET_TABS,
    fetcher,
  });
  if (!created.ok) return sheetsFailure(created.error);
  const written = await writeWorkbook(
    access.value.accessToken,
    created.value,
    workbook,
    false,
    fetcher,
  );
  if (!written.ok) return written;
  return saveLink(
    context,
    {
      spreadsheetId: created.value.spreadsheetId,
      spreadsheetUrl: created.value.spreadsheetUrl,
      title: created.value.title,
      integrationAccountId: access.value.integrationAccountId,
      autoPushOnSave: true,
      lastPushedAt: context.nowMs,
      lastPulledAt: null,
      lastSyncError: null,
      updatedByUserId: context.userId,
      updatedAt: context.nowMs,
    },
    workbook.counts,
  );
}

async function linkSheet(
  context: CostsGoogleSheetContext,
  action: Variant<CostsGoogleSheetAction, "google_sheets_link">,
): Promise<SyncResult<CostsGoogleSheetActionResult>> {
  const spreadsheetId = extractGoogleSpreadsheetId(action.spreadsheet);
  if (spreadsheetId === null) {
    return failure(
      "google_sheets_invalid_spreadsheet",
      422,
      "Enter a valid Google Sheets URL or spreadsheet ID.",
    );
  }
  const fetcher = context.fetcher ?? runtimeFetch;
  const access = await driveAccess(context, null);
  if (!access.ok) return access;
  const meta = await readGoogleSpreadsheetMetadata({
    accessToken: access.value.accessToken,
    spreadsheetId,
    fetcher,
  });
  if (!meta.ok) return sheetsFailure(meta.error);
  let counts: CostsGoogleSheetWorkbook["counts"] | undefined;
  if (action.pushNow) {
    const pushed = await pushWorkbook(
      context,
      access.value.accessToken,
      meta.value,
      fetcher,
    );
    if (!pushed.ok) return pushed;
    counts = pushed.value;
  }
  return saveLink(
    context,
    {
      spreadsheetId: meta.value.spreadsheetId,
      spreadsheetUrl: meta.value.spreadsheetUrl,
      title: meta.value.title,
      integrationAccountId: access.value.integrationAccountId,
      autoPushOnSave: action.autoPushOnSave,
      lastPushedAt: action.pushNow ? context.nowMs : null,
      lastPulledAt: null,
      lastSyncError: null,
      updatedByUserId: context.userId,
      updatedAt: context.nowMs,
    },
    counts,
  );
}

async function pushSheet(
  context: CostsGoogleSheetContext,
): Promise<SyncResult<CostsGoogleSheetActionResult>> {
  const fetcher = context.fetcher ?? runtimeFetch;
  const linked = await linkedAccess(context);
  if (!linked.ok) return linked;
  const { existing, accessToken, integrationAccountId } = linked.value;
  const meta = await readGoogleSpreadsheetMetadata({
    accessToken,
    spreadsheetId: existing.spreadsheetId,
    fetcher,
  });
  if (!meta.ok) {
    return recordSyncError(context, existing, sheetsFailure(meta.error).error);
  }
  const pushed = await pushWorkbook(context, accessToken, meta.value, fetcher);
  if (!pushed.ok) return recordSyncError(context, existing, pushed.error);
  return saveLink(
    context,
    {
      ...existing,
      spreadsheetUrl: meta.value.spreadsheetUrl,
      title: meta.value.title,
      integrationAccountId,
      lastPushedAt: context.nowMs,
      lastSyncError: null,
      updatedByUserId: context.userId,
      updatedAt: context.nowMs,
    },
    pushed.value,
  );
}

async function pullSheet(
  context: CostsGoogleSheetContext,
  write: CostsSheetPullWrite,
): Promise<SyncResult<CostsGoogleSheetActionResult>> {
  const linked = await linkedAccess(context);
  if (!linked.ok) return linked;
  const { existing, accessToken, integrationAccountId } = linked.value;
  const read = await batchReadGoogleSheetValues({
    accessToken,
    spreadsheetId: existing.spreadsheetId,
    ranges: EDITABLE_PULL_TABS.map((tab) => `${tab}!A1:S500`),
    fetcher: context.fetcher ?? runtimeFetch,
  });
  if (!read.ok) {
    return recordSyncError(context, existing, sheetsFailure(read.error).error);
  }
  const overview = await loadOverview(context.overview);
  if (!overview.ok) return overview;
  const diff = diffCostsGoogleSheetIntoDraftChanges({
    overview: overview.value,
    sheets: read.value,
  });
  // A Sheet that matches the saved model changes nothing in the draft.
  const written = await write(diff.changes);
  if (!written.ok)
    return written.error === "ended"
      ? failure(
          "costs_sheet_access_ended",
          403,
          "Your access to the costs sheet ended. Nothing more changed.",
        )
      : failure(
          "costs_sheet_unavailable",
          409,
          "The costs sheet did not take the pulled cells.",
        );
  return saveLink(
    context,
    {
      ...existing,
      integrationAccountId,
      lastPulledAt: context.nowMs,
      lastSyncError: null,
      updatedByUserId: context.userId,
      updatedAt: context.nowMs,
    },
    undefined,
    {
      changedCount: diff.changes.length,
      skippedCount: diff.skippedCount,
      draft: written.value,
    },
  );
}

async function changeSettings(
  context: CostsGoogleSheetContext,
  autoPushOnSave: boolean | null,
  unlink: boolean,
): Promise<SyncResult<CostsGoogleSheetActionResult>> {
  if (unlink) {
    const removed = await writeLink(context, null);
    return removed.ok ? { ok: true, value: { link: null } } : removed;
  }
  const existing = await readLink(context.env, context.scope, context.nowMs);
  if (!existing.ok) return existing;
  if (existing.value === null) return notLinked();
  // A setting that does not change writes nothing.
  if (
    autoPushOnSave === null ||
    autoPushOnSave === existing.value.autoPushOnSave
  ) {
    return { ok: true, value: { link: publicLink(existing.value) } };
  }
  return saveLink(context, {
    ...existing.value,
    autoPushOnSave,
    updatedByUserId: context.userId,
    updatedAt: context.nowMs,
  });
}

/** Writes the saved model into the Sheet, and gives the counts of its rows. */
async function pushWorkbook(
  context: CostsGoogleSheetContext,
  accessToken: string,
  metadata: GoogleSpreadsheetMetadata,
  fetcher: typeof fetch,
): Promise<SyncResult<CostsGoogleSheetWorkbook["counts"]>> {
  const overview = await loadOverview(context.overview);
  if (!overview.ok) return overview;
  const workbook = buildCostsGoogleSheetWorkbook({
    overview: overview.value,
    title: metadata.title,
  });
  const written = await writeWorkbook(
    accessToken,
    metadata,
    workbook,
    true,
    fetcher,
  );
  return written.ok ? { ok: true, value: workbook.counts } : written;
}

async function writeWorkbook(
  accessToken: string,
  metadata: GoogleSpreadsheetMetadata,
  workbook: CostsGoogleSheetWorkbook,
  clearExisting: boolean,
  fetcher: typeof fetch,
): Promise<SyncResult<null>> {
  const spreadsheetId = metadata.spreadsheetId;
  const sheetIds: Record<string, number> = { ...metadata.sheetIdsByTitle };
  const missingTabs = COSTS_GOOGLE_SHEET_TABS.filter(
    (tab) => sheetIds[tab] === undefined,
  );
  if (missingTabs.length > 0) {
    const added = await batchUpdateGoogleSpreadsheet({
      accessToken,
      spreadsheetId,
      requests: missingTabs.map((title) => ({
        addSheet: { properties: { title } },
      })),
      fetcher,
    });
    if (!added.ok) return sheetsFailure(added.error);
    const refreshed = await readGoogleSpreadsheetMetadata({
      accessToken,
      spreadsheetId,
      fetcher,
    });
    if (!refreshed.ok) return sheetsFailure(refreshed.error);
    Object.assign(sheetIds, refreshed.value.sheetIdsByTitle);
  }
  if (clearExisting) {
    const cleared = await batchClearGoogleSheetRanges({
      accessToken,
      spreadsheetId,
      ranges: COSTS_GOOGLE_SHEET_TABS.map((tab) => `${tab}!A1:AE1000`),
      fetcher,
    });
    if (!cleared.ok) return sheetsFailure(cleared.error);
  }
  const tabsByTitle = new Map(workbook.tabs.map((tab) => [tab.title, tab]));
  const orderedTabs = TAB_WRITE_ORDER.flatMap((title) => {
    const tab = tabsByTitle.get(title);
    return tab !== undefined ? [tab] : [];
  });
  const written = await batchWriteGoogleSheetValues({
    accessToken,
    spreadsheetId,
    data: orderedTabs.map((tab) => ({
      range: `${tab.title}!A1`,
      values: tab.rows,
    })),
    fetcher,
  });
  if (!written.ok) return sheetsFailure(written.error);
  const sheetIdMap = Object.fromEntries(
    COSTS_GOOGLE_SHEET_TABS.map((tab) => [tab, sheetIds[tab] ?? 0]),
  ) as Record<CostsGoogleSheetTab, number>;
  const formatted = await batchUpdateGoogleSpreadsheet({
    accessToken,
    spreadsheetId,
    requests: buildCostsGoogleSheetFormatRequests(workbook, sheetIdMap),
    fetcher,
  });
  if (!formatted.ok) {
    // The values are written; a Sheet without the styles still computes.
    traceWarn("commerce.costs_google_sheets_format_failed", {
      requestId: newRequestId(),
      spreadsheetId,
      detail: protocolErrorText(formatted.error),
    });
  }
  return { ok: true, value: null };
}

async function driveAccess(
  context: CostsGoogleSheetContext,
  preferredIntegrationAccountId: string | null,
): Promise<
  SyncResult<Readonly<{ accessToken: string; integrationAccountId: string }>>
> {
  const access = await resolveOrganisationGoogleDriveAccess({
    env: context.env,
    scope: context.scope,
    preferredIntegrationAccountId,
    fetcher: context.fetcher ?? runtimeFetch,
    now: context.nowMs,
  });
  return access.ok
    ? { ok: true, value: access.value }
    : failure(
        "google_drive_not_connected",
        409,
        "Connect Google Drive in Settings › Integrations, or reconnect it, before you sync with Google Sheets.",
      );
}

async function linkedAccess(
  context: CostsGoogleSheetContext,
): Promise<SyncResult<LinkedAccess>> {
  const existing = await readLink(context.env, context.scope, context.nowMs);
  if (!existing.ok) return existing;
  if (existing.value === null) return notLinked();
  const access = await driveAccess(
    context,
    existing.value.integrationAccountId,
  );
  if (!access.ok) return recordSyncError(context, existing.value, access.error);
  return {
    ok: true,
    value: {
      existing: existing.value,
      accessToken: access.value.accessToken,
      integrationAccountId: access.value.integrationAccountId,
    },
  };
}

async function loadOverview(
  source: CostsOverviewSource,
): Promise<SyncResult<CostsOverview>> {
  const overview = await readCostsOverview(source);
  if (overview.ok) return overview;
  return overview.error.code === "commerce_scope_mismatch"
    ? failure(
        "commerce_scope_mismatch",
        502,
        "Commerce answered for another shop.",
      )
    : failure(
        "commerce_unavailable",
        503,
        "Commerce is unavailable. Try again.",
      );
}

async function organisationActor(
  env: Env,
  scope: OrganisationExecutionScope,
  nowMs: number,
): Promise<SyncResult<DurableObjectStub<KitchenOrganisationActor>>> {
  try {
    return {
      ok: true,
      value:
        await requireActiveOrganisationActorAtPlacement<KitchenOrganisationActor>(
          {
            env,
            organisationId: scope.organisationId,
            placement: scope.placement,
            now: nowMs,
          },
        ),
    };
  } catch {
    return costsSheetUnavailable();
  }
}

/** The link of the Costs & margins page as a person reads it, or null. */
export async function readCostsGoogleSheetLink(
  context: Pick<CostsGoogleSheetContext, "env" | "scope" | "nowMs">,
): Promise<SyncResult<CostsGoogleSheetLink | null>> {
  const link = await readLink(context.env, context.scope, context.nowMs);
  return link.ok ? { ok: true, value: publicLink(link.value) } : link;
}

async function readLink(
  env: Env,
  scope: OrganisationExecutionScope,
  nowMs: number,
): Promise<SyncResult<CostsGoogleSheetLinkRecord | null>> {
  const organisation = await organisationActor(env, scope, nowMs);
  if (!organisation.ok) return organisation;
  const read = await organisation.value
    .readCostsGoogleSheetLink({ organisationId: scope.organisationId })
    .catch(() => null);
  return read !== null && read.ok
    ? { ok: true, value: read.value }
    : costsSheetUnavailable();
}

async function writeLink(
  context: CostsGoogleSheetContext,
  record: CostsGoogleSheetLinkRecord | null,
): Promise<SyncResult<null>> {
  const organisation = await organisationActor(
    context.env,
    context.scope,
    context.nowMs,
  );
  if (!organisation.ok) return organisation;
  const written = await organisation.value
    .writeCostsGoogleSheetLink({
      organisationId: context.scope.organisationId,
      record,
    })
    .catch(() => null);
  return written !== null && written.ok
    ? { ok: true, value: null }
    : costsSheetUnavailable();
}

async function saveLink(
  context: CostsGoogleSheetContext,
  record: CostsGoogleSheetLinkRecord,
  counts?: CostsGoogleSheetWorkbook["counts"],
  pulled?: Readonly<{
    changedCount: number;
    skippedCount: number;
    draft: CostsSheetChanged;
  }>,
): Promise<SyncResult<CostsGoogleSheetActionResult>> {
  const written = await writeLink(context, record);
  if (!written.ok) return written;
  return {
    ok: true,
    value: {
      link: publicLink(record),
      ...(counts !== undefined ? { counts } : {}),
      ...pulled,
    },
  };
}

/** Keeps the failure on the link for the Sheets popover, then returns it. */
async function recordSyncError(
  context: CostsGoogleSheetContext,
  existing: CostsGoogleSheetLinkRecord,
  error: CostsGoogleSheetSyncError,
): Promise<SyncResult<never>> {
  const detail = error.detail.slice(0, SYNC_ERROR_LENGTH);
  if (existing.lastSyncError !== detail) {
    await writeLink(context, {
      ...existing,
      lastSyncError: detail,
      updatedByUserId: context.userId,
      updatedAt: context.nowMs,
    });
  }
  return { ok: false, error };
}

function publicLink(
  record: CostsGoogleSheetLinkRecord | null,
): CostsGoogleSheetLink | null {
  if (record === null) return null;
  return {
    spreadsheetId: record.spreadsheetId,
    spreadsheetUrl: record.spreadsheetUrl,
    title: record.title,
    autoPushOnSave: record.autoPushOnSave,
    lastPushedAt: isoTime(record.lastPushedAt),
    lastPulledAt: isoTime(record.lastPulledAt),
    lastSyncError: record.lastSyncError,
  };
}

function isoTime(epochMs: number | null): string | null {
  return epochMs === null ? null : new Date(epochMs).toISOString();
}

function protocolErrorText(error: GoogleSheetsProtocolError): string {
  switch (error.code) {
    case "gsheets_transport_unavailable":
      return "Pantry could not reach Google Sheets. Try again.";
    case "gsheets_response_invalid":
      return "Google Sheets returned an answer that Pantry cannot read.";
    case "gsheets_http_rejected":
      if (error.status === 403) {
        return error.detail !== null
          ? `Google Sheets refused access (403): ${error.detail}`
          : "Google Sheets refused access. Check that the Google Sheets API is on, and reconnect Google Drive.";
      }
      if (error.status === 404) {
        return "Google Sheets cannot find the Sheet, or Pantry has no drive.file access to it.";
      }
      return error.detail !== null
        ? `Google Sheets refused the request (${error.status}): ${error.detail}`
        : `Google Sheets refused the request (${error.status}).`;
  }
}

function sheetsFailure(
  error: GoogleSheetsProtocolError,
): Readonly<{ ok: false; error: CostsGoogleSheetSyncError }> {
  const failed = failure(
    "google_sheets_api_failed",
    502,
    protocolErrorText(error),
  );
  return error.code === "gsheets_http_rejected" &&
    (error.status === 403 || error.status === 404)
    ? { ok: false, error: { ...failed.error, noAccess: true } }
    : failed;
}

function notLinked() {
  return failure(
    "google_sheets_not_linked",
    409,
    "No Google Sheet is linked. Create or link a Sheet first.",
  );
}

function costsSheetUnavailable() {
  return failure(
    "costs_sheet_unavailable",
    503,
    "The costs sheet is unavailable. Try again.",
  );
}

function failure(
  code: CostsGoogleSheetSyncError["code"],
  status: number,
  detail: string,
): Readonly<{ ok: false; error: CostsGoogleSheetSyncError }> {
  return { ok: false, error: { code, status, detail } };
}
