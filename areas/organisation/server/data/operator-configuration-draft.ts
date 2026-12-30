import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { D1PreparedStatement } from "@cloudflare/workers-types";
import {
  hashPortalSubject,
  newControlMutationIdentity,
  prepareControlMutationReceipt,
  readControlMutationReplay,
  type ControlMutationReceiptScope,
} from "@kiji-kinetics/tenancy/data/control-mutation";

import type { Env } from "@kiji-kinetics/kernel/env";
import {
  roleMayConfigure,
  type ControlRole,
} from "@kiji-kinetics/tenancy/data/control-plane";
import type {
  ControlSessionId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { parseSensorLimits } from "@kiji-kinetics/control-api";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import { runAgentOperation } from "@kiji-kinetics/conversation/data/agent-operation-runner";
import {
  workflowChanges,
  type WorkflowChangeCommand,
} from "@kiji-kinetics/area-kitchen-contract/server/workflow-changes";
import { deviceCommands } from "@kiji-kinetics/area-devices-contract/server/device-commands";
import {
  isShopDayCloseRefusal,
  parseShopDayCloseDraft,
  shopDayClose,
  type ShopDayCloseDraft,
} from "@kiji-kinetics/area-kitchen-contract/server/shop-day-close";
import {
  booksEntries,
  parseBooksAssetDraft,
  parseBooksBillPayDraft,
  parseBooksOfficeRuleDraft,
  parseBooksPayoutsDraft,
  parseBooksFixedEntryDraft,
  parseBooksReceiptLimitDraft,
  parseBooksYearCloseDraft,
  parseLedgerEntryReverseDraft,
  type LedgerEntryReverseDraft,
} from "@kiji-kinetics/area-books-contract/server/books-entries";
import {} from "@kiji-kinetics/control-api";
import {
  parseHandBakeDraft,
  type HandBakeDraft,
} from "@kiji-kinetics/kitchen-control-api";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { PlacedActorRpc } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import type { OrganisationPlacementConflict } from "@kiji-kinetics/tenancy/actors/organisation/types";
import {
  applyJevDraftCommand,
  jevDraftOperation,
  parseJevDraftCommand,
  type JevDraftCommand,
} from "@kiji-kinetics/area-integrations-contract/server/jev-draft";
import {
  applyOfferPriceAllowance,
  offerPriceAllowanceAlreadyApplied,
  parseOfferPriceAllowanceCommand,
  type OfferPriceAllowanceCommand,
  type OfferPriceAllowanceError,
} from "@kiji-kinetics/area-commerce-contract/server/offer-price-allowance";
import type { PublishedResourceBoundaryError } from "@kiji-kinetics/area-commerce-contract/server/types";
import type { Result } from "@kiji-kinetics/kernel/result";
import { digestCanonical } from "@kiji-kinetics/authority/policy/index";
import {
  parseAgentOperationInput,
  readAgentOperations,
  type AgentOperationInput,
  type AgentOperationsError,
} from "@kiji-kinetics/agent/data/agent-operations";
import { assertNever, isRecord, sha256Hex } from "@kiji-kinetics/std";
import type {
  ConfirmOperatorDraftInput,
  DeviceDraftCommand,
  OperatorConfigurationDraft,
  OperatorConfigurationDraftIn,
  OperatorDraftCommand,
  OperatorDraftError,
  OperatorDraftReceipt,
} from "@kiji-kinetics/area-organisation-contract/server/operator-drafts";

import {
  isHandBakeRefusal,
  previewCode,
} from "@kiji-kinetics/area-organisation-contract/server/operator-drafts";

export type {
  OperatorConfigurationDraft,
  OperatorDraftCommand,
} from "@kiji-kinetics/area-organisation-contract/server/operator-drafts";

const DRAFT_COLUMNS = `draft_id AS draftId,
  organisation_id AS organisationId, case_id AS caseId,
  actor_user_id AS actorUserId, actor_person_id AS actorPersonId,
  command_json AS command, command_digest AS commandDigest,
  mutation_id AS mutationId, state, created_at AS createdAt,
  expires_at AS expiresAt, decided_at AS decidedAt,
  receipt_code AS receiptCode`;

type ConfirmedDraft = OperatorConfigurationDraftIn<"confirmed">;

const BOOKS_UNAVAILABLE = "books_unavailable";

type WorkflowApprover = Readonly<{
  userId: UserId;
  controlSessionId: ControlSessionId;
}>;

const CONFIRMABLE_COMMANDS: ReadonlySet<AgentOperationInput["kind"]> = new Set([
  "create_area",
  "create_skill",
  "publish_skill_revision",
  "create_agent_definition",
  "publish_agent_definition_revision",
  "activate_agent_definition_revision",
  "install_agent",
  "bind_skill",
  "configure_cue_binding",
  "configure_schedule_binding",
  "update_cue_binding",
  "update_schedule_binding",
  "configure_installation_governance",
  "accept_configuration_proposal",
  "dismiss_configuration_proposal",
  "dispatch_manual_run",
  "publish_responsibility_scope",
]);

export type CreateOperatorDraftInput = Readonly<{
  scope: OrganisationExecutionScope;
  authorizeCommit: () => Promise<void>;
  draftId: string;
  caseId: string;
  actorUserId: string;
  actorPersonId: string;
  rawCommand: unknown;
  mutationId: string;
  now: number;
  expiresAt: number;
}>;

export async function createOperatorConfigurationDraft(
  input: CreateOperatorDraftInput,
): Promise<
  | {
      readonly ok: true;
      readonly value: OperatorConfigurationDraftIn<"pending">;
      readonly replaced: OperatorConfigurationDraftIn<"pending"> | null;
    }
  | Extract<
      Result<never, OperatorDraftError | AgentOperationsError>,
      { ok: false }
    >
> {
  await input.authorizeCommit();
  if (input.expiresAt <= input.now) {
    return {
      ok: false,
      error: { code: "operator_draft_invalid", field: "expiresAt" },
    };
  }
  if (input.actorUserId.length === 0 || input.actorPersonId.length === 0) {
    return {
      ok: false,
      error: { code: "operator_draft_invalid", field: "actor" },
    };
  }
  const parsed = parseDraftCommand(input.rawCommand);
  if (!parsed.ok) {
    return parsed;
  }
  if (
    parsed.value.family === "agent_operation" &&
    !CONFIRMABLE_COMMANDS.has(parsed.value.operation.kind)
  ) {
    return {
      ok: false,
      error: { code: "operator_draft_invalid", field: "kind" },
    };
  }
  const commandDigest = await digestCanonical(parsed.value);
  const waiting = await readPendingOperatorDraft({
    db: input.scope.database,
    organisationId: input.scope.organisationId,
    caseId: input.caseId,
    now: input.now,
  });
  const pending = waiting?.state === "pending" ? waiting : null;
  if (
    pending !== null &&
    pending.commandDigest === commandDigest &&
    pending.actorUserId === input.actorUserId
  ) {
    await input.authorizeCommit();
    return { ok: true, value: pending, replaced: null };
  }
  const draft: OperatorConfigurationDraftIn<"pending"> = {
    draftId: input.draftId,
    organisationId: input.scope.organisationId,
    caseId: input.caseId,
    actorUserId: input.actorUserId,
    actorPersonId: input.actorPersonId,
    command: parsed.value,
    commandDigest,
    mutationId: input.mutationId,
    state: "pending",
    createdAt: input.now,
    expiresAt: input.expiresAt,
    decidedAt: null,
    receiptCode: null,
  };
  await input.authorizeCommit();
  try {
    const written = await input.scope.database.batch([
      input.scope.database
        .prepare(
          `UPDATE operator_configuration_draft
            SET state = CASE WHEN expires_at <= ? THEN 'expired'
                  ELSE 'cancelled' END,
                decided_at = ?
          WHERE organisation_id = ? AND case_id = ? AND state = 'pending'
            AND EXISTS (SELECT 1 FROM organisation_placement WHERE organisation_id = ?
              AND placement_epoch = ? AND placement_cell_id = ?
              AND fence_token = ? AND status = 'active')`,
        )
        .bind(
          input.now,
          input.now,
          input.scope.organisationId,
          input.caseId,
          input.scope.organisationId,
          input.scope.placement.placementEpoch,
          input.scope.placement.placementCellId,
          input.scope.fenceToken,
        ),
      input.scope.database
        .prepare(
          `INSERT INTO operator_configuration_draft (
           draft_id, organisation_id, case_id, actor_user_id, actor_person_id,
           command_json, command_digest, mutation_id, state, created_at, expires_at,
           decided_at, receipt_code
         ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, NULL, NULL
          WHERE EXISTS (SELECT 1 FROM organisation_placement WHERE organisation_id = ?
            AND placement_epoch = ? AND placement_cell_id = ?
            AND fence_token = ? AND status = 'active')`,
        )
        .bind(
          draft.draftId,
          draft.organisationId,
          draft.caseId,
          draft.actorUserId,
          draft.actorPersonId,
          JSON.stringify(draft.command),
          draft.commandDigest,
          draft.mutationId,
          draft.createdAt,
          draft.expiresAt,
          input.scope.organisationId,
          input.scope.placement.placementEpoch,
          input.scope.placement.placementCellId,
          input.scope.fenceToken,
        ),
    ]);
    if (written[1]?.meta.changes !== 1)
      return {
        ok: false,
        error: { code: "operator_draft_authority_inactive" },
      };
  } catch {
    return { ok: false, error: { code: "operator_draft_persistence_failed" } };
  }
  await input.authorizeCommit();
  return { ok: true, value: draft, replaced: pending };
}

export async function readPendingOperatorDraft(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    caseId: string;
    now: number;
  }>,
): Promise<OperatorConfigurationDraftIn<"pending" | "expired"> | null> {
  const row = await input.db
    .prepare(
      `SELECT ${DRAFT_COLUMNS}
       FROM operator_configuration_draft
      WHERE organisation_id = ? AND case_id = ? AND state = 'pending'
      ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(input.organisationId, input.caseId)
    .first<Record<string, unknown>>();
  const draft = row === null ? null : parseDraftRow(row);
  return draft?.state === "pending" ? expiredWhenLate(draft, input.now) : null;
}

function expiredWhenLate(
  draft: OperatorConfigurationDraftIn<"pending">,
  now: number,
): OperatorConfigurationDraftIn<"pending" | "expired"> {
  return draft.expiresAt <= now
    ? { ...draft, state: "expired", decidedAt: draft.expiresAt }
    : draft;
}

export async function listPendingOperatorDraftsOf(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    actorUserId: string;
    now: number;
    limit: number;
  }>,
): Promise<readonly OperatorConfigurationDraft[]> {
  const rows = await input.db
    .prepare(
      `SELECT ${DRAFT_COLUMNS}
       FROM operator_configuration_draft
      WHERE organisation_id = ? AND state = 'pending'
        AND actor_user_id = ? AND expires_at > ?
      ORDER BY created_at DESC LIMIT ?`,
    )
    .bind(input.organisationId, input.actorUserId, input.now, input.limit)
    .all<Record<string, unknown>>();
  return (rows.results ?? []).flatMap((row) => parseDraftRow(row) ?? []);
}

export async function readLatestDecidedOperatorDraft(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    caseId: string;
  }>,
): Promise<OperatorConfigurationDraftIn<"confirmed" | "settled"> | null> {
  const row = await input.db
    .prepare(
      `SELECT ${DRAFT_COLUMNS}
       FROM operator_configuration_draft
      WHERE organisation_id = ? AND case_id = ? AND state IN ('settled', 'confirmed')
      ORDER BY decided_at DESC, created_at DESC LIMIT 1`,
    )
    .bind(input.organisationId, input.caseId)
    .first<Record<string, unknown>>();
  const draft = row === null ? null : parseDraftRow(row);
  return draft?.state === "confirmed" || draft?.state === "settled"
    ? draft
    : null;
}

export async function listOperatorDraftsForCase(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    caseId: string;
    now: number;
  }>,
): Promise<readonly OperatorConfigurationDraft[]> {
  const rows = await input.db
    .prepare(
      `SELECT ${DRAFT_COLUMNS}
       FROM operator_configuration_draft
      WHERE organisation_id = ? AND case_id = ?
      ORDER BY created_at ASC LIMIT 50`,
    )
    .bind(input.organisationId, input.caseId)
    .all<Record<string, unknown>>();
  return (rows.results ?? []).flatMap((row) => {
    const draft = parseDraftRow(row);
    if (draft === null) return [];
    return [
      draft.state === "pending" ? expiredWhenLate(draft, input.now) : draft,
    ];
  });
}

export async function confirmOperatorConfigurationDraft(
  input: ConfirmOperatorDraftInput,
): Promise<
  Result<OperatorDraftReceipt, OperatorDraftError | AgentOperationsError>
> {
  const stored = await readOperatorDraft(
    input.db,
    input.organisationId,
    input.draftId,
  );
  if (stored === null) {
    return { ok: false, error: { code: "operator_draft_not_found" } };
  }
  if (stored.actorUserId !== input.actorUserId) {
    return { ok: false, error: { code: "operator_draft_actor_mismatch" } };
  }
  if (previewCode(stored.commandDigest) !== input.previewCode.toUpperCase()) {
    return { ok: false, error: { code: "operator_draft_digest_mismatch" } };
  }
  if (stored.state === "settled") {
    return stored.receiptCode === "accepted"
      ? {
          ok: true,
          value: {
            draft: stored,
            snapshot: await readAgentOperations(input.db, input.organisationId),
          },
        }
      : { ok: false, error: recordedFailure(stored.receiptCode) };
  }
  if (stored.state === "confirmed") {
    return applyClaimedDraft(
      input.env,
      input.organisationId,
      stored,
      input.actorRole,
      input.now,
      approverOf(input),
    );
  }
  if (stored.state !== "pending") {
    return {
      ok: false,
      error: { code: "operator_draft_not_pending", state: stored.state },
    };
  }
  if (stored.expiresAt <= input.now) {
    await input.db
      .prepare(
        `UPDATE operator_configuration_draft SET state = 'expired', decided_at = ?
        WHERE draft_id = ? AND organisation_id = ? AND state = 'pending'`,
      )
      .bind(input.now, input.draftId, input.organisationId)
      .run();
    return { ok: false, error: { code: "operator_draft_expired" } };
  }
  const claimed = await input.db
    .prepare(
      `UPDATE operator_configuration_draft SET state = 'confirmed', decided_at = ?
      WHERE draft_id = ? AND organisation_id = ? AND state = 'pending'`,
    )
    .bind(input.now, input.draftId, input.organisationId)
    .run();
  if (claimed.meta.changes === 0) {
    return notPending(input);
  }
  return applyClaimedDraft(
    input.env,
    input.organisationId,
    { ...stored, state: "confirmed", decidedAt: input.now },
    input.actorRole,
    input.now,
    approverOf(input),
  );
}

function approverOf(input: ConfirmOperatorDraftInput): WorkflowApprover | null {
  return input.controlSessionId === undefined
    ? null
    : {
        userId: input.actorUserId as UserId,
        controlSessionId: input.controlSessionId,
      };
}

async function applyClaimedDraft(
  env: Env,
  organisationId: OrganisationId,
  stored: ConfirmedDraft,
  actorRole: ControlRole,
  now: number,
  approver: WorkflowApprover | null,
): Promise<
  Result<OperatorDraftReceipt, OperatorDraftError | AgentOperationsError>
> {
  const execution = await OrganisationExecutionScope.resolve(
    env,
    organisationId,
  );
  if (!execution.ok)
    return {
      ok: false,
      error: { code: "agent_operation_invalid", field: "placement" },
    };
  const db = execution.value.database;
  const scope = draftMutationScope(organisationId, stored);
  const boundary = {
    kind: "unversioned",
    idempotencyKey: stored.mutationId,
    requestHash: stored.commandDigest,
  } as const;
  const replay = await readControlMutationReplay({ db, scope, boundary });
  if (replay.kind === "conflict") {
    return { ok: false, error: { code: "operator_draft_digest_mismatch" } };
  }
  if (replay.kind === "replay") {
    return settleFromReceipt(
      db,
      organisationId,
      stored,
      now,
      replay.receipt.responseBody,
    );
  }
  if (stored.command.family === "workflow_change") {
    return applyClaimedWorkflowChange(
      env,
      execution.value,
      organisationId,
      stored,
      stored.command.change,
      now,
      scope,
      boundary,
      approver,
    );
  }
  if (stored.command.family === "device_command") {
    return applyClaimedDeviceCommand(
      env,
      execution.value,
      organisationId,
      stored,
      stored.command.command,
      now,
      scope,
      boundary,
    );
  }
  if (stored.command.family === "hand_bake") {
    return applyClaimedHandBake(
      env,
      execution.value,
      organisationId,
      stored,
      stored.command.bake,
      actorRole,
      now,
      scope,
      boundary,
    );
  }
  if (stored.command.family === "ledger_entry_reverse") {
    return applyClaimedLedgerReversal(
      env,
      execution.value,
      organisationId,
      stored,
      stored.command.reversal,
      now,
      scope,
      boundary,
    );
  }
  if (isBooksCard(stored.command)) {
    const books = await applyBooksCard(
      env,
      execution.value.database,
      organisationId,
      stored,
      stored.command,
    );
    if (!books.applied.ok && books.applied.error === BOOKS_UNAVAILABLE)
      return { ok: false, error: { code: BOOKS_UNAVAILABLE } };
    return settleClaimedChange(
      execution.value,
      organisationId,
      stored,
      books.applied.ok
        ? { ok: true, value: true }
        : {
            ok: false,
            error: { code: "operator_draft_invalid", field: books.field },
          },
      now,
      scope,
      boundary,
    );
  }
  if (stored.command.family === "shop_day_close") {
    return applyClaimedShopDayClose(
      env,
      execution.value,
      organisationId,
      stored,
      stored.command.close,
      actorRole,
      now,
      scope,
      boundary,
    );
  }
  if (stored.command.family === "jev_feature") {
    return applyClaimedJevFeature(
      env,
      execution.value,
      organisationId,
      stored,
      stored.command.command,
      actorRole,
      now,
      scope,
      boundary,
    );
  }
  if (stored.command.family === "offer_price_allowance") {
    return applyClaimedAllowance(
      env,
      execution.value,
      organisationId,
      stored,
      stored.command.allowance,
      now,
      scope,
      boundary,
    );
  }
  const applied = await runAgentOperation({
    env,
    scope: execution.value,
    operation: stored.command.operation,
    actor: {
      userId: stored.actorUserId,
      personId: stored.actorPersonId,
      role: actorRole,
      origin: { kind: "slack" },
    },
    operationId: stored.mutationId,
    now,
    trailing: [
      prepareControlMutationReceipt(db, {
        scope,
        boundary,
        identity: newControlMutationIdentity({
          portalSubjectHash: await hashPortalSubject(
            "slack",
            stored.actorPersonId,
          ),
          causationId: stored.draftId,
          now,
        }),
        responseStatus: 200,
        responseBody: { receiptCode: "accepted" },
      }),
      settleStatement(db, organisationId, stored, "accepted"),
    ],
  });
  if (!applied.ok) {
    const failure = draftFailure(applied.error);
    await settleStatement(db, organisationId, stored, failure.code)
      .run()
      .catch(() => undefined);
    return { ok: false, error: failure };
  }
  return {
    ok: true,
    value: {
      draft: {
        ...stored,
        state: "settled",
        receiptCode: "accepted",
      },
      snapshot: applied.value,
    },
  };
}

async function applyClaimedAllowance(
  env: Env,
  execution: OrganisationExecutionScope,
  organisationId: OrganisationId,
  stored: ConfirmedDraft,
  command: OfferPriceAllowanceCommand,
  now: number,
  scope: ControlMutationReceiptScope,
  boundary: DraftReceiptBoundary,
): Promise<
  Result<OperatorDraftReceipt, OperatorDraftError | AgentOperationsError>
> {
  const applied = await offerPriceAllowanceAlreadyApplied(
    env,
    organisationId,
    command,
  );
  const settled =
    applied.ok && !applied.value
      ? await applyOfferPriceAllowance(env, organisationId, command, now)
      : applied;
  if (!settled.ok) {
    const refusal = allowanceRefusal(settled.error.code);
    if (refusal === null)
      return { ok: false, error: { code: "commerce_unavailable" } };
    return settleClaimedChange(
      execution,
      organisationId,
      stored,
      { ok: false, error: refusal },
      now,
      scope,
      boundary,
    );
  }
  return settleClaimedChange(
    execution,
    organisationId,
    stored,
    { ok: true, value: true },
    now,
    scope,
    boundary,
  );
}

function allowanceRefusal(
  code: OfferPriceAllowanceError["code"],
): AgentOperationsError | OperatorDraftError | null {
  switch (code) {
    case "offer_price_allowance_stale":
    case "offer_price_allowance_price_moved":
      return { code: "agent_operation_conflict", field: "allowance" };
    case "offer_price_allowance_invalid":
      return { code: "agent_operation_invalid", field: "allowance" };
    case "offer_price_allowance_not_connected":
      return { code: "commerce_not_connected" };
    case "offer_price_allowance_unavailable":
      return null;
    default:
      return assertNever(code);
  }
}

async function applyClaimedWorkflowChange(
  env: Env,
  execution: OrganisationExecutionScope,
  organisationId: OrganisationId,
  stored: ConfirmedDraft,
  change: WorkflowChangeCommand,
  now: number,
  scope: ControlMutationReceiptScope,
  boundary: DraftReceiptBoundary,
  approver: WorkflowApprover | null,
): Promise<
  Result<OperatorDraftReceipt, OperatorDraftError | AgentOperationsError>
> {
  if (approver === null)
    return { ok: false, error: { code: "workflow_approver_required" } };
  const applied = await workflowChanges
    .use()
    .applyApprovedWorkflowChange(
      env,
      execution,
      organisationId,
      stored.draftId,
      change,
      approver,
    );
  switch (applied.kind) {
    case "applied":
      break;
    case "draft_unavailable":
      return {
        ok: false,
        error: { code: "agent_operation_persistence_failed" },
      };
    case "revision_conflict":
    case "human_intervention":
    case "invalid": {
      const failure =
        applied.kind === "revision_conflict"
          ? ({ code: "workflow_revision_conflict" } as const)
          : applied.kind === "human_intervention"
            ? ({ code: "workflow_human_intervention" } as const)
            : ({
                code: "agent_operation_conflict",
                field: "workflow",
              } as const);
      return settleClaimedChange(
        execution,
        organisationId,
        stored,
        { ok: false, error: failure },
        now,
        scope,
        boundary,
      );
    }
    default:
      return assertNever(applied, "Unexpected workflow approval");
  }
  return settleClaimedChange(
    execution,
    organisationId,
    stored,
    { ok: true, value: true },
    now,
    scope,
    boundary,
  );
}

async function applyClaimedDeviceCommand(
  env: Env,
  execution: OrganisationExecutionScope,
  organisationId: OrganisationId,
  stored: ConfirmedDraft,
  command: DeviceDraftCommand,
  now: number,
  scope: ControlMutationReceiptScope,
  boundary: DraftReceiptBoundary,
): Promise<
  Result<OperatorDraftReceipt, OperatorDraftError | AgentOperationsError>
> {
  const applied = await deviceCommands.use().runDeviceCommand({
    env,
    scope: execution,
    subjectId: command.deviceId,
    command:
      command.kind === "device_restrict"
        ? { kind: "restrict", reason: command.reason }
        : command.kind === "device_limits"
          ? { kind: "limits", limits: command.limits }
          : { kind: "resume" },
    actor: { kind: "person", id: stored.actorUserId },
    idempotencyKey: stored.mutationId,
    now,
  });
  return settleClaimedChange(
    execution,
    organisationId,
    stored,
    applied.ok
      ? { ok: true, value: true }
      : {
          ok: false,
          error: { code: "agent_operation_conflict", field: "device" },
        },
    now,
    scope,
    boundary,
  );
}

type DraftReceiptBoundary = Readonly<{
  kind: "unversioned";
  idempotencyKey: string;
  requestHash: string;
}>;

async function applyClaimedJevFeature(
  env: Env,
  execution: OrganisationExecutionScope,
  organisationId: OrganisationId,
  stored: ConfirmedDraft,
  command: JevDraftCommand,
  actorRole: ControlRole,
  now: number,
  scope: ControlMutationReceiptScope,
  boundary: DraftReceiptBoundary,
): Promise<
  Result<OperatorDraftReceipt, OperatorDraftError | AgentOperationsError>
> {
  return settleClaimedChange(
    execution,
    organisationId,
    stored,
    roleMayConfigure(actorRole)
      ? await applyJevDraftCommand(
          env,
          organisationId,
          command,
          stored.actorUserId,
        )
      : {
          ok: false,
          error: { code: "agent_operation_invalid", field: "role" },
        },
    now,
    scope,
    boundary,
  );
}

export interface OrganisationBakesRpc {
  runBakeCommand(
    input: Readonly<{
      organisationId: OrganisationId;
      command: Readonly<{
        kind: "hand_record";
        recordId: string;
        inventoryItemId: string;
        productName: string;
        plannedPieces: number;
        goodPieces: number;
        person: Readonly<{ userId: string; role: ControlRole }>;
      }>;
    }>,
  ): Promise<
    Result<
      Readonly<{ kind: string }>,
      OrganisationPlacementConflict | Readonly<{ code: string }>
    >
  >;
}

function bakesOf(env: Env, organisationId: OrganisationId, now: number) {
  return requireActiveOrganisationActor<PlacedActorRpc & OrganisationBakesRpc>({
    env,
    organisationId,
    now,
  });
}

async function applyClaimedHandBake(
  env: Env,
  execution: OrganisationExecutionScope,
  organisationId: OrganisationId,
  stored: ConfirmedDraft,
  bake: HandBakeDraft,
  actorRole: ControlRole,
  now: number,
  scope: ControlMutationReceiptScope,
  boundary: DraftReceiptBoundary,
): Promise<
  Result<OperatorDraftReceipt, OperatorDraftError | AgentOperationsError>
> {
  const organisation = await bakesOf(env, organisationId, now);
  const recorded = await organisation.runBakeCommand({
    organisationId,
    command: {
      kind: "hand_record",
      recordId: `hand_${(await sha256Hex(stored.mutationId)).slice(0, 24)}`,
      inventoryItemId: bake.inventoryItemId,
      productName: bake.productName,
      plannedPieces: bake.plannedPieces,
      goodPieces: bake.goodPieces,
      person: { userId: stored.actorUserId, role: actorRole },
    },
  });
  const code = recorded.ok ? null : String(recorded.error.code);
  if (code !== null && !isHandBakeRefusal(code))
    return { ok: false, error: { code: "bake_stock_unavailable" } };
  return settleClaimedChange(
    execution,
    organisationId,
    stored,
    code === null ? { ok: true, value: true } : { ok: false, error: { code } },
    now,
    scope,
    boundary,
  );
}

async function applyClaimedShopDayClose(
  env: Env,
  execution: OrganisationExecutionScope,
  organisationId: OrganisationId,
  stored: ConfirmedDraft,
  close: ShopDayCloseDraft,
  actorRole: ControlRole,
  now: number,
  scope: ControlMutationReceiptScope,
  boundary: DraftReceiptBoundary,
): Promise<
  Result<OperatorDraftReceipt, OperatorDraftError | AgentOperationsError>
> {
  if (actorRole === "viewer")
    return settleClaimedChange(
      execution,
      organisationId,
      stored,
      { ok: false, error: { code: "bake_role_insufficient" } },
      now,
      scope,
      boundary,
    );
  const closed = await shopDayClose.use().closeFromCard({
    env,
    database: execution.database,
    organisationId,
    actor: stored.actorUserId,
    draft: close,
    idempotencyKey: `shop_day_card_${(await sha256Hex(stored.mutationId)).slice(0, 24)}`,
  });
  if (!closed.ok && !isShopDayCloseRefusal(closed.error))
    return { ok: false, error: { code: "commerce_unavailable" } };
  return settleClaimedChange(
    execution,
    organisationId,
    stored,
    closed.ok
      ? { ok: true, value: true }
      : { ok: false, error: { code: closed.error } },
    now,
    scope,
    boundary,
  );
}

const BOOKS_CARD_FAMILIES = [
  "books_receipt_limit",
  "books_office_rule",
  "books_payouts_post",
  "books_fixed_entry",
  "books_bill_pay",
  "books_asset",
  "books_year_close",
] as const;
type BooksCardCommand = Extract<
  OperatorDraftCommand,
  { family: (typeof BOOKS_CARD_FAMILIES)[number] }
>;

function isBooksCard(
  command: OperatorDraftCommand,
): command is BooksCardCommand {
  return BOOKS_CARD_FAMILIES.some((family) => family === command.family);
}

async function applyBooksCard(
  env: Env,
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  stored: ConfirmedDraft,
  command: BooksCardCommand,
): Promise<Readonly<{ field: string; applied: Result<true, string> }>> {
  const books = booksEntries.use();
  const shop = { env, db, organisationId };
  const person = { ...shop, userId: stored.actorUserId };
  const requestKey = `card:${stored.draftId}`;
  switch (command.family) {
    case "books_receipt_limit":
      return {
        field: "change",
        applied: await books.setReceiptPostLimit({
          ...shop,
          receiptPostLimit: command.change.receiptPostLimit,
        }),
      };
    case "books_office_rule": {
      const { revision: _revision, ...request } = command.change;
      return {
        field: "change",
        applied: await books.adoptOfficeRule({
          ...person,
          request,
          confirmedAt: stored.decidedAt,
        }),
      };
    }
    case "books_payouts_post":
      return {
        field: "payouts",
        applied: await books.postPayouts({
          ...person,
          month: command.payouts.month,
        }),
      };
    case "books_fixed_entry":
      return {
        field: "entry",
        applied: await books.addFixedEntry({
          ...person,
          requestKey,
          request: command.entry,
        }),
      };
    case "books_bill_pay": {
      const {
        supplierName: _name,
        total: _total,
        ...request
      } = command.payment;
      return {
        field: "payment",
        applied: await books.payBills({ ...person, requestKey, request }),
      };
    }
    case "books_asset":
      return {
        field: "asset",
        applied: await books.addAsset({
          ...person,
          requestKey,
          request: command.asset.request,
        }),
      };
    case "books_year_close": {
      const { year, lastMonth: _lastMonth, ...request } = command.close;
      return {
        field: "close",
        applied: await books.closeYear({ ...person, year, request }),
      };
    }
  }
}

async function applyClaimedLedgerReversal(
  env: Env,
  execution: OrganisationExecutionScope,
  organisationId: OrganisationId,
  stored: ConfirmedDraft,
  reversal: LedgerEntryReverseDraft,
  now: number,
  scope: ControlMutationReceiptScope,
  boundary: DraftReceiptBoundary,
): Promise<
  Result<OperatorDraftReceipt, OperatorDraftError | AgentOperationsError>
> {
  const reversed = await booksEntries.use().reverseEntry({
    env,
    db: execution.database,
    organisationId,
    userId: stored.actorUserId,
    entryId: reversal.entryId,
    memo: reversal.reason,
    requestKey: `card:${stored.draftId}`,
    ...(reversal.correction === undefined
      ? {}
      : { correction: reversal.correction }),
  });
  if (!reversed.ok && reversed.error === BOOKS_UNAVAILABLE)
    return { ok: false, error: { code: BOOKS_UNAVAILABLE } };
  return settleClaimedChange(
    execution,
    organisationId,
    stored,
    reversed.ok
      ? { ok: true, value: true }
      : reversed.error === "entry_already_reversed" ||
          reversed.error === "entry_already_replaced" ||
          reversed.error === "entry_is_reversal"
        ? { ok: false, error: { code: "ledger_entry_already_reversed" } }
        : {
            ok: false,
            error: { code: "operator_draft_invalid", field: "reversal" },
          },
    now,
    scope,
    boundary,
  );
}

async function settleClaimedChange(
  execution: OrganisationExecutionScope,
  organisationId: OrganisationId,
  stored: ConfirmedDraft,
  applied: Result<true, OperatorDraftError | AgentOperationsError>,
  now: number,
  scope: ControlMutationReceiptScope,
  boundary: DraftReceiptBoundary,
): Promise<
  Result<OperatorDraftReceipt, OperatorDraftError | AgentOperationsError>
> {
  const db = execution.database;
  if (!applied.ok) {
    await settleStatement(db, organisationId, stored, applied.error.code)
      .run()
      .catch(() => undefined);
    return { ok: false, error: applied.error };
  }
  await db.batch([
    prepareControlMutationReceipt(db, {
      scope,
      boundary,
      identity: newControlMutationIdentity({
        portalSubjectHash: await hashPortalSubject(
          "slack",
          stored.actorPersonId,
        ),
        causationId: stored.draftId,
        now,
      }),
      responseStatus: 200,
      responseBody: { receiptCode: "accepted" },
    }),
    settleStatement(db, organisationId, stored, "accepted"),
  ]);
  return {
    ok: true,
    value: {
      draft: {
        ...stored,
        state: "settled",
        receiptCode: "accepted",
      },
      snapshot: await readAgentOperations(db, organisationId),
    },
  };
}

async function settleFromReceipt(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  stored: ConfirmedDraft,
  now: number,
  responseBody: unknown,
): Promise<
  Result<OperatorDraftReceipt, OperatorDraftError | AgentOperationsError>
> {
  const code =
    isRecord(responseBody) && typeof responseBody.receiptCode === "string"
      ? responseBody.receiptCode
      : "accepted";
  await settleStatement(db, organisationId, stored, code)
    .run()
    .catch(() => undefined);
  if (code !== "accepted") {
    return { ok: false, error: recordedFailure(code) };
  }
  return {
    ok: true,
    value: {
      draft: {
        ...stored,
        state: "settled",
        receiptCode: "accepted",
      },
      snapshot: await readAgentOperations(db, organisationId),
    },
  };
}

function settleStatement(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  stored: ConfirmedDraft,
  receiptCode: string,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE operator_configuration_draft SET state = 'settled', receipt_code = ?
      WHERE draft_id = ? AND organisation_id = ? AND state = 'confirmed'`,
    )
    .bind(receiptCode, stored.draftId, organisationId);
}

