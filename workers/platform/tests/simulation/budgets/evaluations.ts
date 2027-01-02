import type {
  TypeSafeEvaluationKey,
  TypeSafeSettlement,
  TypeSafeUsageAuthority,
  TypeSafeUsageMeasurement,
  reserveTypeSafeEvaluation,
} from "@kiji-kinetics/agent/typesafe/evaluation-ledger";

import { DAY } from "@kiji-kinetics/std/simulation";
import type { Row } from "../support";
import {
  applied,
  change,
  describes,
  entryKey,
  rowsIn,
  type Changes,
  type Entries,
  type LedgerTables,
  type Ruling,
} from "./judge";

export const EVALUATIONS = "typesafe_evaluation";
const CONNECTIONS = "typesafe_connection";
const WALLET = "simulated_wallet";
const FREE_MONTH_MICROUSD = 1_000_000;
const PLATFORM_CALLS_IN_ONE_SECOND = 5;
const NO_CHANGES: Changes = new Map();

export const EVALUATION_TABLES: LedgerTables = {
  [EVALUATIONS]: ["purpose", "evaluation_id"],
  [CONNECTIONS]: ["organisation_id"],
  [WALLET]: ["singleton"],
};

export type EvaluationRequest = Parameters<typeof reserveTypeSafeEvaluation>[1];
type ActiveAuthority = Extract<TypeSafeUsageAuthority, { kind: "active" }>;

const keyOf = ({ purpose, evaluationId }: TypeSafeEvaluationKey) =>
  entryKey(EVALUATIONS, purpose, evaluationId);

const evaluationsIn = (entries: Entries) => rowsIn(entries, EVALUATIONS);

const sum = (rows: readonly Row[], of: (row: Row) => number) =>
  rows.reduce((total, row) => total + of(row), 0);

const number = (value: Row[string] | undefined) => Number(value ?? 0);

function monthOf(atMs: number): string {
  return new Date(atMs).toISOString().slice(0, 7);
}

const fundingOf = (row: Row) => `${row.funding}/${row.connection_revision}`;

function pinnedFunding({ funding }: ActiveAuthority) {
  return {
    funding: funding.kind,
    connection_revision:
      funding.kind === "organisation_byo" ? funding.connectionRevision : null,
  };
}

export function currentFunding(entries: Entries): string {
  const connection = rowsIn(entries, CONNECTIONS).find(
    ({ provider }) => provider !== null,
  );
  return connection === undefined
    ? "pantry_platform/null"
    : `organisation_byo/${connection.revision}`;
}

const isCurrent = (
  entries: Entries,
  authority: TypeSafeUsageAuthority,
): authority is ActiveAuthority =>
  authority.kind === "active" &&
  fundingOf(pinnedFunding(authority)) === currentFunding(entries);

function staleness(
  key: string,
  entries: Entries,
  authority: TypeSafeUsageAuthority,
  now: number,
): Changes {
  const row = entries.get(key);
  const isFresh =
    isCurrent(entries, authority) &&
    row !== undefined &&
    fundingOf(row) === currentFunding(entries) &&
    row.policy_revision === authority.revision;
  const isLate = row?.state === "reserved" && number(row.expires_at) <= now;
  return (row?.state === "reserved" || row?.state === "evaluated") &&
    (!isFresh || isLate)
    ? change([key, { state: "stale" }])
    : NO_CHANGES;
}

export function usageOn(entries: Entries, purpose: string, now: number) {
  const day = Math.floor(now / DAY);
  const rows = evaluationsIn(entries).filter(
    (row) =>
      row.purpose === purpose &&
      Math.floor(number(row.reserved_at) / DAY) === day,
  );
  return {
    evaluations: rows.length,
    bytes: sum(rows, (row) => number(row.input_bytes)),
    wall: sum(rows, (row) => number(row.reserved_wall_ms)),
    cost: sum(rows, (row) =>
      Math.max(
        number(row.reserved_cost_microusd),
        number(row.estimated_cost_microusd),
      ),
    ),
    observedInputTokens: sum(rows, (row) => number(row.input_tokens)),
    chargedInputTokens: sum(rows, (row) =>
      Math.max(number(row.reserved_input_tokens), number(row.input_tokens)),
    ),
    observedOutputTokens: sum(rows, (row) => number(row.output_tokens)),
    unmeasuredEvaluations: rows.filter((row) => row.input_tokens === null)
      .length,
  };
}

