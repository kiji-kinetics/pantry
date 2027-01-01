import {
  CODE_MODE_PRICE_BOOK_REVISION_V2,
  type CodeModeCapabilityClaimInput,
  type CodeModeCapabilityCompleteInput,
  type CodeModeLeaseRebindInput,
  type CodeModeOrganisationCancelInput,
  type CodeModeOrganisationReconcileInput,
  type CodeModeOrganisationReserveInput,
  type CodeModeOrganisationSettleInput,
  type WorkspaceExecutorAllocationCancelInput,
  type WorkspaceExecutorAllocationParent,
  type WorkspaceExecutorAllocationReserveInput,
  type WorkspaceExecutorAllocationSettleInput,
} from "@kiji-kinetics/agent/actors/code-mode-budget";
import type { CodeModePlatformAdmissionControlInput } from "@kiji-kinetics/agent/actors/code-mode-platform-governor";

import type { Row } from "../support";
import {
  applied,
  canonical,
  change,
  columnOf,
  describes,
  entryKey,
  malformed,
  rowsIn,
  type Entries,
  type LedgerTables,
  type Ruling,
} from "./judge";

const MILLION = 1_000_000;
const CALLS = { total: 8, atOnce: 2, inputBytes: 65_536, outputBytes: 24_576 };
const ALLOCATION = {
  cost: 250,
  inputBytes: 32 * 1_024 * 1_024,
  outputBytes: 1_024 * 1_024,
  durationMs: 30_000,
};
const COST_WITH_WORKSPACE = 1_250;

export const PLATFORM = {
  name: "platform",
  executions: "code_mode_platform_reservation",
  allocations: "code_mode_platform_workspace_allocation",
  live: 8,
  liveAllocations: 4,
  dayCost: 100 * MILLION,
  monthCost: 1_000 * MILLION,
  minuteCost: 10 * MILLION,
} as const;
export const ORGANISATION = {
  name: "organisation",
  executions: "code_execution_reservation",
  allocations: "code_execution_nested_allocation",
  live: 2,
  liveAllocations: Infinity,
  dayCost: 25 * MILLION,
  monthCost: 250 * MILLION,
  minuteCost: Infinity,
} as const;
export type CodeModeLedger = typeof PLATFORM | typeof ORGANISATION;

const COUNTERS = "code_execution_call_counter";
const CALL = "code_execution_call";
const RECEIPTS = "code_execution_receipt";
const RECONCILIATIONS = "code_execution_reconciliation";
const CONTROL = "code_mode_platform_control";
const WORKSPACE_CONTROL = "code_mode_platform_workspace_control";
const CUTOVER = "code_mode_platform_cutover_control";
const OPERATOR_REQUESTS = "code_mode_platform_operator_request";

export const PLATFORM_TABLES: LedgerTables = {
  [PLATFORM.executions]: ["execution_id"],
  [PLATFORM.allocations]: ["allocation_id"],
  [CONTROL]: ["singleton"],
  [WORKSPACE_CONTROL]: ["singleton"],
  [CUTOVER]: ["singleton"],
  [OPERATOR_REQUESTS]: ["idempotency_key"],
};
export const ORGANISATION_TABLES: LedgerTables = {
  organisation_meta: ["organisation_id"],
  [ORGANISATION.executions]: ["execution_id"],
  [ORGANISATION.allocations]: ["allocation_id"],
  [COUNTERS]: ["execution_id"],
  [CALL]: ["execution_id", "call_id"],
  [RECEIPTS]: ["execution_id"],
  [RECONCILIATIONS]: ["execution_id"],
};

const NOT_ACTIVE = "organisation_not_active";
export const MALFORMED = "invalid_code_mode_budget_input";

export const executionsIn = (ledger: CodeModeLedger, entries: Entries) =>
  rowsIn(entries, ledger.executions);

const allocationsIn = (ledger: CodeModeLedger, entries: Entries) =>
  rowsIn(entries, ledger.allocations);