function draftMutationScope(
  organisationId: OrganisationId,
  stored: ConfirmedDraft,
): ControlMutationReceiptScope {
  return {
    userId: stored.actorUserId as ControlMutationReceiptScope["userId"],
    organisationScope: organisationId,
    route: "slack/operator_configuration_draft",
    operation:
      stored.command.family === "workflow_change"
        ? "bakery.workflow_change"
        : stored.command.family === "device_command"
          ? `device.${stored.command.command.kind}`
          : stored.command.family === "jev_feature"
            ? jevDraftOperation(stored.command.command)
            : stored.command.family === "hand_bake"
              ? "kitchen.bake_hand_record.record"
              : stored.command.family === "ledger_entry_reverse"
                ? "books.entry.reverse"
                : stored.command.family === "books_receipt_limit" ||
                    stored.command.family === "books_office_rule" ||
                    stored.command.family === "books_fixed_entry" ||
                    stored.command.family === "books_asset"
                  ? "books.settings.change"
                  : stored.command.family === "books_payouts_post"
                    ? "books.payouts.post"
                    : stored.command.family === "books_bill_pay"
                      ? "books.bills.pay"
                      : stored.command.family === "books_year_close"
                        ? "books.year.close"
                        : stored.command.family === "shop_day_close"
                          ? "kitchen.shop_day.close"
                          : stored.command.family === "offer_price_allowance"
                            ? `commerce.offer_price_allowance.${stored.command.allowance.kind}`
                            : `agent.operations.${stored.command.operation.kind}`,
  };
}