const freeMoneyLeft = (entries: Entries, now: number) =>
  FREE_MONTH_MICROUSD -
  sum(
    evaluationsIn(entries).filter(
      (row) =>
        row.funding === "pantry_platform" &&
        monthOf(number(row.reserved_at)) === monthOf(now),
    ),
    (row) => number(row.estimated_cost_microusd ?? row.reserved_cost_microusd),
  );

const isReceipt = (receipt: unknown, row: Row | undefined) =>
  describes(receipt, row);

export function reserveRuling(
  input: EvaluationRequest,
  authority: TypeSafeUsageAuthority,
  before: Entries,
): Ruling {
  const key = keyOf(input);
  const row = before.get(key);
  const isOtherDecision =
    row !== undefined &&
    row.disclosure_decision_digest !== input.disclosureDecisionDigest;
  const always = isOtherDecision
    ? NO_CHANGES
    : staleness(key, before, authority, input.now);
  const isAnswer: Ruling["isAnswer"] = (value, after) => {
    const { kind, receipt } = value as Record<"kind" | "receipt", unknown>;
    return (
      kind === (row === undefined ? "claimed" : "replayed") &&
      isReceipt(receipt, after.get(key))
    );
  };
  if (row !== undefined)
    return {
      always,
      refusals: {
        command_conflict:
          isOtherDecision || row.request_digest !== input.requestDigest,
      },
      isAnswer,
    };
  if (!isCurrent(before, authority))
    return {
      refusals: {
        revision_conflict: authority.revision !== input.policyRevision,
        inactive: true,
      },
    };
  const { limits } = authority;
  const isFree = authority.funding.kind === "pantry_platform";
  const rows = evaluationsIn(before);
  const usage = usageOn(before, input.purpose, input.now);
  const wallet = before.get(entryKey(WALLET, 1));
  const isPaid =
    isFree && limits.reservationMicrousd > freeMoneyLeft(before, input.now);
  return {
    refusals: {
      revision_conflict: authority.revision !== input.policyRevision,
      rate_limited:
        isFree &&
        rows.filter(
          (other) =>
            other.funding === "pantry_platform" &&
            number(other.reserved_at) > input.now - 1_000,
        ).length >= PLATFORM_CALLS_IN_ONE_SECOND,
      [String(wallet?.refusal)]: isPaid && wallet?.calls_left === 0,
      budget_exhausted:
        rows.filter(
          (other) =>
            other.purpose === input.purpose &&
            other.settlement_state === "pending" &&
            number(other.expires_at) > input.now,
        ).length >= limits.maxConcurrentEvaluations ||
        usage.evaluations >= limits.maxEvaluations ||
        usage.bytes + input.inputBytes > limits.maxInputBytes ||
        usage.chargedInputTokens + input.reservedInputTokens >
          limits.maxInputTokens ||
        usage.wall + limits.requestTimeoutMs > limits.maxWallMs ||
        usage.cost + limits.reservationMicrousd > limits.maxCostMicrousd,
    },
    changes: change(
      [
        key,
        {
          organisation_id: input.organisationId,
          purpose: input.purpose,
          evaluation_id: input.evaluationId,
          request_digest: input.requestDigest,
          disclosure_decision_digest: input.disclosureDecisionDigest,
          policy_revision: input.policyRevision,
          ...pinnedFunding(authority),
          input_bytes: input.inputBytes,
          reserved_input_tokens: input.reservedInputTokens,
          reserved_wall_ms: limits.requestTimeoutMs,
          reserved_cost_microusd: limits.reservationMicrousd,
          reserved_at: input.now,
          expires_at: input.now + limits.requestTimeoutMs,
          state: "reserved",
          settlement_state: "pending",
        },
      ],
      ...(isPaid
        ? [
            [
              entryKey(WALLET, 1),
              { calls_left: number(wallet?.calls_left) - 1 },
            ] as const,
          ]
        : []),
    ),
    isAnswer,
  };
}