export const openIn = (ledger: CodeModeLedger, entries: Entries): Row[] =>
  [...executionsIn(ledger, entries), ...allocationsIn(ledger, entries)].filter(
    ({ state }) => state === "reserved",
  );

export function mayExpire(row: Row, now: Row | undefined): boolean {
  return (
    now !== undefined &&
    row.state === "reserved" &&
    now.state === "expired" &&
    Number(now.terminal_at) >= Number(row.lease_expires_at)
  );
}

const periodOf = (now: number) => {
  const date = new Date(now).toISOString();
  return {
    utc_day: date.slice(0, 10),
    utc_month: date.slice(0, 7),
    burn_bucket: Math.floor(now / 60_000),
  };
};

const ended = (now: number, state: string, reason: string | null): Row => ({
  state,
  lease_expires_at: null,
  terminal_at: now,
  terminal_reason: reason,
});

function expiries(ledger: CodeModeLedger, entries: Entries, now: number) {
  return new Map(
    [...entries]
      .filter(
        ([key, row]) =>
          (key.startsWith(`${ledger.executions}/`) ||
            key.startsWith(`${ledger.allocations}/`)) &&
          row.state === "reserved" &&
          Number(row.lease_expires_at) <= now,
      )
      .map(([key]) => [key, ended(now, "expired", "lease_expired")]),
  );
}

function costOf(row: Row): number {
  if (row.state === "settled" || row.state === "reconciled")
    return Number(row.actual_cost_micros);
  return row.terminal_reason === "admission_compensated"
    ? 0
    : Number(row.reserved_cost_micros);
}

const charged = (ledger: CodeModeLedger, entries: Entries) => [
  ...executionsIn(ledger, entries),
  ...allocationsIn(ledger, entries).filter(
    ({ parent_kind }) => parent_kind === "attachment_preparation",
  ),
];

const sum = (rows: readonly Row[], cost: (row: Row) => number) =>
  rows.reduce((total, row) => total + cost(row), 0);

export function moneyLeft(
  ledger: CodeModeLedger,
  entries: Entries,
  now: number,
): Readonly<{ day: number; month: number; minute: number }> {
  const period = periodOf(now);
  const rows = charged(ledger, entries);
  const spent = (column: keyof typeof period) =>
    sum(
      rows.filter((row) => row[column] === period[column]),
      column === "burn_bucket"
        ? (row) => Number(row.reserved_cost_micros)
        : costOf,
    );
  return {
    day: ledger.dayCost - spent("utc_day"),
    month: ledger.monthCost - spent("utc_month"),
    minute: ledger.minuteCost - spent("burn_bucket"),
  };
}

function moneyRefusals(
  ledger: CodeModeLedger,
  entries: Entries,
  now: number,
  cost: number,
): Record<string, boolean> {
  const left = moneyLeft(ledger, entries, now);
  return {
    [`code_mode_${ledger.name}_daily_budget_exceeded`]: cost > left.day,
    [`code_mode_${ledger.name}_monthly_budget_exceeded`]: cost > left.month,
    code_mode_platform_burn_rate_exceeded: cost > left.minute,
  };
}

const isOpen = (entries: Entries, table: string) =>
  entries.get(entryKey(table, 1))?.enabled === 1;

function columnsOf(input: Readonly<Record<string, unknown>>): Row {
  return Object.fromEntries(
    Object.entries(input).map(([field, value]) => {
      const column = columnOf(field);
      return value !== null && typeof value === "object"
        ? [`${column}_json`, canonical(value)]
        : [column, value as string | number | null];
    }),
  );
}

const contentOf = (request: unknown, row: Row) =>
  canonical(
    Object.entries({ ...(request as object), requestId: null, now: null })
      .filter(([field]) => field === "parent" || isStored(field, row))
      .sort(([left], [right]) => (left < right ? -1 : 1)),
  );

const isStored = (field: string, row: Row) =>
  columnOf(field) in row || `${columnOf(field)}_json` in row;