function draftFailure(
  error: AgentOperationsError | PublishedResourceBoundaryError,
): AgentOperationsError {
  switch (error.code) {
    case "invalid_reference":
    case "not_published":
      return { code: "agent_operation_invalid", field: "scope" };
    case "revision_conflict":
      return { code: "agent_operation_conflict", field: "scope" };
    case "organisation_mismatch":
    case "merchant_mismatch":
    case "unavailable":
      return { code: "agent_operation_persistence_failed" };
    default:
      return error;
  }
}

function recordedFailure(
  receiptCode: string,
): AgentOperationsError | OperatorDraftError {
  if (isHandBakeRefusal(receiptCode)) return { code: receiptCode };
  if (isShopDayCloseRefusal(receiptCode)) return { code: receiptCode };
  switch (receiptCode) {
    case "workflow_revision_conflict":
    case "workflow_human_intervention":
    case "jev_key_unavailable":
    case "jev_feature_source_unavailable":
    case "jev_feature_unavailable":
    case "ledger_entry_already_reversed":
      return { code: receiptCode };
    case "agent_operation_conflict":
      return { code: "agent_operation_conflict", field: "record" };
    case "agent_operation_not_found":
      return { code: "agent_operation_not_found", field: "record" };
    case "agent_operation_invalid":
      return { code: "agent_operation_invalid", field: "record" };
    default:
      return { code: "agent_operation_persistence_failed" };
  }
}

