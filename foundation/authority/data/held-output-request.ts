import type {
  OrganisationDatabase,
  OrganisationDatabaseSession,
} from "@kiji-kinetics/kernel/database-handles";
import type { RequestAuthority } from "@kiji-kinetics/contracts";
import {
  parseHeldEffectAction,
  type HeldEffectAction,
} from "@kiji-kinetics/control-api";
import { isNonNegativeInteger, isRecord } from "@kiji-kinetics/std";

import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { parseStoredRequestAuthority } from "../request-authority";
import type { Result } from "@kiji-kinetics/kernel/result";

type HeldOutputStatus =
  | Readonly<{ status: "pending" }>
  | (Ended &
      Readonly<{
        status: "allowed" | "denied";
        decidedByUserId: string;
      }>)
  | (Ended & Readonly<{ status: "expired" }>);

type Ended = Readonly<{
  decidedAt: number;
  releasedAt: number | null;
}>;

type HeldSubject =
  | Readonly<{ subject: "output"; outputId: string }>
  | Readonly<{ subject: "effect"; effect: HeldEffect }>;

export type HeldOutputReason =
  "private_source" | "outside_organisation" | "outside_written";

export type HeldEffect = Readonly<{
  sessionId: string;
  authorityPartitionDigest: string;
  capabilityId: string;
  integrationAccountId: string;
  resourceScope: string;
  consumedAt: number | null;
  action: Readonly<{ digest: string; view: HeldEffectAction }> | null;
}>;

type HeldRequestFacts = Readonly<{
  requestId: string;
  caseId: string | null;
  connectorId: string | null;
  channelId: string | null;
  reason: HeldOutputReason;
  requesterPersonId: string | null;
  requestAuthority: RequestAuthority;
  flowLabelJson: string;
  createdAt: number;
}>;

export type HeldOutputRequest = HeldRequestFacts &
  Readonly<{ organisationId: string }> &
  HeldSubject &
  HeldOutputStatus;

export type EndedHeldOutputRequest = Exclude<
  HeldOutputRequest,
  Readonly<{ status: "pending" }>
>;

export const HELD_OUTPUT_REQUEST_LIFETIME_MS = 7 * 24 * 60 * 60_000;

type StoreError = Readonly<{ code: "held_output_store_failed" }>;

const COLUMNS = `organisation_id AS organisationId, request_id AS requestId,
  subject, case_id AS caseId, connector_id AS connectorId,
  output_id AS outputId, channel_id AS channelId, session_id AS sessionId,
  authority_partition_digest AS authorityPartitionDigest,
  capability_id AS capabilityId,
  integration_account_id AS integrationAccountId,
  resource_scope AS resourceScope, consumed_at AS consumedAt,
  action_digest AS actionDigest, action_json AS actionJson, reason,
  requester_person_id AS requesterPersonId,
  request_authority_json AS requestAuthorityJson,
  flow_label_json AS flowLabelJson, status,
  decided_by_user_id AS decidedByUserId, created_at AS createdAt,
  decided_at AS decidedAt, released_at AS releasedAt`;

const PLACEMENT_FENCE = `EXISTS (SELECT 1 FROM organisation_placement
  WHERE organisation_id = ? AND placement_epoch = ? AND placement_cell_id = ?
    AND fence_token = ? AND status = 'active')`;

function fenceBindings(
  scope: OrganisationExecutionScope,
): readonly (string | number)[] {
  return [
    scope.organisationId,
    scope.placement.placementEpoch,
    scope.placement.placementCellId,
    scope.fenceToken,
  ];
}