export class CodeModeRules {
  readonly #ledger: CodeModeLedger;
  readonly #organisationId: string | undefined;
  readonly #requests = new Map<string, unknown>();

  constructor(ledger: CodeModeLedger, organisationId?: string) {
    this.#ledger = ledger;
    this.#organisationId = organisationId;
  }

  reserve(input: CodeModeOrganisationReserveInput, before: Entries): Ruling {
    const ledger = this.#ledger;
    const { now, always } = this.#first(before, input.now);
    const key = entryKey(ledger.executions, input.executionId);
    const row = now.get(key);
    const known = this.#known(key, row, input);
    const isNew = row === undefined;
    const rows = executionsIn(ledger, now);
    this.#remember(key, row, input);
    return {
      always,
      subject: key,
      refusals: {
        ...this.#host(now, input.organisationId, "active"),
        code_mode_platform_disabled: this.#isFrozen(now, CONTROL),
        code_mode_reservation_conflict: isNew
          ? rows.some(
              (other) =>
                other.organisation_id === input.organisationId &&
                other.session_id === input.sessionId &&
                other.turn_id === input.turnId,
            )
          : !known ||
            row.state !== "reserved" ||
            row.lease_id !== input.leaseId,
        [`code_mode_${ledger.name}_concurrency_exceeded`]:
          isNew &&
          rows.filter(({ state }) => state === "reserved").length >=
            ledger.live,
        ...(isNew &&
          moneyRefusals(ledger, now, input.now, input.reservedCostMicros)),
      },
      ...(isNew && {
        changes: change(
          [
            key,
            {
              ...columnsOf(input),
              ...periodOf(input.now),
              state: "reserved",
              reserved_at: input.now,
            },
          ],
          ...(ledger.name === "organisation"
            ? [
                [
                  entryKey(COUNTERS, input.executionId),
                  {
                    execution_id: input.executionId,
                    capability_calls: 0,
                    in_flight_calls: 0,
                    input_bytes: 0,
                    output_bytes: 0,
                  },
                ] as const,
              ]
            : []),
        ),
      }),
      isAnswer: (value, after) => describes(value, after.get(key)),
    };
  }

  settle(input: CodeModeOrganisationSettleInput, before: Entries): Ruling {
    const ledger = this.#ledger;
    const { now, always } = this.#first(before, input.now);
    const key = entryKey(ledger.executions, input.executionId);
    const row = now.get(key);
    const counter = now.get(entryKey(COUNTERS, input.executionId));
    const receipt = {
      receipt_id: input.receiptId,
      receipt_digest: input.receiptDigest,
      actual_cost_micros: input.actualCostMicros,
      outcome: input.outcome,
    };
    const usage = {
      capability_calls: input.capabilityCalls,
      input_bytes: input.inputBytes,
      output_bytes: input.outputBytes,
    };
    const isCounted = holds(counter, usage);
    const isOrganisation = ledger.name === "organisation";
    const isLive = row?.state === "reserved";
    return {
      always,
      subject: key,
      refusals: {
        ...this.#host(now, input.organisationId),
        ...fence(row, input),
        code_mode_reservation_expired:
          isOrganisation && row?.state === "expired",
        code_mode_reservation_invalid_transition:
          row !== undefined &&
          !isLive &&
          row.state !== "settled" &&
          !(isOrganisation && row.state === "expired"),
        code_mode_cost_exceeds_reservation:
          isLive && input.actualCostMicros > Number(row.reserved_cost_micros),
        code_mode_capability_calls_in_flight:
          isLive && isOrganisation && counter?.in_flight_calls !== 0,
        code_mode_reservation_conflict:
          (isLive && isOrganisation && !isCounted) ||
          (row?.state === "settled" && !holds(row, receipt)),
      },
      ...(isLive && {
        changes: change(
          [key, { ...ended(input.now, "settled", null), ...receipt }],
          ...(isOrganisation
            ? [
                [
                  entryKey(RECEIPTS, input.executionId),
                  {
                    execution_id: input.executionId,
                    price_book_revision: row.price_book_revision ?? null,
                    settled_at: input.now,
                    ...receipt,
                    ...usage,
                  },
                ] as const,
              ]
            : []),
        ),
      }),
      isAnswer: (value, after) => describes(value, after.get(key)),
    };
  }