export async function cancelOperatorConfigurationDraft(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    draftId: string;
    actorUserId: string;
    now: number;
  }>,
): Promise<Result<true, OperatorDraftError>> {
  const stored = await readOperatorDraft(
    input.db,
    input.organisationId,
    input.draftId,
  );
  if (stored === null) {
    return { ok: false, error: { code: "operator_draft_not_found" } };
  }
  if (stored.actorUserId !== input.actorUserId) {
    return { ok: false, error: { code: "operator_draft_actor_mismatch" } };
  }
  const cancelled = await input.db
    .prepare(
      `UPDATE operator_configuration_draft SET state = 'cancelled', decided_at = ?
      WHERE draft_id = ? AND organisation_id = ? AND state = 'pending'`,
    )
    .bind(input.now, input.draftId, input.organisationId)
    .run();
  return cancelled.meta.changes === 1
    ? { ok: true, value: true }
    : notPending(input);
}

async function notPending(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    draftId: string;
  }>,
): Promise<Result<never, OperatorDraftError>> {
  const current = await readOperatorDraft(
    input.db,
    input.organisationId,
    input.draftId,
  );
  return {
    ok: false,
    error: {
      code: "operator_draft_not_pending",
      state: current?.state ?? "cancelled",
    },
  };
}

export async function readOperatorDraft(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  draftId: string,
): Promise<OperatorConfigurationDraft | null> {
  const row = await db
    .prepare(
      `SELECT ${DRAFT_COLUMNS}
       FROM operator_configuration_draft
      WHERE organisation_id = ? AND draft_id = ?`,
    )
    .bind(organisationId, draftId)
    .first<Record<string, unknown>>();
  return row === null ? null : parseDraftRow(row);
}