export async function insertHeldOutputRequest(
  scope: OrganisationExecutionScope,
  request: HeldRequestFacts & HeldSubject,
): Promise<Result<HeldOutputRequest, StoreError>> {
  const effect = request.subject === "effect" ? request.effect : null;
  try {
    const db = scope.database.withSession("first-primary");
    await db
      .prepare(
        `INSERT INTO held_output_request (
           organisation_id, request_id, subject, case_id, connector_id,
           output_id, channel_id, session_id, authority_partition_digest,
           capability_id, integration_account_id, resource_scope,
           action_digest, action_json, reason,
           requester_person_id, request_authority_json, flow_label_json,
           status, created_at
         ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
           'pending', ?
         WHERE ${PLACEMENT_FENCE}
         ON CONFLICT (organisation_id, request_id) DO NOTHING`,
      )
      .bind(
        scope.organisationId,
        request.requestId,
        request.subject,
        request.caseId,
        request.connectorId,
        request.subject === "output" ? request.outputId : null,
        request.channelId,
        effect?.sessionId ?? null,
        effect?.authorityPartitionDigest ?? null,
        effect?.capabilityId ?? null,
        effect?.integrationAccountId ?? null,
        effect?.resourceScope ?? null,
        effect?.action?.digest ?? null,
        effect === null || effect.action === null
          ? null
          : JSON.stringify(effect.action.view),
        request.reason,
        request.requesterPersonId,
        JSON.stringify(request.requestAuthority),
        request.flowLabelJson,
        request.createdAt,
        ...fenceBindings(scope),
      )
      .run();
    const stored = await readHeldOutputRequest(
      db,
      scope.organisationId,
      request.requestId,
    );
    return stored === null
      ? { ok: false, error: { code: "held_output_store_failed" } }
      : { ok: true, value: stored };
  } catch {
    return { ok: false, error: { code: "held_output_store_failed" } };
  }
}

export async function readHeldOutputRequest(
  db: OrganisationDatabase | OrganisationDatabaseSession,
  organisationId: string,
  requestId: string,
): Promise<HeldOutputRequest | null> {
  const row = await db
    .prepare(
      `SELECT ${COLUMNS} FROM held_output_request
       WHERE organisation_id = ? AND request_id = ?`,
    )
    .bind(organisationId, requestId)
    .first();
  return parseHeldOutputRequest(row);
}

export async function listPendingHeldOutputRequests(
  db: OrganisationDatabase | OrganisationDatabaseSession,
  organisationId: string,
  now: number,
): Promise<readonly HeldOutputRequest[]> {
  const rows = await db
    .prepare(
      `SELECT ${COLUMNS} FROM held_output_request
       WHERE organisation_id = ? AND status = 'pending' AND created_at > ?
       ORDER BY created_at DESC LIMIT 50`,
    )
    .bind(organisationId, now - HELD_OUTPUT_REQUEST_LIFETIME_MS)
    .all();
  return parseRows(rows.results);
}

export async function decideHeldOutputRequest(
  scope: OrganisationExecutionScope,
  input: Readonly<{
    requestId: string;
    end:
      | Readonly<{ status: "allowed" | "denied"; userId: string }>
      | Readonly<{ status: "expired" }>;
    now: number;
  }>,
): Promise<Result<HeldOutputRequest, StoreError>> {
  try {
    const db = scope.database.withSession("first-primary");
    await db
      .prepare(
        `UPDATE held_output_request
         SET status = ?, decided_by_user_id = ?, decided_at = ?
         WHERE organisation_id = ? AND request_id = ? AND status = 'pending'
           AND ${PLACEMENT_FENCE}`,
      )
      .bind(
        input.end.status,
        input.end.status === "expired" ? null : input.end.userId,
        input.now,
        scope.organisationId,
        input.requestId,
        ...fenceBindings(scope),
      )
      .run();
    const stored = await readHeldOutputRequest(
      db,
      scope.organisationId,
      input.requestId,
    );
    return stored === null
      ? { ok: false, error: { code: "held_output_store_failed" } }
      : { ok: true, value: stored };
  } catch {
    return { ok: false, error: { code: "held_output_store_failed" } };
  }
}

export type HeldEffectPassUse = Readonly<{
  turnId: string;
  repeatInRequest: boolean;
  covers: (allowedFlowLabelJson: string) => Promise<boolean>;
  outsideWritten: Readonly<{ actionDigest: string | null }> | null;
}>;

type PassRow = Readonly<{
  requestId: string;
  flowLabelJson: string;
  consumedTurnId: string | null;
}>;