  cancel(input: CodeModeOrganisationCancelInput, before: Entries): Ruling {
    const { now, always } = this.#first(before, input.now);
    const key = entryKey(this.#ledger.executions, input.executionId);
    return {
      always,
      ...cancelled(key, now.get(key), input, {
        ...this.#host(now, input.organisationId),
        ...fence(now.get(key), input),
      }),
    };
  }

  rebind(input: CodeModeLeaseRebindInput, before: Entries): Ruling {
    const { now, always } = this.#first(before, input.now);
    const key = entryKey(this.#ledger.executions, input.executionId);
    const row = now.get(key);
    const isBound = (to: typeof input.next) =>
      row?.lease_id === to.leaseId &&
      row.runtime_generation === to.runtimeGeneration;
    return {
      always,
      subject: key,
      refusals: {
        ...this.#host(now, input.organisationId, "active"),
        code_mode_platform_disabled: this.#isFrozen(now, CONTROL),
        code_mode_reservation_not_found:
          row?.organisation_id !== input.organisationId,
        code_mode_reservation_conflict:
          row !== undefined && row.admission_digest !== input.admissionDigest,
        code_mode_reservation_lease_conflict:
          !isBound(input.previous) && !isBound(input.next),
        code_mode_reservation_expired: row?.state === "expired",
        code_mode_reservation_invalid_transition:
          row !== undefined &&
          row.state !== "expired" &&
          row.state !== "reserved",
      },
      changes: change([
        key,
        {
          lease_id: input.next.leaseId,
          runtime_generation: input.next.runtimeGeneration,
        },
      ]),
      isAnswer: (value, after) => describes(value, after.get(key)),
    };
  }

  reconcile(
    input: CodeModeOrganisationReconcileInput,
    before: Entries,
  ): Ruling {
    const key = entryKey(this.#ledger.executions, input.executionId);
    const row = before.get(key);
    const isReconciled = row?.state === "reconciled";
    const isSameReceipt = row?.receipt_id === input.receiptId;
    const cost = {
      provider_cost_micros: input.providerCostMicros,
      reconciled_at: input.now,
    };
    return {
      subject: key,
      refusals: {
        ...this.#host(before, input.organisationId),
        code_mode_reservation_not_found:
          row?.organisation_id !== input.organisationId,
        code_mode_reservation_conflict:
          isReconciled &&
          (!isSameReceipt ||
            row.provider_cost_micros !== input.providerCostMicros),
        code_mode_reservation_invalid_transition:
          row !== undefined &&
          !isReconciled &&
          (row.state !== "settled" || !isSameReceipt),
      },
      ...(!isReconciled && {
        changes: change(
          [key, { state: "reconciled", ...cost }],
          ...(this.#ledger.name === "organisation"
            ? [
                [
                  entryKey(RECONCILIATIONS, input.executionId),
                  {
                    execution_id: input.executionId,
                    receipt_id: input.receiptId,
                    ...cost,
                  },
                ] as const,
              ]
            : []),
        ),
      }),
      isAnswer: (value, after) => describes(value, after.get(key)),
    };
  }

  claim(input: CodeModeCapabilityClaimInput, before: Entries): Ruling {
    const { call, counter, count, refusals, isAnswer } = this.#call(
      input,
      before,
      "active",
    );
    const isNew = before.get(call) === undefined;
    return {
      refusals: {
        ...refusals,
        code_mode_reservation_conflict:
          !isNew && before.get(call)?.input_bytes !== input.inputBytes,
        code_mode_capability_call_limit_exceeded:
          isNew && count("capability_calls") >= CALLS.total,
        code_mode_capability_concurrency_exceeded:
          isNew && count("in_flight_calls") >= CALLS.atOnce,
        code_mode_capability_input_limit_exceeded:
          isNew && count("input_bytes") + input.inputBytes > CALLS.inputBytes,
      },
      ...(isNew && {
        changes: change(
          [
            call,
            {
              execution_id: input.executionId,
              call_id: input.callId,
              state: "claimed",
              input_bytes: input.inputBytes,
              claimed_at: input.now,
            },
          ],
          [
            counter,
            {
              capability_calls: count("capability_calls") + 1,
              in_flight_calls: count("in_flight_calls") + 1,
              input_bytes: count("input_bytes") + input.inputBytes,
            },
          ],
        ),
      }),
      isAnswer,
    };
  }

  complete(input: CodeModeCapabilityCompleteInput, before: Entries): Ruling {
    const { call, counter, count, refusals, isAnswer } = this.#call(
      input,
      before,
    );
    const claimed = before.get(call);
    const ends = (outputBytes: number) =>
      change(
        [
          call,
          {
            state: "completed",
            output_bytes: outputBytes,
            completed_at: input.now,
          },
        ],
        [
          counter,
          {
            in_flight_calls: count("in_flight_calls") - 1,
            output_bytes: count("output_bytes") + outputBytes,
          },
        ],
      );
    const isLive = claimed?.state === "claimed";
    return {
      refusals: {
        ...refusals,
        code_mode_capability_call_not_found: claimed === undefined,
        code_mode_reservation_conflict:
          claimed?.state === "completed" &&
          claimed.output_bytes !== input.outputBytes,
        code_mode_capability_output_limit_exceeded:
          isLive &&
          count("output_bytes") + input.outputBytes > CALLS.outputBytes &&
          ends(0),
      },
      ...(isLive && { changes: ends(input.outputBytes) }),
      isAnswer,
    };
  }

  abandon(
    input: Omit<CodeModeCapabilityClaimInput, "callId" | "inputBytes">,
    before: Entries,
  ): Ruling {
    const row = before.get(
      entryKey(this.#ledger.executions, input.executionId),
    );
    const counter = entryKey(COUNTERS, input.executionId);
    return {
      subject: entryKey(this.#ledger.executions, input.executionId),
      refusals: {
        ...this.#host(before, input.organisationId),
        ...fence(row, input),
        code_mode_reservation_invalid_transition:
          row !== undefined && row.state !== "reserved",
      },
      changes: change(
        ...rowsIn(before, CALL)
          .filter(
            ({ execution_id, state }) =>
              execution_id === input.executionId && state === "claimed",
          )
          .map(
            ({ call_id }) =>
              [
                entryKey(CALL, input.executionId, String(call_id)),
                {
                  state: "completed",
                  output_bytes: 0,
                  completed_at: input.now,
                },
              ] as const,
          ),
        [counter, { in_flight_calls: 0 }],
      ),
      isAnswer: (value, after) => describes(value, after.get(counter)),
    };
  }

  reserveAllocation(
    input: WorkspaceExecutorAllocationReserveInput,
    before: Entries,
  ): Ruling {
    const ledger = this.#ledger;
    const { parent } = input;
    const { now, always } = this.#first(before, input.now);
    const key = entryKey(ledger.allocations, input.allocationId);
    const row = now.get(key);
    const known = this.#known(key, row, input);
    const isNew = row === undefined;
    const execution =
      parent.kind === "code_mode_execution"
        ? now.get(entryKey(ledger.executions, parent.executionId))
        : undefined;
    const root = this.#root(input, execution);
    const allocations = allocationsIn(ledger, now);
    this.#remember(key, row, input);
    return {
      always,
      refusals: {
        ...this.#host(now, input.organisationId, "active"),
        code_mode_platform_disabled: this.#isFrozen(now, WORKSPACE_CONTROL),
        ...root,
        code_mode_reservation_conflict:
          root.code_mode_reservation_conflict === true || (!isNew && !known),
        code_mode_workspace_allocation_limit_exceeded:
          isNew &&
          allocations.some(
            (other) =>
              other.parent_kind === parent.kind &&
              other.parent_id === parentIdOf(parent),
          ),
        code_mode_workspace_platform_concurrency_exceeded:
          isNew &&
          allocations.filter(({ state }) => state === "reserved").length >=
            ledger.liveAllocations,
        ...(isNew &&
          parent.kind === "attachment_preparation" &&
          moneyRefusals(ledger, now, input.now, ALLOCATION.cost)),
      },
      ...(isNew && {
        changes: change([
          key,
          {
            ...columnsOf(input),
            ...periodOf(input.now),
            parent_kind: parent.kind,
            parent_id: parentIdOf(parent),
            parent_lease_id: parent.leaseId,
            session_id: parent.sessionId ?? execution?.session_id ?? null,
            turn_id: parent.turnId ?? execution?.turn_id ?? null,
            runtime_generation:
              parent.runtimeGeneration ?? execution?.runtime_generation ?? null,
            state: "reserved",
            reserved_at: input.now,
          },
        ]),
      }),
      isAnswer: (value, after) => isAllocation(value, after.get(key)),
    };
  }

  settleAllocation(
    input: WorkspaceExecutorAllocationSettleInput,
    before: Entries,
  ): Ruling {
    const { now, always } = this.#first(before, input.now);
    const key = entryKey(this.#ledger.allocations, input.allocationId);
    const row = now.get(key);
    const receipt = {
      receipt_id: input.receiptId,
      receipt_digest: input.receiptDigest,
      actual_cost_micros: input.actualCostMicros,
      input_bytes: input.inputBytes,
      output_bytes: input.outputBytes,
      duration_ms: input.durationMs,
      outcome: input.outcome,
    };
    const fenced = allocationFence(row, input);
    const isTooLarge =
      input.actualCostMicros > ALLOCATION.cost ||
      input.inputBytes > ALLOCATION.inputBytes ||
      input.outputBytes > ALLOCATION.outputBytes ||
      input.durationMs > ALLOCATION.durationMs;
    return {
      always,
      subject: key,
      refusals: {
        ...this.#host(now, input.organisationId),
        ...fenced,
        code_mode_reservation_conflict:
          fenced.code_mode_reservation_conflict ||
          (row?.state === "reserved" && isTooLarge) ||
          (row?.state === "settled" && !holds(row, receipt)),
        code_mode_reservation_invalid_transition:
          row?.state === "cancelled" || row?.state === "expired",
      },
      ...(row?.state === "reserved" && {
        changes: change([
          key,
          { ...ended(input.now, "settled", null), ...receipt },
        ]),
      }),
      isAnswer: (value, after) => isAllocation(value, after.get(key)),
    };
  }

  cancelAllocation(
    input: WorkspaceExecutorAllocationCancelInput,
    before: Entries,
  ): Ruling {
    const { now, always } = this.#first(before, input.now);
    const key = entryKey(this.#ledger.allocations, input.allocationId);
    return {
      always,
      ...cancelled(key, now.get(key), input, {
        ...this.#host(now, input.organisationId),
        ...allocationFence(now.get(key), input),
      }),
      isAnswer: (value, after) => isAllocation(value, after.get(key)),
    };
  }

  control(
    input: CodeModePlatformAdmissionControlInput,
    before: Entries,
  ): Ruling {
    const key = entryKey(OPERATOR_REQUESTS, input.idempotencyKey);
    const row = before.get(key);
    const known = this.#known(key, row, input);
    this.#remember(key, row, input);
    const cutover = before.get(entryKey(CUTOVER, 1));
    const state = input.command === "open_admission" ? "open" : "frozen";
    const enabled = { enabled: state === "open" ? 1 : 0 };
    const generation =
      Number(cutover?.generation) +
      (cutover?.admission_state === state ? 0 : 1);
    return {
      refusals: {
        code_mode_platform_operator_conflict: row !== undefined && !known,
      },
      ...(row === undefined && {
        changes: change(
          [
            key,
            {
              ...columnsOf(input),
              applied_at: input.now,
              resulting_state: state,
              resulting_generation: generation,
            },
          ],
          [entryKey(CONTROL, 1), enabled],
          [entryKey(WORKSPACE_CONTROL, 1), enabled],
          [
            entryKey(CUTOVER, 1),
            {
              admission_state: state,
              generation,
              updated_at: input.now,
              request_id: input.requestId,
              reason: state === "frozen" ? input.reason : null,
            },
          ],
        ),
      }),
      isAnswer: (value, after) =>
        describes(value, after.get(key), {
          state: "resulting_state",
          generation: "resulting_generation",
          updatedAt: "applied_at",
        }),
    };
  }

  malformed(
    kind: string,
    input: Readonly<{ organisationId: string }>,
    field: string,
    before: Entries,
  ): Ruling {
    const host = this.#host(
      before,
      input.organisationId,
      /^(reserve|rebind|claim)/u.test(kind) ? "active" : undefined,
    );
    return Object.values(host).includes(true)
      ? { refusals: host }
      : malformed(MALFORMED, field);
  }

  admission(before: Entries): Ruling {
    return {
      refusals: {},
      isAnswer: (value) => value === isOpen(before, CONTROL),
    };
  }

  inspect(alarmAtMs: number | null, before: Entries): Ruling {
    const live = (rows: readonly Row[], state = "reserved") =>
      rows.filter((row) => row.state === state).length;
    const executions = executionsIn(this.#ledger, before);
    const blockers = [
      ["admission_open", isOpen(before, CONTROL) ? 1 : 0],
      ["live_root_reservations", live(executions)],
      ["live_workspace_allocations", live(allocationsIn(this.#ledger, before))],
      ["settled_unreconciled", live(executions, "settled")],
      ["scheduled_alarm", alarmAtMs ?? 0],
    ].filter(([, amount]) => amount !== 0);
    return {
      refusals: {},
      isAnswer: (value) => {
        const inspected = value as Readonly<{
          kind: string;
          blockers: readonly Readonly<{
            kind: string;
            count?: number;
            scheduledAt?: number;
          }>[];
        }>;
        return (
          inspected.kind ===
            (blockers.length === 0 ? "quiescent" : "blocked") &&
          JSON.stringify(
            inspected.blockers.map(({ kind, count, scheduledAt }) => [
              kind,
              count ?? scheduledAt ?? 1,
            ]),
          ) === JSON.stringify(blockers)
        );
      },
    };
  }

  #first(before: Entries, now: number) {
    const always = expiries(this.#ledger, before, now);
    return { always, now: applied(before, always) };
  }

  #known(key: string, row: Row | undefined, input: unknown): boolean {
    return (
      row !== undefined &&
      contentOf(this.#requests.get(key), row) === contentOf(input, row)
    );
  }

  #remember(key: string, row: Row | undefined, input: unknown): void {
    if (row === undefined) this.#requests.set(key, input);
  }

  #isFrozen(entries: Entries, table: string): boolean {
    return this.#ledger.name === "platform" && !isOpen(entries, table);
  }

  #host(entries: Entries, organisationId: string, needs?: "active") {
    return {
      organisation_mismatch:
        this.#organisationId !== undefined &&
        this.#organisationId !== organisationId,
      [NOT_ACTIVE]:
        needs === "active" &&
        rowsIn(entries, "organisation_meta").some(
          ({ status }) => status !== "active",
        ),
    };
  }

  #root(
    input: WorkspaceExecutorAllocationReserveInput,
    execution: Row | undefined,
  ): Record<string, boolean> {
    if (input.parent.kind === "attachment_preparation") return {};
    const isLate = input.now >= Number(execution?.execution_deadline_at);
    const isEnded = execution !== undefined && execution.state !== "reserved";
    const isTooSmall =
      execution?.state === "reserved" &&
      (Number(execution.reserved_cost_micros) < COST_WITH_WORKSPACE ||
        input.executionDeadlineAt > Number(execution.execution_deadline_at));
    return {
      ...fence(execution, {
        organisationId: input.organisationId,
        leaseId: input.parent.leaseId,
      }),
      ...(this.#ledger.name === "platform"
        ? { code_mode_reservation_conflict: isEnded || isLate || isTooSmall }
        : {
            code_mode_reservation_invalid_transition: isEnded,
            code_mode_execution_deadline_elapsed: !isEnded && isLate,
            code_mode_reservation_conflict: isTooSmall,
          }),
    };
  }

  #call(
    input: Omit<CodeModeCapabilityClaimInput, "inputBytes">,
    before: Entries,
    needs?: "active",
  ) {
    const row = before.get(
      entryKey(this.#ledger.executions, input.executionId),
    );
    const counter = entryKey(COUNTERS, input.executionId);
    return {
      counter,
      call: entryKey(CALL, input.executionId, input.callId),
      count: (column: string) => Number(before.get(counter)?.[column]),
      refusals: {
        ...this.#host(before, input.organisationId, needs),
        ...fence(row, input),
        code_mode_reservation_invalid_transition:
          row !== undefined && row.state !== "reserved",
        code_mode_execution_deadline_elapsed:
          input.now >= Number(row?.execution_deadline_at),
      },
      isAnswer: (value: unknown, after: Entries) =>
        describes(value, after.get(counter)),
    };
  }
}

const holds = (row: Row | undefined, values: Row) =>
  Object.entries(values).every(([column, value]) => row?.[column] === value);

const fence = (
  row: Row | undefined,
  input: Readonly<{ organisationId: string; leaseId: string }>,
) => ({
  code_mode_reservation_not_found:
    row?.organisation_id !== input.organisationId,
  code_mode_reservation_lease_conflict:
    row !== undefined && row.lease_id !== input.leaseId,
});

const parentIdOf = (parent: WorkspaceExecutorAllocationParent) =>
  parent.kind === "code_mode_execution"
    ? parent.executionId
    : parent.preparationId;

function allocationFence(
  row: Row | undefined,
  {
    organisationId,
    parent,
  }: Readonly<{
    organisationId: string;
    parent: WorkspaceExecutorAllocationParent;
  }>,
) {
  const isOther =
    row?.organisation_id !== organisationId ||
    row.parent_kind !== parent.kind ||
    row.parent_id !== parentIdOf(parent);
  return {
    code_mode_reservation_not_found: isOther,
    code_mode_reservation_lease_conflict:
      !isOther && row.parent_lease_id !== parent.leaseId,
    code_mode_reservation_conflict:
      !isOther &&
      parent.kind === "attachment_preparation" &&
      !holds(row, {
        session_id: parent.sessionId,
        turn_id: parent.turnId,
        runtime_generation: parent.runtimeGeneration,
      }),
  };
}

function cancelled(
  key: string,
  row: Row | undefined,
  input: Readonly<{ reason: string; now: number }>,
  refusals: Readonly<Record<string, boolean>>,
): Ruling {
  const isRepeated =
    row?.state === "cancelled" && row.terminal_reason === input.reason;
  return {
    subject: key,
    refusals: {
      ...refusals,
      code_mode_reservation_invalid_transition:
        row !== undefined && row.state !== "reserved" && !isRepeated,
    },
    ...(row?.state === "reserved" && {
      changes: change([key, ended(input.now, "cancelled", input.reason)]),
    }),
    isAnswer: (value, after) => describes(value, after.get(key)),
  };
}

function isAllocation(value: unknown, row: Row | undefined): boolean {
  const {
    parent,
    priceBookRevision = CODE_MODE_PRICE_BOOK_REVISION_V2,
    ...allocation
  } = value as Readonly<{ parent: object; priceBookRevision?: string }>;
  return (
    priceBookRevision === CODE_MODE_PRICE_BOOK_REVISION_V2 &&
    describes(allocation, row) &&
    describes(parent, row, {
      kind: "parent_kind",
      executionId: "parent_id",
      preparationId: "parent_id",
      leaseId: "parent_lease_id",
    })
  );
}