function parseDraftRow(
  row: Record<string, unknown>,
): OperatorConfigurationDraft | null {
  const command = parseStoredCommand(row.command);
  if (
    typeof row.draftId !== "string" ||
    typeof row.organisationId !== "string" ||
    typeof row.caseId !== "string" ||
    typeof row.actorUserId !== "string" ||
    typeof row.actorPersonId !== "string" ||
    typeof row.commandDigest !== "string" ||
    typeof row.mutationId !== "string" ||
    typeof row.createdAt !== "number" ||
    typeof row.expiresAt !== "number" ||
    command === null
  ) {
    return null;
  }
  const facts = {
    draftId: row.draftId,
    organisationId: row.organisationId as OrganisationId,
    caseId: row.caseId,
    actorUserId: row.actorUserId,
    actorPersonId: row.actorPersonId,
    command,
    commandDigest: row.commandDigest,
    mutationId: row.mutationId,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
  };
  const { state, decidedAt, receiptCode } = row;
  if (state === "pending")
    return { ...facts, state, decidedAt: null, receiptCode: null };
  if (typeof decidedAt !== "number") return null;
  switch (state) {
    case "confirmed":
    case "cancelled":
    case "expired":
      return { ...facts, state, decidedAt, receiptCode: null };
    case "settled":
      return typeof receiptCode === "string"
        ? { ...facts, state, decidedAt, receiptCode }
        : null;
    default:
      return null;
  }
}