async function usablePasses(
  scope: OrganisationExecutionScope,
  effect: Pick<
    HeldEffect,
    "sessionId" | "capabilityId" | "integrationAccountId" | "resourceScope"
  >,
  now: number,
  portalChatRequester: string | null,
  use: HeldEffectPassUse,
): Promise<readonly PassRow[]> {
  const rows = await scope.database
    .prepare(
      `SELECT request_id AS requestId, flow_label_json AS flowLabelJson,
         consumed_turn_id AS consumedTurnId
       FROM held_output_request
       WHERE organisation_id = ? AND subject = 'effect'
         AND ${portalChatRequester === null ? "session_id = ?" : "requester_person_id = ? AND connector_id IS NULL"}
         AND capability_id = ? AND integration_account_id = ?
         AND resource_scope = ? AND status = 'allowed'
         AND (reason = 'outside_written') = ? AND action_digest IS ?
         AND (consumed_at IS NULL OR (? AND consumed_turn_id = ?))
         AND created_at > ? AND ${PLACEMENT_FENCE}
       ORDER BY consumed_turn_id IS NULL, created_at LIMIT 20`,
    )
    .bind(
      scope.organisationId,
      portalChatRequester ?? effect.sessionId,
      effect.capabilityId,
      effect.integrationAccountId,
      effect.resourceScope,
      use.outsideWritten === null ? 0 : 1,
      use.outsideWritten?.actionDigest ?? null,
      use.repeatInRequest ? 1 : 0,
      use.turnId,
      now - HELD_OUTPUT_REQUEST_LIFETIME_MS,
      ...fenceBindings(scope),
    )
    .all();
  return rows.results.filter(
    (row): row is PassRow =>
      isRecord(row) &&
      typeof row.requestId === "string" &&
      typeof row.flowLabelJson === "string" &&
      (row.consumedTurnId === null || typeof row.consumedTurnId === "string"),
  );
}

export async function consumeHeldEffectPass(
  scope: OrganisationExecutionScope,
  effect: Pick<
    HeldEffect,
    "sessionId" | "capabilityId" | "integrationAccountId" | "resourceScope"
  >,
  now: number,
  portalChatRequester: string | null,
  use: HeldEffectPassUse,
): Promise<boolean> {
  const passes = await usablePasses(
    scope,
    effect,
    now,
    portalChatRequester,
    use,
  );
  for (const pass of passes) {
    if (!(await use.covers(pass.flowLabelJson))) continue;
    if (pass.consumedTurnId === use.turnId) return true;
    const result = await scope.database
      .prepare(
        `UPDATE held_output_request
         SET consumed_at = COALESCE(consumed_at, ?),
           consumed_turn_id = COALESCE(consumed_turn_id, ?)
         WHERE organisation_id = ? AND request_id = ? AND status = 'allowed'
           AND (consumed_at IS NULL OR (? AND consumed_turn_id = ?))
           AND ${PLACEMENT_FENCE}`,
      )
      .bind(
        now,
        use.turnId,
        scope.organisationId,
        pass.requestId,
        use.repeatInRequest ? 1 : 0,
        use.turnId,
        ...fenceBindings(scope),
      )
      .run();
    if ((result.meta.changes ?? 0) === 1) return true;
  }
  return false;
}

export async function hasHeldEffectPass(
  scope: OrganisationExecutionScope,
  effect: Pick<
    HeldEffect,
    "sessionId" | "capabilityId" | "integrationAccountId" | "resourceScope"
  >,
  now: number,
  portalChatRequester: string | null,
  use: HeldEffectPassUse,
): Promise<boolean> {
  const passes = await usablePasses(
    scope,
    effect,
    now,
    portalChatRequester,
    use,
  );
  for (const pass of passes)
    if (await use.covers(pass.flowLabelJson)) return true;
  return false;
}

export async function markHeldOutputRequestReleased(
  scope: OrganisationExecutionScope,
  requestId: string,
  now: number,
): Promise<void> {
  await scope.database
    .prepare(
      `UPDATE held_output_request SET released_at = ?
       WHERE organisation_id = ? AND request_id = ? AND status != 'pending'
         AND released_at IS NULL AND ${PLACEMENT_FENCE}`,
    )
    .bind(now, scope.organisationId, requestId, ...fenceBindings(scope))
    .run();
}

export async function listHeldOutputReconciliation(
  db: OrganisationDatabase,
  organisationId: string,
  now: number,
): Promise<readonly HeldOutputRequest[]> {
  const rows = await db
    .prepare(
      `SELECT ${COLUMNS} FROM held_output_request
       WHERE organisation_id = ? AND (
         (status = 'pending' AND created_at <= ?)
         OR (status != 'pending' AND released_at IS NULL AND created_at >= ?)
       )
       ORDER BY created_at LIMIT 20`,
    )
    .bind(
      organisationId,
      now - HELD_OUTPUT_REQUEST_LIFETIME_MS,
      now - 2 * HELD_OUTPUT_REQUEST_LIFETIME_MS,
    )
    .all();
  return parseRows(rows.results);
}

