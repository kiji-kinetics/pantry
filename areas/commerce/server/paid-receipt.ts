import {
  d1TransitionApplied,
  prepareD1Transition,
} from "@kiji-kinetics/tenancy/data/d1-transition";
import {
  machineTransition,
  type MachineEvent,
  type MachineState,
} from "@kiji-kinetics/std/state-machine";
import type { ConnectorDelivery } from "@kiji-kinetics/contracts";
import type { CommerceDeliveryV1 } from "@kiji-kinetics/commerce-client";
import { assertNever } from "@kiji-kinetics/std";

import { resolveActiveConnectorActorAtPlacement } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { parseDelivery } from "@kiji-kinetics/conversation/actors/connector/ingress-parsers";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import { readOperationsDestination } from "@kiji-kinetics/tenancy/data/operations-destination";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { ConnectorActorStub } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import {
  newRequestId,
  parseConnectorId,
  parseOrganisationId,
  type ConnectorId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import {
  configuredOrganisationDatabases,
  OrganisationExecutionScope,
} from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Result } from "@kiji-kinetics/kernel/result";
import { PAID_RECEIPT_MACHINE } from "./paid-receipt.machine";
import {
  paidPlacementConnectorDelivery,
  paidPlacements,
} from "./paid-placements";

type PaidReceiptState = MachineState<typeof PAID_RECEIPT_MACHINE>;
type PaidReceiptEvent = MachineEvent<typeof PAID_RECEIPT_MACHINE>;

const PAID_RECEIPT_PASS = {
  name: "paid_receipts",
  leaseMs: 60_000,
  firstRetryMs: 60_000,
  maxRetryMs: 15 * 60_000,
  lifetimeMs: 24 * 60 * 60_000,
  page: 20,
} as const;

type PaidReceiptRow = Readonly<{
  organisationId: OrganisationId;
  receiptId: string;
  connectorId: ConnectorId;
  delivery: ConnectorDelivery;
  state: Extract<PaidReceiptState, "pending" | "failed">;
  attempts: number;
  revision: number;
  createdAt: number;
}>;

export async function recordPaidReceipts(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    delivery: CommerceDeliveryV1;
    merchantId: string;
    addressedAt: number;
    now: number;
  }>,
): Promise<Result<{ recorded: number }, { code: string }>> {
  const placements = paidPlacements(input.delivery, input.merchantId);
  if (placements.length === 0) return { ok: true, value: { recorded: 0 } };
  const destination = await readOperationsDestination(
    input.scope.database,
    input.scope.organisationId,
  );
  if (!destination.ok) {
    if (destination.error === "operations_destination_unavailable")
      return {
        ok: false,
        error: { code: "commerce_slack_receipt_destination_unavailable" },
      };
    if (destination.error === "operations_destination_invalid")
      traceWarn("commerce.paid_receipt_destination_invalid", {
        requestId: newRequestId(),
        organisation_id: input.scope.organisationId,
      });
    return { ok: true, value: { recorded: 0 } };
  }
  const connectorId = destination.value.connectorId;
  const rows = placements.map((placement) => {
    const delivery = paidPlacementConnectorDelivery({
      destination: destination.value,
      placement,
      providerDeliveryId: input.delivery.deliveryId,
      addressedAt: input.addressedAt,
    });
    return {
      orderId: placement.orderId,
      row: {
        organisationId: input.scope.organisationId,
        receiptId: delivery.deliveryId,
        connectorId,
        delivery,
        state: "pending",
        attempts: 0,
        revision: 1,
        createdAt: input.now,
      } satisfies PaidReceiptRow,
    };
  });
  let inserted: readonly D1Result[];
  try {
    inserted = await input.scope.database.batch(
      rows.map(({ orderId, row }) =>
        input.scope.database
          .prepare(
            `INSERT INTO paid_receipt (
               organisation_id, receipt_id, order_id, connector_id, delivery_json,
               state, failure_reason, attempts, next_attempt_at, revision,
               created_at, updated_at, sent_at
             ) VALUES (?, ?, ?, ?, ?, 'pending', NULL, 0, ?, 1, ?, ?, NULL)
             ON CONFLICT (organisation_id, receipt_id) DO NOTHING`,
          )
          .bind(
            row.organisationId,
            row.receiptId,
            orderId,
            row.connectorId,
            JSON.stringify(row.delivery),
            input.now + PAID_RECEIPT_PASS.leaseMs,
            input.now,
            input.now,
          ),
      ),
    );
  } catch {
    return {
      ok: false,
      error: { code: "commerce_paid_receipt_record_failed" },
    };
  }
  const connectors = new ConnectorStubs(input.env, input.scope, input.now);
  for (const [index, { row }] of rows.entries()) {
    if (inserted[index]?.meta.changes !== 1) continue;
    await attemptPaidReceipt(input.scope, connectors, row, input.now);
  }
  return { ok: true, value: { recorded: rows.length } };
}