function parseStoredCommand(value: unknown): OperatorDraftCommand | null {
  if (typeof value !== "string") {
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(value);
  } catch {
    return null;
  }
  const parsed = parseDraftCommand(raw);
  return parsed.ok ? parsed.value : null;
}

function parseDeviceDraftCommand(raw: unknown): DeviceDraftCommand | null {
  if (!isRecord(raw)) return null;
  const { kind, deviceId, deviceName, reason } = raw;
  if (typeof deviceId !== "string" || typeof deviceName !== "string")
    return null;
  if (kind === "device_resume") return { kind, deviceId, deviceName };
  if (kind === "device_limits") {
    const limits = parseSensorLimits(raw.limits);
    return limits === null ? null : { kind, deviceId, deviceName, limits };
  }
  return kind === "device_restrict" && typeof reason === "string"
    ? { kind, deviceId, deviceName, reason }
    : null;
}

function parseDraftCommand(
  raw: unknown,
): Result<OperatorDraftCommand, OperatorDraftError | AgentOperationsError> {
  if (typeof raw === "object" && raw !== null && !Array.isArray(raw)) {
    const body = raw as Readonly<Record<string, unknown>>;
    if (body.family === "workflow_change") {
      const change = workflowChanges
        .use()
        .parseWorkflowChangeCommand(body.change);
      return change === null
        ? {
            ok: false,
            error: { code: "operator_draft_invalid", field: "change" },
          }
        : { ok: true, value: { family: "workflow_change", change } };
    }
    if (body.family === "hand_bake") {
      const bake = parseHandBakeDraft(body.bake);
      return bake === null
        ? {
            ok: false,
            error: { code: "operator_draft_invalid", field: "bake" },
          }
        : { ok: true, value: { family: "hand_bake", bake } };
    }
    if (body.family === "ledger_entry_reverse") {
      const reversal = parseLedgerEntryReverseDraft(body.reversal);
      return reversal === null
        ? {
            ok: false,
            error: { code: "operator_draft_invalid", field: "reversal" },
          }
        : { ok: true, value: { family: "ledger_entry_reverse", reversal } };
    }
    if (body.family === "books_receipt_limit") {
      const change = parseBooksReceiptLimitDraft(body.change);
      return change === null
        ? {
            ok: false,
            error: { code: "operator_draft_invalid", field: "change" },
          }
        : { ok: true, value: { family: "books_receipt_limit", change } };
    }
    if (body.family === "shop_day_close") {
      const close = parseShopDayCloseDraft(body.close);
      return close === null
        ? {
            ok: false,
            error: { code: "operator_draft_invalid", field: "close" },
          }
        : { ok: true, value: { family: "shop_day_close", close } };
    }
    if (body.family === "books_payouts_post") {
      const payouts = parseBooksPayoutsDraft(body.payouts);
      return payouts === null
        ? {
            ok: false,
            error: { code: "operator_draft_invalid", field: "payouts" },
          }
        : { ok: true, value: { family: "books_payouts_post", payouts } };
    }
    if (body.family === "books_fixed_entry") {
      const entry = parseBooksFixedEntryDraft(body.entry);
      return entry === null
        ? {
            ok: false,
            error: { code: "operator_draft_invalid", field: "entry" },
          }
        : { ok: true, value: { family: "books_fixed_entry", entry } };
    }
    if (body.family === "books_asset") {
      const asset = parseBooksAssetDraft(body.asset);
      return asset === null
        ? {
            ok: false,
            error: { code: "operator_draft_invalid", field: "asset" },
          }
        : { ok: true, value: { family: "books_asset", asset } };
    }
    if (body.family === "books_year_close") {
      const close = parseBooksYearCloseDraft(body.close);
      return close === null
        ? {
            ok: false,
            error: { code: "operator_draft_invalid", field: "close" },
          }
        : { ok: true, value: { family: "books_year_close", close } };
    }
    if (body.family === "books_bill_pay") {
      const payment = parseBooksBillPayDraft(body.payment);
      return payment === null
        ? {
            ok: false,
            error: { code: "operator_draft_invalid", field: "payment" },
          }
        : { ok: true, value: { family: "books_bill_pay", payment } };
    }
    if (body.family === "books_office_rule") {
      const change = parseBooksOfficeRuleDraft(body.change);
      return change === null
        ? {
            ok: false,
            error: { code: "operator_draft_invalid", field: "change" },
          }
        : { ok: true, value: { family: "books_office_rule", change } };
    }
    if (body.family === "jev_feature") {
      const command = parseJevDraftCommand(body.command);
      return command === null
        ? {
            ok: false,
            error: { code: "operator_draft_invalid", field: "command" },
          }
        : { ok: true, value: { family: "jev_feature", command } };
    }
    if (body.family === "device_command") {
      const command = parseDeviceDraftCommand(body.command);
      return command === null
        ? {
            ok: false,
            error: { code: "operator_draft_invalid", field: "command" },
          }
        : { ok: true, value: { family: "device_command", command } };
    }
    if (
      body.family === "agent_operation" ||
      body.family === "offer_price_allowance"
    ) {
      return parseDraftCommand(
        body.family === "agent_operation" ? body.operation : body.allowance,
      );
    }
    if (
      body.kind === "set_offer_price_allowance" ||
      body.kind === "withdraw_offer_price_allowance"
    ) {
      const allowance = parseOfferPriceAllowanceCommand(body);
      return allowance.ok
        ? {
            ok: true,
            value: {
              family: "offer_price_allowance",
              allowance: allowance.value,
            },
          }
        : {
            ok: false,
            error: { code: "operator_draft_invalid", field: "allowance" },
          };
    }
  }
  const operation = parseAgentOperationInput(raw);
  return operation.ok
    ? {
        ok: true,
        value: { family: "agent_operation", operation: operation.value },
      }
    : operation;
}
