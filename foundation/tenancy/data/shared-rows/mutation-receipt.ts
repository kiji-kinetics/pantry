import { assertNever } from "@kiji-kinetics/std";
import {
  configuredOrganisationDatabases,
  type OrganisationExecutionScope,
  type OrganisationPlacementBindings,
} from "../../organisation-execution-scope";
import type {
  ControlMutationBoundary,
  ControlMutationIdentity,
  ControlMutationReceiptScope,
  ControlMutationReplay,
} from "../control-mutation";
import type {
  GlobalQuerySource,
  OrganisationQuerySource,
  QuerySource,
} from "../query-source";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";

type MutationReceiptRow = {
  readonly requestHash: unknown;
  readonly responseStatus: unknown;
  readonly responseBody: unknown;
};

const MUTATION_RECEIPT_TTL_MS = 24 * 60 * 60 * 1_000;
const EXPIRED_RECEIPT_PAGE = 500;

export async function readControlMutationReplay(input: {
  readonly db: QuerySource;
  readonly scope: ControlMutationReceiptScope;
  readonly boundary: ControlMutationBoundary;
}): Promise<ControlMutationReplay> {
  const row = await input.db
    .prepare(
      `SELECT request_hash AS requestHash, response_status AS responseStatus,
            response_body AS responseBody
     FROM control_mutation_receipt
     WHERE user_id = ? AND organisation_scope = ? AND route = ?
       AND operation = ? AND idempotency_key = ?`,
    )
    .bind(
      input.scope.userId,
      input.scope.organisationScope,
      input.scope.route,
      input.scope.operation,
      input.boundary.idempotencyKey,
    )
    .first<MutationReceiptRow>();
  if (row === null) {
    return { kind: "absent" };
  }
  if (row.requestHash !== input.boundary.requestHash) {
    return { kind: "conflict" };
  }
  if (
    typeof row.responseStatus !== "number" ||
    typeof row.responseBody !== "string"
  ) {
    throw new Error("control mutation receipt is corrupt");
  }
  return {
    kind: "replay",
    receipt: {
      responseStatus: row.responseStatus,
      responseBody: JSON.parse(row.responseBody),
    },
  };
}

export type LastControlMutation = Readonly<{
  route: string;
  operation: string;
  idempotencyKey: string;
  responseBody: unknown;
}>;

export async function readLastControlMutation(
  db: QuerySource,
  made: Pick<ControlMutationReceiptScope, "userId" | "organisationScope"> &
    Readonly<{
      since: number;
      operationRoute: string;
      screenId: string | null;
    }>,
): Promise<LastControlMutation | null> {
  const row = await db
    .prepare(
      `SELECT route, operation, idempotency_key AS idempotencyKey,
              response_body AS responseBody
         FROM control_mutation_receipt
        WHERE user_id = ?1 AND organisation_scope = ?2 AND created_at > ?3
          AND response_status BETWEEN 200 AND 299
          AND CASE WHEN route = ?4
            THEN json_extract(response_body, '$.screenId') IS ?5
              AND ifnull(json_extract(response_body, '$.outcome.changed'), 1) <> 0
            ELSE ?5 IS NULL END
        ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    )
    .bind(
      made.userId,
      made.organisationScope,
      made.since,
      made.operationRoute,
      made.screenId,
    )
    .first<LastControlMutation & Readonly<{ responseBody: string }>>();
  return row === null
    ? null
    : { ...row, responseBody: JSON.parse(row.responseBody) as unknown };
}

type ControlMutationReceiptInput = {
  readonly scope: ControlMutationReceiptScope;
  readonly boundary: ControlMutationBoundary;
  readonly identity: ControlMutationIdentity;
  readonly responseStatus: number;
  readonly responseBody: unknown;
};

export function prepareControlMutationReceipt(
  db: QuerySource,
  input: ControlMutationReceiptInput,
): D1PreparedStatement {
  return controlMutationReceiptStatement(db, input, { kind: "unconditional" });
}

export function prepareControlMutationReceiptAfterWrite(
  db: QuerySource,
  input: ControlMutationReceiptInput,
): D1PreparedStatement {
  return controlMutationReceiptStatement(db, input, {
    kind: "preceding_write",
  });
}

export function prepareControlMutationReceiptCompletion(
  db: QuerySource,
  input: Readonly<{
    receiptId: string;
    requestHash: string;
    responseBody: unknown;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE control_mutation_receipt SET response_status = 200, response_body = ?
       WHERE receipt_id = ? AND request_hash = ? AND response_status = 202`,
    )
    .bind(
      JSON.stringify(input.responseBody),
      input.receiptId,
      input.requestHash,
    );
}

