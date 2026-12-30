import { errorMessage } from "@kiji-kinetics/std";
import type { StrictUnion, Variant } from "@kiji-kinetics/type-utils";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type {
  CodeModeBudgetError,
  CodeModeOrganisationCancelInput,
} from "./code-mode-budget";
import {
  codeModeExecutionEffectId,
  parseCodeModeExecutionRecord,
  type CodeModeExecutionRecord,
} from "./code-mode-execution-record";

type ReleasedReservationState = "cancelled" | "absent" | (string & {});

export type CodeModeExecutionRelease = StrictUnion<
  | {
      readonly kind: "released";
      readonly organisation: ReleasedReservationState;
      readonly platform: ReleasedReservationState;
    }
  | { readonly kind: "deferred"; readonly reason: string }
>;

export type CodeModeReservationCancel = (
  input: CodeModeOrganisationCancelInput,
) => Promise<Result<unknown, CodeModeBudgetError | { readonly code: string }>>;

type OpenExecutionRow = Record<string, SqlStorageValue> & {
  readonly request_envelope: string;
};

const EXECUTION_KIND = "code_mode_execution.v1";

export function readEndedCodeModeExecutions(
  sql: SqlStorage,
  activeExecutionId: string | null,
): CodeModeExecutionRecord[] {
  const rows = sql
    .exec<OpenExecutionRow>(
      `SELECT request_envelope FROM actor_outbox
       WHERE state_kind IN ('pending', 'dispatching')
         AND json_extract(request_envelope, '$.kind') = ?
       ORDER BY updated_at ASC LIMIT 8`,
      EXECUTION_KIND,
    )
    .toArray();
  const ended: CodeModeExecutionRecord[] = [];
  for (const row of rows) {
    const record = parseCodeModeExecutionRecord(row.request_envelope);
    if (record !== null && record.executionId !== activeExecutionId)
      ended.push(record);
  }
  return ended;
}

export async function releaseCodeModeReservation(input: {
  readonly record: CodeModeExecutionRecord;
  readonly organisation: CodeModeReservationCancel;
  readonly platform: CodeModeReservationCancel;
  readonly now: number;
}): Promise<CodeModeExecutionRelease> {
  const platform = await cancelAtOwner(input.platform, input.record, input.now);
  if (platform.kind === "deferred") return platform;
  const organisation = await cancelAtOwner(
    input.organisation,
    input.record,
    input.now,
  );
  if (organisation.kind === "deferred") return organisation;
  return {
    kind: "released",
    organisation: organisation.state,
    platform: platform.state,
  };
}

export function markCodeModeExecutionReleased(
  sql: SqlStorage,
  record: CodeModeExecutionRecord,
  release: Variant<CodeModeExecutionRelease, "released">,
  cause: { readonly relocationId?: string },
  now: number,
): boolean {
  const updated = sql.exec(
    `UPDATE actor_outbox SET state_kind = 'reconciled', state_projection = ?, updated_at = ?
     WHERE effect_id = ? AND state_kind IN ('pending', 'dispatching')
       AND json_extract(request_envelope, '$.kind') = ?`,
    JSON.stringify({
      kind: "execution_released",
      organisation: release.organisation,
      platform: release.platform,
      ...(cause.relocationId === undefined
        ? {}
        : { relocationId: cause.relocationId }),
      releasedAt: now,
    }),
    now,
    codeModeExecutionEffectId(record.executionId),
    EXECUTION_KIND,
  );
  return updated.rowsWritten === 1;
}

type OwnerRelease =
  | { readonly kind: "ended"; readonly state: ReleasedReservationState }
  | Variant<CodeModeExecutionRelease, "deferred">;

async function cancelAtOwner(
  cancel: CodeModeReservationCancel,
  record: CodeModeExecutionRecord,
  now: number,
): Promise<OwnerRelease> {
  for (const leaseId of heldLeases(record)) {
    let cancelled: Awaited<ReturnType<CodeModeReservationCancel>>;
    try {
      cancelled = await cancel({
        requestId: newRequestId(),
        organisationId: record.organisationId,
        executionId: record.executionId,
        leaseId,
        reason: "turn_cancelled",
        now,
      });
    } catch (error) {
      return { kind: "deferred", reason: errorMessage(error) };
    }
    if (cancelled.ok) return { kind: "ended", state: "cancelled" };
    const error = cancelled.error;
    if (error.code === "code_mode_reservation_not_found")
      return { kind: "ended", state: "absent" };
    if (error.code === "code_mode_reservation_invalid_transition")
      return {
        kind: "ended",
        state: "state" in error ? error.state : "ended",
      };
    if (error.code !== "code_mode_reservation_lease_conflict")
      return { kind: "deferred", reason: error.code };
  }
  return { kind: "deferred", reason: "code_mode_reservation_lease_conflict" };
}

function heldLeases(record: CodeModeExecutionRecord): readonly string[] {
  const authority = record.authority;
  switch (authority.kind) {
    case "generation_unrecorded":
      return [authority.leaseId];
    case "bound":
      return [authority.binding.leaseId];
    case "rebinding":
      return [authority.intended.leaseId, authority.binding.leaseId];
    default:
      return authority satisfies never;
  }
}