export async function runScheduledPaidReceiptDelivery(
  env: Env,
  now: number,
): Promise<void> {
  for (const database of configuredOrganisationDatabases(env)) {
    let organisations: readonly OrganisationId[];
    try {
      organisations = await dueOrganisations(database, now);
    } catch {
      traceWarn("commerce.paid_receipt_pass_read_failed", {
        requestId: newRequestId(),
        reconciler: PAID_RECEIPT_PASS.name,
      });
      continue;
    }
    for (const organisationId of organisations) {
      try {
        const scope = await OrganisationExecutionScope.resolve(
          env,
          organisationId,
        );
        if (!scope.ok || scope.value.database !== database) continue;
        await deliverDuePaidReceipts({ env, scope: scope.value, now });
      } catch {
        traceWarn("commerce.paid_receipt_pass_failed", {
          requestId: newRequestId(),
          reconciler: PAID_RECEIPT_PASS.name,
          organisation_id: organisationId,
        });
      }
    }
  }
}

async function deliverDuePaidReceipts(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    now: number;
  }>,
): Promise<void> {
  const connectors = new ConnectorStubs(input.env, input.scope, input.now);
  const due = await dueReceipts(input.scope, input.now);
  for (const row of due) {
    if (lifetimeEnded(row, input.now)) {
      await movePaidReceipt(input.scope.database, row, "expire", {
        reason: "paid_receipt_lifetime_ended",
        now: input.now,
      });
      continue;
    }
    const claimed = await input.scope.database
      .prepare(
        `UPDATE paid_receipt
         SET next_attempt_at = ?, revision = revision + 1, updated_at = ?
         WHERE organisation_id = ? AND receipt_id = ?
           AND state = ? AND revision = ?`,
      )
      .bind(
        input.now + PAID_RECEIPT_PASS.leaseMs,
        input.now,
        row.organisationId,
        row.receiptId,
        row.state,
        row.revision,
      )
      .run();
    if (claimed.meta.changes !== 1) continue;
    await attemptPaidReceipt(
      input.scope,
      connectors,
      { ...row, revision: row.revision + 1 },
      input.now,
    );
  }
}

async function attemptPaidReceipt(
  scope: OrganisationExecutionScope,
  connectors: ConnectorStubs,
  row: PaidReceiptRow,
  now: number,
): Promise<void> {
  const outcome = await sendToConnector(connectors, row, now);
  const attempted = { ...row, attempts: row.attempts + 1 };
  try {
    switch (outcome.kind) {
      case "sent":
        await movePaidReceipt(scope.database, attempted, "send", { now });
        return;
      case "failed":
        await movePaidReceipt(scope.database, attempted, "fail", {
          reason: outcome.reason,
          now,
        });
        return;
      case "refused":
        await movePaidReceipt(scope.database, attempted, "refuse", {
          reason: outcome.reason,
          now,
        });
        return;
      default:
        assertNever(outcome, "Unexpected paid receipt outcome");
    }
  } catch {
    traceWarn("commerce.paid_receipt_write_failed", {
      requestId: newRequestId(),
      reconciler: PAID_RECEIPT_PASS.name,
      organisation_id: scope.organisationId,
    });
  }
}

type ConnectorOutcome =
  | Readonly<{ kind: "sent" }>
  | Readonly<{ kind: "failed" | "refused"; reason: string }>;

async function sendToConnector(
  connectors: ConnectorStubs,
  row: PaidReceiptRow,
  now: number,
): Promise<ConnectorOutcome> {
  const connector = await connectors.resolve(row.connectorId);
  if (!connector.ok) return { kind: "failed", reason: connector.error };
  let result: Awaited<ReturnType<ConnectorActorStub["deliver"]>>;
  try {
    result = await connector.value.deliver({
      identity: {
        organisationId: row.organisationId,
        connectorId: row.connectorId,
      },
      delivery: row.delivery,
      requestedAt: now,
    });
  } catch {
    return {
      kind: "failed",
      reason: "commerce_slack_receipt_connector_unavailable",
    };
  }
  if (!result.ok)
    return {
      kind: "failed",
      reason: `commerce_slack_receipt_connector_${result.error.code}`,
    };
  switch (result.value.kind) {
    case "delivered":
    case "already_delivered":
      return { kind: "sent" };
    case "retry":
      return {
        kind: "failed",
        reason: `commerce_slack_receipt_retry_${result.value.reason}`,
      };
    case "rejected":
      return {
        kind: "refused",
        reason: `commerce_slack_receipt_rejected_${result.value.reason}`,
      };
    default:
      return assertNever(result.value, "Unexpected Connector delivery result");
  }
}

class ConnectorStubs {
  readonly #stubs = new Map<
    ConnectorId,
    Promise<Result<ConnectorActorStub, string>>
  >();

  constructor(
    private readonly env: Env,
    private readonly scope: OrganisationExecutionScope,
    private readonly now: number,
  ) {}

  resolve(
    connectorId: ConnectorId,
  ): Promise<Result<ConnectorActorStub, string>> {
    let stub = this.#stubs.get(connectorId);
    if (stub === undefined) {
      stub = this.load(connectorId);
      this.#stubs.set(connectorId, stub);
    }
    return stub;
  }