export function prepareOrganisationControlMutationReceipt(
  db: QuerySource,
  input: ControlMutationReceiptInput & {
    readonly executionScope: OrganisationExecutionScope;
  },
): D1PreparedStatement {
  return controlMutationReceiptStatement(db, input, {
    kind: "organisation_placement",
    executionScope: input.executionScope,
  });
}

function controlMutationReceiptStatement(
  db: QuerySource,
  input: ControlMutationReceiptInput,
  admission:
    | { readonly kind: "unconditional"; readonly executionScope?: never }
    | { readonly kind: "preceding_write"; readonly executionScope?: never }
    | {
        readonly kind: "organisation_placement";
        readonly executionScope: OrganisationExecutionScope;
      },
): D1PreparedStatement {
  let condition: string;
  let bindings: readonly (string | number)[];
  switch (admission.kind) {
    case "unconditional":
      condition = "";
      bindings = [];
      break;
    case "preceding_write":
      condition = " WHERE changes() = 1";
      bindings = [];
      break;
    case "organisation_placement": {
      const scope = admission.executionScope;
      condition = ` WHERE ? = ? AND EXISTS (
        SELECT 1 FROM organisation_placement WHERE organisation_id = ?
        AND placement_epoch = ? AND placement_cell_id = ?
        AND fence_token = ? AND status = 'active')`;
      bindings = [
        input.scope.organisationScope,
        scope.organisationId,
        scope.organisationId,
        scope.placement.placementEpoch,
        scope.placement.placementCellId,
        scope.fenceToken,
      ];
      break;
    }
    default:
      return assertNever(admission);
  }
  return db
    .prepare(
      `INSERT INTO control_mutation_receipt (
       receipt_id, user_id, organisation_scope, route, operation,
       idempotency_key, request_hash, response_status, response_body,
       created_at, expires_at
     ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${condition}`,
    )
    .bind(
      input.identity.receiptId,
      input.scope.userId,
      input.scope.organisationScope,
      input.scope.route,
      input.scope.operation,
      input.boundary.idempotencyKey,
      input.boundary.requestHash,
      input.responseStatus,
      JSON.stringify(input.responseBody),
      input.identity.createdAt,
      input.identity.createdAt + MUTATION_RECEIPT_TTL_MS,
      ...bindings,
    );
}

export function prepareBootstrapReceiptPublication(
  directory: GlobalQuerySource,
  input: Readonly<{
    receiptId: string;
    requestHash: string;
    responseBody: unknown;
    organisationId: OrganisationId;
    fenceToken: string;
  }>,
): D1PreparedStatement {
  return directory
    .prepare(
      `UPDATE control_mutation_receipt SET response_status = 201, response_body = ?
       WHERE receipt_id = ? AND request_hash = ? AND response_status = 202
       AND EXISTS (SELECT 1 FROM organisation_placement WHERE organisation_id = ? AND placement_epoch = 1 AND fence_token = ? AND status = 'active')`,
    )
    .bind(
      JSON.stringify(input.responseBody),
      input.receiptId,
      input.requestHash,
      input.organisationId,
      input.fenceToken,
    );
}

function prepareExpiredReceiptsDeletion(
  db: QuerySource,
  now: number,
): D1PreparedStatement {
  return db
    .prepare(
      `DELETE FROM control_mutation_receipt WHERE receipt_id IN (
         SELECT receipt_id FROM control_mutation_receipt
         WHERE expires_at <= ? AND response_status <> 202
         ORDER BY expires_at LIMIT ?)`,
    )
    .bind(now, EXPIRED_RECEIPT_PAGE);
}

export async function deleteExpiredMutationReceipts(
  env: OrganisationPlacementBindings,
  now: number,
): Promise<void> {
  await prepareExpiredReceiptsDeletion(env.DB, now).run();
  for (const database of configuredOrganisationDatabases(env))
    await prepareExpiredReceiptsDeletion(database, now).run();
}

export function prepareExpiredOrganisationReceiptsDeletion(
  db: OrganisationQuerySource,
  organisationId: OrganisationId,
  now: number,
): D1PreparedStatement {
  return db
    .prepare(
      `DELETE FROM control_mutation_receipt
       WHERE organisation_scope = ? AND expires_at <= ?`,
    )
    .bind(organisationId, now);
}