function parseRows(rows: readonly unknown[] | undefined): HeldOutputRequest[] {
  const parsed: HeldOutputRequest[] = [];
  for (const row of rows ?? []) {
    const request = parseHeldOutputRequest(row);
    if (request !== null) parsed.push(request);
  }
  return parsed;
}

function parseHeldOutputRequest(row: unknown): HeldOutputRequest | null {
  if (
    !isRecord(row) ||
    typeof row.organisationId !== "string" ||
    typeof row.requestId !== "string" ||
    !isTextOrNull(row.caseId) ||
    !isTextOrNull(row.connectorId) ||
    !isTextOrNull(row.channelId) ||
    (row.reason !== "private_source" &&
      row.reason !== "outside_organisation" &&
      row.reason !== "outside_written") ||
    (row.requesterPersonId !== null &&
      typeof row.requesterPersonId !== "string") ||
    typeof row.requestAuthorityJson !== "string" ||
    typeof row.flowLabelJson !== "string" ||
    !isNonNegativeInteger(row.createdAt)
  )
    return null;
  const requestAuthority = parseRequestAuthorityJson(row.requestAuthorityJson);
  const subject = parseSubject(row);
  const status = parseStatus(row);
  if (requestAuthority === null || subject === null || status === null)
    return null;
  return {
    ...subject,
    ...status,
    organisationId: row.organisationId,
    requestId: row.requestId,
    caseId: row.caseId,
    connectorId: row.connectorId,
    channelId: row.channelId,
    reason: row.reason,
    requesterPersonId: row.requesterPersonId,
    requestAuthority,
    flowLabelJson: row.flowLabelJson,
    createdAt: row.createdAt,
  };
}

function parseSubject(row: Record<string, unknown>): HeldSubject | null {
  if (row.subject === "output")
    return typeof row.outputId === "string"
      ? { subject: "output", outputId: row.outputId }
      : null;
  if (row.subject !== "effect") return null;
  const effect = parseEffect(row);
  return effect === null ? null : { subject: "effect", effect };
}

function parseStatus({
  status,
  decidedByUserId,
  decidedAt,
  releasedAt,
}: Record<string, unknown>): HeldOutputStatus | null {
  if (status === "pending") return { status };
  if (
    !isNonNegativeInteger(decidedAt) ||
    (releasedAt !== null && !isNonNegativeInteger(releasedAt))
  )
    return null;
  if (status === "expired") return { status, decidedAt, releasedAt };
  return (status === "allowed" || status === "denied") &&
    typeof decidedByUserId === "string"
    ? { status, decidedByUserId, decidedAt, releasedAt }
    : null;
}

function parseEffect(row: Record<string, unknown>): HeldEffect | null {
  return typeof row.sessionId === "string" &&
    typeof row.authorityPartitionDigest === "string" &&
    typeof row.capabilityId === "string" &&
    typeof row.integrationAccountId === "string" &&
    typeof row.resourceScope === "string" &&
    (row.consumedAt === null || isNonNegativeInteger(row.consumedAt)) &&
    (row.actionDigest === null) === (row.actionJson === null) &&
    (row.actionDigest === null || typeof row.actionDigest === "string")
    ? {
        sessionId: row.sessionId,
        authorityPartitionDigest: row.authorityPartitionDigest,
        capabilityId: row.capabilityId,
        integrationAccountId: row.integrationAccountId,
        resourceScope: row.resourceScope,
        consumedAt: row.consumedAt,
        action:
          typeof row.actionDigest === "string"
            ? parseAction(row.actionDigest, row.actionJson)
            : null,
      }
    : null;
}

function parseAction(
  digest: string,
  json: unknown,
): NonNullable<HeldEffect["action"]> | null {
  if (typeof json !== "string") return null;
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  const view = parseHeldEffectAction(raw);
  return view === null ? null : { digest, view };
}

function isTextOrNull(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function parseRequestAuthorityJson(json: string): RequestAuthority | null {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  const parsed = parseStoredRequestAuthority(value);
  return parsed.ok ? parsed.value.requestAuthority : null;
}

export function heldEffectCoversRequest(resourceScope: string): boolean {
  return resourceScope.startsWith("menu-board:");
}