  private async load(
    connectorId: ConnectorId,
  ): Promise<Result<ConnectorActorStub, string>> {
    try {
      const connector = await resolveActiveConnectorActorAtPlacement({
        env: this.env,
        namespace: this.env.CONNECTOR,
        organisationId: this.scope.organisationId,
        connectorId,
        placement: this.scope.placement,
        now: this.now,
      });
      return connector.ok
        ? connector
        : {
            ok: false,
            error: `commerce_slack_receipt_actor_${connector.error.code}`,
          };
    } catch {
      return { ok: false, error: "commerce_slack_receipt_actor_unavailable" };
    }
  }
}

async function movePaidReceipt(
  database: OrganisationDatabase,
  row: PaidReceiptRow,
  event: PaidReceiptEvent,
  fields: Readonly<{ now: number; reason?: string }>,
): Promise<boolean> {
  const move =
    event === "expire"
      ? machineTransition(PAID_RECEIPT_MACHINE, row.state, event, {
          lifetime_ended: () => lifetimeEnded(row, fields.now),
        })
      : machineTransition(PAID_RECEIPT_MACHINE, row.state, event);
  if (!move.allowed) return false;
  const next = move.to;
  const failed = next === "failed";
  const nextAttemptAt = failed ? fields.now + retryDelay(row.attempts) : null;
  const written = await prepareD1Transition(
    database,
    PAID_RECEIPT_MACHINE.store,
    {
      where: {
        organisation_id: row.organisationId,
        receipt_id: row.receiptId,
      },
      from: { state: row.state, revision: row.revision },
      to: next,
      set: {
        failure_reason: next === "sent" ? null : (fields.reason ?? null),
        attempts: row.attempts,
        next_attempt_at: nextAttemptAt,
        sent_at: next === "sent" ? fields.now : null,
      },
      updatedAt: fields.now,
    },
  ).run();
  return d1TransitionApplied(written);
}

function lifetimeEnded(row: PaidReceiptRow, now: number): boolean {
  return now - row.createdAt >= PAID_RECEIPT_PASS.lifetimeMs;
}

function retryDelay(attempts: number): number {
  return Math.min(
    PAID_RECEIPT_PASS.maxRetryMs,
    PAID_RECEIPT_PASS.firstRetryMs * 2 ** Math.max(0, attempts - 1),
  );
}

async function dueOrganisations(
  database: OrganisationDatabase,
  now: number,
): Promise<readonly OrganisationId[]> {
  const rows = await database
    .prepare(
      `SELECT DISTINCT organisation_id AS organisationId
       FROM paid_receipt
       WHERE state IN ('pending', 'failed') AND next_attempt_at <= ?
       LIMIT 100`,
    )
    .bind(now)
    .all<Record<string, unknown>>();
  const organisations: OrganisationId[] = [];
  for (const row of rows.results) {
    if (typeof row.organisationId !== "string") continue;
    const organisationId = parseOrganisationId(row.organisationId);
    if (organisationId.ok) organisations.push(organisationId.value);
  }
  return organisations;
}

async function dueReceipts(
  scope: OrganisationExecutionScope,
  now: number,
): Promise<readonly PaidReceiptRow[]> {
  const rows = await scope.database
    .prepare(
      `SELECT receipt_id AS receiptId, connector_id AS connectorId,
              delivery_json AS deliveryJson, state, attempts, revision,
              created_at AS createdAt
       FROM paid_receipt
       WHERE organisation_id = ? AND state IN ('pending', 'failed')
         AND next_attempt_at <= ?
       ORDER BY next_attempt_at, receipt_id
       LIMIT ?`,
    )
    .bind(scope.organisationId, now, PAID_RECEIPT_PASS.page)
    .all<Record<string, unknown>>();
  const due: PaidReceiptRow[] = [];
  for (const row of rows.results) {
    const parsed = parseReceiptRow(scope.organisationId, row);
    if (parsed !== null) due.push(parsed);
    else
      traceWarn("commerce.paid_receipt_unreadable", {
        requestId: newRequestId(),
        reconciler: PAID_RECEIPT_PASS.name,
        organisation_id: scope.organisationId,
      });
  }
  return due;
}

function parseReceiptRow(
  organisationId: OrganisationId,
  row: Record<string, unknown>,
): PaidReceiptRow | null {
  if (
    typeof row.receiptId !== "string" ||
    typeof row.connectorId !== "string" ||
    typeof row.deliveryJson !== "string" ||
    (row.state !== "pending" && row.state !== "failed") ||
    typeof row.attempts !== "number" ||
    typeof row.revision !== "number" ||
    typeof row.createdAt !== "number"
  )
    return null;
  const connectorId = parseConnectorId(row.connectorId);
  let delivery: ConnectorDelivery | null;
  try {
    delivery = parseDelivery(JSON.parse(row.deliveryJson));
  } catch {
    delivery = null;
  }
  if (!connectorId.ok || delivery === null) return null;
  return {
    organisationId,
    receiptId: row.receiptId,
    connectorId: connectorId.value,
    delivery,
    state: row.state,
    attempts: row.attempts,
    revision: row.revision,
    createdAt: row.createdAt,
  };
}