export function replayRuling(
  input: TypeSafeEvaluationKey & Readonly<{ now: number }>,
  authority: TypeSafeUsageAuthority,
  before: Entries,
): Ruling {
  const key = keyOf(input);
  const row = before.get(key);
  return {
    always: staleness(key, before, authority, input.now),
    refusals: {
      command_conflict:
        row !== undefined && row.request_digest !== input.requestDigest,
    },
    isAnswer: (value, after) =>
      row === undefined ? value === null : isReceipt(value, after.get(key)),
  };
}

export type EvaluationResult =
  | Readonly<{ ok: true; value: TypeSafeUsageMeasurement }>
  | Readonly<{ ok: false; error: Readonly<{ code: "jev_unavailable" }> }>;

export function settleRuling(
  input: TypeSafeEvaluationKey & Readonly<{ now: number }>,
  authority: TypeSafeUsageAuthority,
  result: EvaluationResult,
  before: Entries,
): Ruling {
  const key = keyOf(input);
  const always = staleness(key, before, authority, input.now);
  const row = applied(before, always).get(key);
  const isNew = row?.settlement_state === "pending";
  const measured = result.ok ? result.value : null;
  const isMeasured = Object.values(measured ?? {}).every((value) => value >= 0);
  const isExceeded =
    measured !== null &&
    (measured.estimatedCostMicrousd > number(row?.reserved_cost_microusd) ||
      measured.inputTokens > number(row?.reserved_input_tokens));
  const providerFailure = result.ok ? null : result.error.code;
  const failure = isExceeded ? "jev_budget_exhausted" : providerFailure;
  const stateAfter = failure === null ? "evaluated" : "failed";
  return {
    always,
    refusals: {
      store_invalid: row === undefined || (isNew && !isMeasured),
      command_conflict:
        row !== undefined && row.request_digest !== input.requestDigest,
    },
    ...(isNew && {
      changes: change([
        key,
        {
          state: row.state === "stale" ? "stale" : stateAfter,
          settlement_state: "settled",
          failure_code: failure,
          estimated_cost_microusd: measured?.estimatedCostMicrousd ?? null,
          input_tokens: measured?.inputTokens ?? null,
          output_tokens: measured?.outputTokens ?? null,
        },
      ]),
    }),
    isAnswer: (value, after) => {
      const settlement = value as TypeSafeSettlement;
      if (!isReceipt(settlement.receipt, after.get(key))) return false;
      if (!isNew) return settlement.kind === "replayed";
      return (
        settlement.kind === "settled" &&
        settlement.budget ===
          (isExceeded ? "exceeded" : "within_reservation") &&
        settlement.providerFailure === providerFailure &&
        (settlement.dependencyState === "current") ===
          (isCurrent(before, authority) &&
            authority.revision === row.policy_revision &&
            fundingOf(row) === currentFunding(before))
      );
    },
  };
}

export function releaseRuling(
  input: TypeSafeEvaluationKey,
  before: Entries,
): Ruling {
  const key = keyOf(input);
  const row = before.get(key);
  return {
    refusals: {},
    changes:
      row?.settlement_state === "pending" &&
      row.request_digest === input.requestDigest
        ? change([key, null])
        : NO_CHANGES,
  };
}

export function invalidateRuling(
  purpose: string,
  throughRevision: number,
  before: Entries,
): Ruling {
  return {
    refusals: {},
    changes: change(
      ...[...before]
        .filter(
          ([, row]) =>
            row.purpose === purpose &&
            row.state === "reserved" &&
            number(row.policy_revision) <= throughRevision,
        )
        .map(([key]) => [key, { state: "stale" }] as const),
    ),
  };
}
